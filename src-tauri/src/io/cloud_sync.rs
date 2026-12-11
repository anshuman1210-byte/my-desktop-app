use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

use serde::{Deserialize, Serialize};
use uuid::Uuid;

use crate::error::{AppError, AppResult};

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

struct CloudSyncInner {
    path: PathBuf,
    current: CloudSyncConfig,
}

pub struct CloudSyncStore {
    inner: Mutex<CloudSyncInner>,
}

impl CloudSyncStore {
    pub fn load_or_create(app_data_dir: impl AsRef<Path>) -> AppResult<Self> {
        let dir = app_data_dir.as_ref();
        fs::create_dir_all(dir)?;
        let path = dir.join("cloud_sync.json");

        let config = if path.exists() {
            let raw = fs::read_to_string(&path)?;
            let mut parsed = serde_json::from_str::<CloudSyncConfig>(&raw).unwrap_or_default();
            if parsed.device_id.trim().is_empty() {
                parsed.device_id = default_device_id();
                let _ = Self::write_atomic(&path, &parsed);
            }
            parsed
        } else {
            let defaults = CloudSyncConfig::default();
            Self::write_atomic(&path, &defaults)?;
            defaults
        };

        Ok(Self {
            inner: Mutex::new(CloudSyncInner {
                path,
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

        if !next.supabase_url.is_empty() && !next.supabase_url.starts_with("https://") {
            return Err(AppError::Validation(
                "Supabase Project URL must start with https://".to_string(),
            ));
        }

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
        Self::write_atomic(&guard.path, &next)?;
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
        Self::write_atomic(&guard.path, &guard.current)?;
        Ok(guard.current.clone())
    }

    fn write_atomic(path: &Path, config: &CloudSyncConfig) -> AppResult<()> {
        let tmp_path = path.with_extension("json.tmp");
        let serialized = serde_json::to_string_pretty(config)?;
        fs::write(&tmp_path, serialized)?;
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            let _ = fs::set_permissions(&tmp_path, fs::Permissions::from_mode(0o600));
        }
        fs::rename(&tmp_path, path)?;
        Ok(())
    }
}
