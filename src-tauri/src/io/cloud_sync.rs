use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

use serde::{Deserialize, Serialize};
use uuid::Uuid;

use crate::error::{AppError, AppResult};
use crate::io::crypto::{load_or_create_vault_key, open_secret, seal_secret};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CloudSyncConfig {
    #[serde(default)]
    pub supabase_url: String,
    #[serde(default)]
    pub supabase_anon_key: String,
    #[serde(default = "default_auto_sync")]
    pub auto_sync: bool,
    #[serde(default = "default_device_id")]
    pub device_id: String,
    #[serde(default)]
    pub access_token: Option<String>,
    #[serde(default)]
    pub refresh_token: Option<String>,
    #[serde(default)]
    pub expires_at: Option<i64>,
    #[serde(default)]
    pub user_id: Option<String>,
    #[serde(default)]
    pub user_email: Option<String>,
}

fn default_auto_sync() -> bool {
    true
}

fn default_device_id() -> String {
    Uuid::now_v7().to_string()
}

impl Default for CloudSyncConfig {
    fn default() -> Self {
        Self {
            supabase_url: String::new(),
            supabase_anon_key: String::new(),
            auto_sync: true,
            device_id: default_device_id(),
            access_token: None,
            refresh_token: None,
            expires_at: None,
            user_id: None,
            user_email: None,
        }
    }
}

/// Validates that a Supabase URL is strictly HTTPS, has no embedded credentials/query/path,
/// and targets a legitimate `*.supabase.co` or `*.supabase.in` host.
pub fn validate_supabase_url(url: &str) -> AppResult<()> {
    let trimmed = url.trim().trim_end_matches('/');
    if trimmed.is_empty() {
        return Ok(());
    }
    let Some(rest) = trimmed.strip_prefix("https://") else {
        return Err(AppError::Validation(
            "Supabase Project URL must start with https://".to_string(),
        ));
    };
    if rest.is_empty()
        || rest.contains('/')
        || rest.contains('?')
        || rest.contains('#')
        || rest.contains('@')
        || rest.chars().any(|c| c.is_whitespace())
    {
        return Err(AppError::Validation(
            "Supabase Project URL must be a bare https://<project>.supabase.co origin".to_string(),
        ));
    }

    let host = rest.to_ascii_lowercase();
    let valid_suffix = host.ends_with(".supabase.co") || host.ends_with(".supabase.in");
    if !valid_suffix {
        return Err(AppError::Validation(
            "Supabase Project URL must belong to a *.supabase.co or *.supabase.in domain"
                .to_string(),
        ));
    }

    let valid_labels = host.split('.').all(|label| {
        !label.is_empty()
            && !label.starts_with('-')
            && !label.ends_with('-')
            && label
                .bytes()
                .all(|b| b.is_ascii_alphanumeric() || b == b'-')
    });
    if !valid_labels {
        return Err(AppError::Validation(
            "Supabase Project URL contains an invalid hostname".to_string(),
        ));
    }

    Ok(())
}

struct CloudSyncInner {
    path: PathBuf,
    vault_key: [u8; 32],
    current: CloudSyncConfig,
}

pub struct CloudSyncStore {
    inner: Mutex<CloudSyncInner>,
}

impl CloudSyncStore {
    pub fn load_or_create(app_data_dir: impl AsRef<Path>) -> AppResult<Self> {
        let dir = app_data_dir.as_ref();
        fs::create_dir_all(dir)?;
        let vault_key = load_or_create_vault_key(dir)?;
        let path = dir.join("cloud_sync.json");

        let config = if let Ok(meta) = fs::symlink_metadata(&path) {
            if meta.file_type().is_symlink() {
                return Err(AppError::Validation(
                    "Refusing to load cloud_sync.json through a symbolic link".to_string(),
                ));
            }
            if !meta.file_type().is_file() {
                return Err(AppError::Validation(
                    "cloud_sync.json is not a regular file".to_string(),
                ));
            }
            crate::io::restrict_file_permissions(&path);
            let raw = fs::read_to_string(&path)?;
            let mut parsed = serde_json::from_str::<CloudSyncConfig>(&raw).unwrap_or_default();
            let mut needs_rewrite = false;

            if parsed.device_id.trim().is_empty() {
                parsed.device_id = default_device_id();
                needs_rewrite = true;
            }

            // Decrypt session tokens (and migrate any legacy plaintext tokens to encrypted form)
            if let Some(ref raw_at) = parsed.access_token {
                match open_secret(&vault_key, raw_at) {
                    Ok((pt, was_legacy)) => {
                        parsed.access_token = Some(pt);
                        if was_legacy {
                            needs_rewrite = true;
                        }
                    }
                    Err(_) => {
                        parsed.access_token = None;
                        parsed.refresh_token = None;
                        needs_rewrite = true;
                    }
                }
            }
            if let Some(ref raw_rt) = parsed.refresh_token {
                match open_secret(&vault_key, raw_rt) {
                    Ok((pt, was_legacy)) => {
                        parsed.refresh_token = Some(pt);
                        if was_legacy {
                            needs_rewrite = true;
                        }
                    }
                    Err(_) => {
                        parsed.refresh_token = None;
                        needs_rewrite = true;
                    }
                }
            }

            if needs_rewrite {
                let _ = Self::write_atomic(&path, &vault_key, &parsed);
            }
            parsed
        } else {
            let defaults = CloudSyncConfig::default();
            Self::write_atomic(&path, &vault_key, &defaults)?;
            defaults
        };

        Ok(Self {
            inner: Mutex::new(CloudSyncInner {
                path,
                vault_key,
                current: config,
            }),
        })
    }

