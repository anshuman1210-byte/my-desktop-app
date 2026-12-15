use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

use chrono::Utc;
use serde::{Deserialize, Serialize};
use uuid::Uuid;

use crate::error::{AppError, AppResult};

pub const DEFAULT_PROFILE_ID: &str = "default";

/// Strict allowlist for profile IDs used as directory names under `$APPDATA/profiles/`.
/// Prevents local or cloud-synced path traversal (`..`, `/`, `\`, NUL, etc.).
pub fn is_valid_profile_id(id: &str) -> bool {
    !id.is_empty()
        && id.len() <= 64
        && id
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UserProfile {
    pub id: String,
    pub name: String,
    pub avatar_color: String,
    pub bio: String,
    pub training_goal: String,    // "hypertrophy" | "strength" | "powerlifting" | "fat_loss" | "general"
    pub experience_level: String, // "beginner" | "intermediate" | "advanced"
    pub weekly_target_workouts: u32,
    pub created_at: String,
    #[serde(default)]
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProfilesRegistry {
    pub active_profile_id: String,
    pub profiles: Vec<UserProfile>,
}

pub struct ProfilesStore {
    app_data_dir: PathBuf,
    registry_path: PathBuf,
    registry: Mutex<ProfilesRegistry>,
}

impl ProfilesStore {
    pub fn load_or_create(app_data_dir: impl AsRef<Path>) -> AppResult<Self> {
        let app_data_dir = app_data_dir.as_ref().to_path_buf();
        fs::create_dir_all(&app_data_dir)?;
        let registry_path = app_data_dir.join("profiles.json");

        let registry = if registry_path.exists() {
            let raw = fs::read_to_string(&registry_path)?;
            let mut parsed = serde_json::from_str::<ProfilesRegistry>(&raw)
                .unwrap_or_else(|_| Self::default_registry());
            // Drop any corrupted or tampered profile IDs that could cause path traversal
            parsed.profiles.retain(|p| is_valid_profile_id(&p.id));
            if parsed.profiles.is_empty() {
                parsed = Self::default_registry();
            }
            if !is_valid_profile_id(&parsed.active_profile_id)
                || !parsed
                    .profiles
                    .iter()
                    .any(|p| p.id == parsed.active_profile_id)
            {
                parsed.active_profile_id = parsed.profiles[0].id.clone();
            }
            parsed
        } else {
            let defaults = Self::default_registry();
            Self::write_atomic(&registry_path, &defaults)?;
            defaults
        };

        Ok(Self {
            app_data_dir,
            registry_path,
            registry: Mutex::new(registry),
        })
    }

    fn default_registry() -> ProfilesRegistry {
        let now = Utc::now().to_rfc3339();
        ProfilesRegistry {
            active_profile_id: DEFAULT_PROFILE_ID.to_string(),
            profiles: vec![UserProfile {
                id: DEFAULT_PROFILE_ID.to_string(),
                name: "Athlete".to_string(),
                avatar_color: "#2563EB".to_string(),
                bio: "".to_string(),
                training_goal: "hypertrophy".to_string(),
                experience_level: "intermediate".to_string(),
                weekly_target_workouts: 4,
                created_at: now.clone(),
                updated_at: now,
            }],
        }
    }

    /// Resolves the storage directory for a given profile.
    /// The `"default"` profile uses `$APPDATA` directly so existing data migrates seamlessly.
    /// Rejects invalid IDs by falling back to `$APPDATA` rather than joining untrusted segments.
    pub fn profile_dir(&self, profile_id: &str) -> PathBuf {
        if profile_id == DEFAULT_PROFILE_ID || !is_valid_profile_id(profile_id) {
            self.app_data_dir.clone()
        } else {
            self.app_data_dir.join("profiles").join(profile_id)
        }
    }

    pub fn active_profile_dir(&self) -> AppResult<PathBuf> {
        let guard = self
            .registry
            .lock()
            .map_err(|_| AppError::Internal("Profiles mutex poisoned".to_string()))?;
        Ok(self.profile_dir(&guard.active_profile_id))
    }

    pub fn active_profile(&self) -> AppResult<UserProfile> {
        let guard = self
            .registry
            .lock()
            .map_err(|_| AppError::Internal("Profiles mutex poisoned".to_string()))?;
        guard
            .profiles
            .iter()
            .find(|p| p.id == guard.active_profile_id)
            .cloned()
            .ok_or_else(|| AppError::NotFound("Active profile not found".to_string()))
    }

    pub fn list(&self) -> AppResult<ProfilesRegistry> {
        let guard = self
            .registry
            .lock()
            .map_err(|_| AppError::Internal("Profiles mutex poisoned".to_string()))?;
        Ok(guard.clone())
    }

    pub fn create(
        &self,
        name: String,
        avatar_color: String,
        bio: String,
        training_goal: String,
        experience_level: String,
        weekly_target_workouts: u32,
    ) -> AppResult<UserProfile> {
        let trimmed = name.trim().to_string();
        if trimmed.is_empty() {
            return Err(AppError::Validation("Profile name is required".to_string()));
        }

        let now = Utc::now().to_rfc3339();
        let profile = UserProfile {
            id: Uuid::now_v7().to_string(),
            name: trimmed,
            avatar_color: if avatar_color.trim().is_empty() {
                "#2563EB".to_string()
            } else {
                avatar_color
            },
            bio: bio.trim().to_string(),
            training_goal,
            experience_level,
            weekly_target_workouts: weekly_target_workouts.clamp(1, 14),
            created_at: now.clone(),
            updated_at: now,
        };

        let mut guard = self
            .registry
            .lock()
            .map_err(|_| AppError::Internal("Profiles mutex poisoned".to_string()))?;
        guard.profiles.push(profile.clone());
        Self::write_atomic(&self.registry_path, &guard)?;
        Ok(profile)
    }

    pub fn update(&self, updated: UserProfile) -> AppResult<UserProfile> {
        let trimmed = updated.name.trim().to_string();
        if trimmed.is_empty() {
            return Err(AppError::Validation("Profile name is required".to_string()));
        }

        let mut guard = self
            .registry
            .lock()
            .map_err(|_| AppError::Internal("Profiles mutex poisoned".to_string()))?;

        let target = guard
            .profiles
            .iter_mut()
            .find(|p| p.id == updated.id)
            .ok_or_else(|| AppError::NotFound(format!("Profile {} not found", updated.id)))?;

        target.name = trimmed;
        target.avatar_color = updated.avatar_color;
        target.bio = updated.bio.trim().to_string();
        target.training_goal = updated.training_goal;
        target.experience_level = updated.experience_level;
        target.weekly_target_workouts = updated.weekly_target_workouts.clamp(1, 14);
        target.updated_at = Utc::now().to_rfc3339();

        let result = target.clone();
        Self::write_atomic(&self.registry_path, &guard)?;
        Ok(result)
    }

    pub fn update_with_timestamp(&self, updated: UserProfile) -> AppResult<UserProfile> {
        let trimmed = updated.name.trim().to_string();
        if trimmed.is_empty() {
            return Err(AppError::Validation("Profile name is required".to_string()));
        }

        let mut guard = self
            .registry
            .lock()
            .map_err(|_| AppError::Internal("Profiles mutex poisoned".to_string()))?;

        let target = guard
            .profiles
            .iter_mut()
            .find(|p| p.id == updated.id)
            .ok_or_else(|| AppError::NotFound(format!("Profile {} not found", updated.id)))?;

        target.name = trimmed;
        target.avatar_color = updated.avatar_color;
        target.bio = updated.bio.trim().to_string();
        target.training_goal = updated.training_goal;
        target.experience_level = updated.experience_level;
        target.weekly_target_workouts = updated.weekly_target_workouts.clamp(1, 14);
        target.updated_at = if updated.updated_at.trim().is_empty() {
            Utc::now().to_rfc3339()
        } else {
            updated.updated_at
        };

        let result = target.clone();
        Self::write_atomic(&self.registry_path, &guard)?;
        Ok(result)
    }

    /// Merges remote profiles discovered in Supabase into the local profile registry
    /// so profiles created on another device (macOS / iOS) appear automatically.
    pub fn upsert_remote_profiles(&self, remote_profiles: Vec<UserProfile>) -> AppResult<usize> {
        if remote_profiles.is_empty() {
            return Ok(0);
        }

        let mut guard = self
            .registry
            .lock()
            .map_err(|_| AppError::Internal("Profiles mutex poisoned".to_string()))?;

        let active_id = guard.active_profile_id.clone();
        let mut changed = 0usize;

        for rp in remote_profiles {
            if !is_valid_profile_id(&rp.id) || rp.name.trim().is_empty() {
                continue;
            }
            if let Some(existing) = guard.profiles.iter_mut().find(|p| p.id == rp.id) {
                // Active profile is merged with settings separately in sync_apply_remote
                if existing.id == active_id {
                    continue;
                }
                let local_ts = if existing.updated_at.is_empty() {
                    existing.created_at.as_str()
                } else {
                    existing.updated_at.as_str()
                };
                if rp.updated_at.as_str() > local_ts {
                    existing.name = rp.name;
                    existing.avatar_color = rp.avatar_color;
                    existing.bio = rp.bio;
                    existing.training_goal = rp.training_goal;
                    existing.experience_level = rp.experience_level;
                    existing.weekly_target_workouts = rp.weekly_target_workouts.clamp(1, 14);
                    existing.updated_at = rp.updated_at;
                    changed += 1;
                }
            } else {
                guard.profiles.push(UserProfile {
                    id: rp.id,
                    name: rp.name,
                    avatar_color: if rp.avatar_color.trim().is_empty() {
                        "#2563EB".to_string()
                    } else {
                        rp.avatar_color
                    },
                    bio: rp.bio,
                    training_goal: rp.training_goal,
                    experience_level: rp.experience_level,
                    weekly_target_workouts: rp.weekly_target_workouts.clamp(1, 14),
                    created_at: if rp.created_at.trim().is_empty() {
                        Utc::now().to_rfc3339()
                    } else {
                        rp.created_at
                    },
                    updated_at: if rp.updated_at.trim().is_empty() {
                        Utc::now().to_rfc3339()
                    } else {
                        rp.updated_at
                    },
                });
                changed += 1;
            }
        }

        if changed > 0 {
            Self::write_atomic(&self.registry_path, &guard)?;
        }
        Ok(changed)
    }

    pub fn set_active(&self, profile_id: &str) -> AppResult<PathBuf> {
        if !is_valid_profile_id(profile_id) {
            return Err(AppError::Validation("Invalid profile identifier".to_string()));
        }
        let mut guard = self
            .registry
            .lock()
            .map_err(|_| AppError::Internal("Profiles mutex poisoned".to_string()))?;

        if !guard.profiles.iter().any(|p| p.id == profile_id) {
            return Err(AppError::NotFound(format!("Profile {profile_id} not found")));
        }

        guard.active_profile_id = profile_id.to_string();
        Self::write_atomic(&self.registry_path, &guard)?;
        Ok(self.profile_dir(profile_id))
    }

    pub fn delete(&self, profile_id: &str) -> AppResult<Option<PathBuf>> {
        if !is_valid_profile_id(profile_id) {
            return Err(AppError::Validation("Invalid profile identifier".to_string()));
        }
        let mut guard = self
            .registry
            .lock()
            .map_err(|_| AppError::Internal("Profiles mutex poisoned".to_string()))?;

        if guard.profiles.len() <= 1 {
            return Err(AppError::Validation(
                "Cannot delete the last remaining profile".to_string(),
            ));
        }

        let idx = guard
            .profiles
            .iter()
            .position(|p| p.id == profile_id)
            .ok_or_else(|| AppError::NotFound(format!("Profile {profile_id} not found")))?;

        guard.profiles.remove(idx);

        // Remove isolated profile folder (never delete root $APPDATA if default)
        if profile_id != DEFAULT_PROFILE_ID && is_valid_profile_id(profile_id) {
            let dir = self.profile_dir(profile_id);
            let _ = fs::remove_dir_all(dir);
        }

        let switched_dir = if guard.active_profile_id == profile_id {
            let fallback_id = guard.profiles[0].id.clone();
            guard.active_profile_id = fallback_id.clone();
            Some(self.profile_dir(&fallback_id))
        } else {
            None
        };

        Self::write_atomic(&self.registry_path, &guard)?;
        Ok(switched_dir)
    }

    fn write_atomic(path: &Path, registry: &ProfilesRegistry) -> AppResult<()> {
        let tmp_path = path.with_extension("json.tmp");
        let serialized = serde_json::to_string_pretty(registry)?;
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
    fn profile_id_validation_blocks_path_traversal() {
        assert!(is_valid_profile_id("default"));
        assert!(is_valid_profile_id("prof-0194abc_123"));
        assert!(!is_valid_profile_id(""));
        assert!(!is_valid_profile_id(".."));
        assert!(!is_valid_profile_id("../escape"));
        assert!(!is_valid_profile_id("foo/bar"));
        assert!(!is_valid_profile_id("foo\\bar"));
        assert!(!is_valid_profile_id("bad id"));
        assert!(!is_valid_profile_id(&"a".repeat(65)));
    }

    #[test]
    fn upsert_remote_profiles_ignores_traversal_ids() {
        let temp_dir = std::env::temp_dir().join(format!("ironlog-prof-test-{}", Uuid::now_v7()));
        let store = ProfilesStore::load_or_create(&temp_dir).unwrap();
        let added = store
            .upsert_remote_profiles(vec![
                UserProfile {
                    id: "../../etc".to_string(),
                    name: "Malicious".to_string(),
                    avatar_color: "#2563EB".to_string(),
                    bio: "".to_string(),
                    training_goal: "hypertrophy".to_string(),
                    experience_level: "intermediate".to_string(),
                    weekly_target_workouts: 4,
                    created_at: Utc::now().to_rfc3339(),
                    updated_at: Utc::now().to_rfc3339(),
                },
                UserProfile {
                    id: "prof-valid-2".to_string(),
                    name: "Valid Athlete".to_string(),
                    avatar_color: "#10B981".to_string(),
                    bio: "".to_string(),
                    training_goal: "strength".to_string(),
                    experience_level: "advanced".to_string(),
                    weekly_target_workouts: 5,
                    created_at: Utc::now().to_rfc3339(),
                    updated_at: Utc::now().to_rfc3339(),
                },
            ])
            .unwrap();
        assert_eq!(added, 1);
        let list = store.list().unwrap();
        assert_eq!(list.profiles.len(), 2);
        assert!(list.profiles.iter().all(|p| is_valid_profile_id(&p.id)));
        let _ = fs::remove_dir_all(&temp_dir);
    }
}