    pub fn get(&self) -> AppResult<CloudSyncConfig> {
        let guard = self
            .inner
            .lock()
            .map_err(|_| AppError::Internal("CloudSync mutex poisoned".to_string()))?;
        Ok(guard.current.clone())
    }

    pub fn save(&self, mut next: CloudSyncConfig) -> AppResult<CloudSyncConfig> {
        next.supabase_url = next.supabase_url.trim().trim_end_matches('/').to_string();
        next.supabase_anon_key = next.supabase_anon_key.trim().to_string();

        validate_supabase_url(&next.supabase_url)?;

        let mut guard = self
            .inner
            .lock()
            .map_err(|_| AppError::Internal("CloudSync mutex poisoned".to_string()))?;
        if next.device_id.trim().is_empty() {
            next.device_id = if guard.current.device_id.trim().is_empty() {
                default_device_id()
            } else {
                guard.current.device_id.clone()
            };
        }
        Self::write_atomic(&guard.path, &guard.vault_key, &next)?;
        guard.current = next.clone();
        Ok(next)
    }

    pub fn clear_session(&self) -> AppResult<CloudSyncConfig> {
        let mut guard = self
            .inner
            .lock()
            .map_err(|_| AppError::Internal("CloudSync mutex poisoned".to_string()))?;
        guard.current.access_token = None;
        guard.current.refresh_token = None;
        guard.current.expires_at = None;
        guard.current.user_id = None;
        guard.current.user_email = None;
        Self::write_atomic(&guard.path, &guard.vault_key, &guard.current)?;
        Ok(guard.current.clone())
    }

    fn write_atomic(
        path: &Path,
        vault_key: &[u8; 32],
        config: &CloudSyncConfig,
    ) -> AppResult<()> {
        let mut on_disk = config.clone();
        on_disk.access_token = config
            .access_token
            .as_deref()
            .filter(|s| !s.is_empty())
            .map(|s| seal_secret(vault_key, s));
        on_disk.refresh_token = config
            .refresh_token
            .as_deref()
            .filter(|s| !s.is_empty())
            .map(|s| seal_secret(vault_key, s));

        let tmp_path = path.with_extension("json.tmp");
        let serialized = serde_json::to_string_pretty(&on_disk)?;
        fs::write(&tmp_path, serialized)?;
        crate::io::restrict_file_permissions(&tmp_path);
        fs::rename(&tmp_path, path)?;
        crate::io::restrict_file_permissions(path);
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn cloud_sync_store_rejects_symlinks() {
        let temp_dir =
            std::env::temp_dir().join(format!("ironlog-cloudsync-sec-{}", Uuid::now_v7()));
        fs::create_dir_all(&temp_dir).unwrap();
        let _store = CloudSyncStore::load_or_create(&temp_dir).unwrap();

        #[cfg(unix)]
        {
            let link_dir =
                std::env::temp_dir().join(format!("ironlog-cloudsync-link-{}", Uuid::now_v7()));
            fs::create_dir_all(&link_dir).unwrap();
            std::os::unix::fs::symlink(
                temp_dir.join("cloud_sync.json"),
                link_dir.join("cloud_sync.json"),
            )
            .unwrap();
            assert!(CloudSyncStore::load_or_create(&link_dir).is_err());
            let _ = fs::remove_dir_all(&link_dir);
        }

        let _ = fs::remove_dir_all(&temp_dir);
    }

    #[test]
    fn validates_supabase_url_strictly() {
        assert!(validate_supabase_url("").is_ok());
        assert!(validate_supabase_url("https://example-project.supabase.co").is_ok());
        assert!(validate_supabase_url("https://demo-123.supabase.co/").is_ok());
        assert!(validate_supabase_url("https://demo-123.supabase.in").is_ok());
        assert!(validate_supabase_url("http://example-project.supabase.co").is_err());
        assert!(validate_supabase_url("https://evil.example.com").is_err());
        assert!(validate_supabase_url("https://user@abc.supabase.co").is_err());
        assert!(validate_supabase_url("https://abc.supabase.co/rest/v1").is_err());
    }
}
