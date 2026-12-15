use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

use serde::{Deserialize, Serialize};

use crate::error::{AppError, AppResult};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UnitsSettings {
    pub weight: String,      // "kg" | "lb"
    pub distance: String,    // "km" | "mi"
    pub measurement: String, // "cm" | "in"
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AnalyticsSettings {
    pub e1rm_formula: String,         // "epley" | "brzycki"
    pub secondary_muscle_factor: f64, // default 0.5
    pub week_starts_on: String,       // "monday" | "sunday"
}

fn default_previous_set_mode() -> String {
    "overall".to_string()
}

fn default_timer_sound_preset() -> String {
    "beep".to_string()
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LoggerSettings {
    pub default_rest_seconds: u32,
    pub auto_start_rest_timer: bool,
    pub timer_sound_enabled: bool,
    pub timer_desktop_notification: bool,
    pub show_rpe_column: bool,
    pub keep_screen_awake: bool,
    #[serde(default = "default_previous_set_mode")]
    pub previous_set_mode: String, // "overall" | "routine"
    #[serde(default = "default_timer_sound_preset")]
    pub timer_sound_preset: String, // "beep" | "bell" | "chime" | "pulse"
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PlateCalculatorSettings {
    pub bar_weight_kg: f64,
    pub available_plates_kg: Vec<f64>,
    pub bar_weight_lb: f64,
    pub available_plates_lb: Vec<f64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BackupSettings {
    pub auto_backup_on_close: bool,
    pub retention_count: u32,
    pub custom_export_dir: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AppSettings {
    pub schema_version: u32,
    pub theme: String, // "dark" | "light"
    pub units: UnitsSettings,
    pub analytics: AnalyticsSettings,
    pub logger: LoggerSettings,
    pub plate_calculator: PlateCalculatorSettings,
    pub backup: BackupSettings,
    #[serde(default)]
    pub weekly_schedule: HashMap<String, Vec<String>>,
    #[serde(default)]
    pub pinned_exercise_notes: HashMap<String, String>,
    #[serde(default)]
    pub workout_tags: HashMap<String, Vec<String>>,
}

impl Default for AppSettings {
    fn default() -> Self {
        Self {
            schema_version: 1,
            theme: "dark".to_string(),
            units: UnitsSettings {
                weight: "kg".to_string(),
                distance: "km".to_string(),
                measurement: "cm".to_string(),
            },
            analytics: AnalyticsSettings {
                e1rm_formula: "epley".to_string(),
                secondary_muscle_factor: 0.5,
                week_starts_on: "monday".to_string(),
            },
            logger: LoggerSettings {
                default_rest_seconds: 90,
                auto_start_rest_timer: true,
                timer_sound_enabled: true,
                timer_desktop_notification: true,
                show_rpe_column: true,
                keep_screen_awake: false,
                previous_set_mode: default_previous_set_mode(),
                timer_sound_preset: default_timer_sound_preset(),
            },
            plate_calculator: PlateCalculatorSettings {
                bar_weight_kg: 20.0,
                available_plates_kg: vec![25.0, 20.0, 15.0, 10.0, 5.0, 2.5, 1.25],
                bar_weight_lb: 45.0,
                available_plates_lb: vec![45.0, 35.0, 25.0, 10.0, 5.0, 2.5],
            },
            backup: BackupSettings {
                auto_backup_on_close: true,
                retention_count: 14,
                custom_export_dir: None,
            },
            weekly_schedule: HashMap::new(),
            pinned_exercise_notes: HashMap::new(),
            workout_tags: HashMap::new(),
        }
    }
}

struct SettingsInner {
    path: PathBuf,
    current: AppSettings,
}

pub struct SettingsStore {
    inner: Mutex<SettingsInner>,
}

impl SettingsStore {
    pub fn load_or_create(path: impl AsRef<Path>) -> AppResult<Self> {
        let path = path.as_ref().to_path_buf();
        let settings = Self::read_or_init(&path)?;
        Ok(Self {
            inner: Mutex::new(SettingsInner {
                path,
                current: settings,
            }),
        })
    }

    pub fn switch_to(&self, new_path: impl AsRef<Path>) -> AppResult<AppSettings> {
        let new_path = new_path.as_ref().to_path_buf();
        let next = Self::read_or_init(&new_path)?;
        let mut guard = self
            .inner
            .lock()
            .map_err(|_| AppError::Internal("Settings mutex poisoned".to_string()))?;
        guard.path = new_path;
        guard.current = next.clone();
        Ok(next)
    }

    pub fn get(&self) -> AppResult<AppSettings> {
        let guard = self
            .inner
            .lock()
            .map_err(|_| AppError::Internal("Settings mutex poisoned".to_string()))?;
        Ok(guard.current.clone())
    }

    pub fn save(&self, next: AppSettings) -> AppResult<AppSettings> {
        Self::validate(&next)?;
        let mut guard = self
            .inner
            .lock()
            .map_err(|_| AppError::Internal("Settings mutex poisoned".to_string()))?;
        Self::write_atomic(&guard.path, &next)?;
        guard.current = next.clone();
        Ok(next)
    }

    fn read_or_init(path: &Path) -> AppResult<AppSettings> {
        if let Some(parent) = path.parent() {
            fs::create_dir_all(parent)?;
        }
        if let Ok(meta) = fs::symlink_metadata(path) {
            if meta.file_type().is_symlink() {
                return Err(AppError::Validation(
                    "Refusing to load settings through a symbolic link".to_string(),
                ));
            }
            if meta.file_type().is_file() {
                crate::io::restrict_file_permissions(path);
                let raw = fs::read_to_string(path)?;
                return Ok(serde_json::from_str::<AppSettings>(&raw).unwrap_or_default());
            }
        }
        let defaults = AppSettings::default();
        Self::write_atomic(path, &defaults)?;
        Ok(defaults)
    }

    fn validate(settings: &AppSettings) -> AppResult<()> {
        if !matches!(settings.theme.as_str(), "dark" | "light") {
            return Err(AppError::Validation("Invalid theme".to_string()));
        }
        if !matches!(settings.units.weight.as_str(), "kg" | "lb") {
            return Err(AppError::Validation("Invalid weight unit".to_string()));
        }
        if !matches!(settings.units.distance.as_str(), "km" | "mi") {
            return Err(AppError::Validation("Invalid distance unit".to_string()));
        }
        if !matches!(settings.units.measurement.as_str(), "cm" | "in") {
            return Err(AppError::Validation("Invalid measurement unit".to_string()));
        }
        if !matches!(settings.analytics.e1rm_formula.as_str(), "epley" | "brzycki") {
            return Err(AppError::Validation("Invalid e1RM formula".to_string()));
        }
        if !matches!(settings.analytics.week_starts_on.as_str(), "monday" | "sunday") {
            return Err(AppError::Validation("Invalid week start day".to_string()));
        }
        if !(0.0..=1.0).contains(&settings.analytics.secondary_muscle_factor) {
            return Err(AppError::Validation(
                "Secondary muscle factor must be between 0.0 and 1.0".to_string(),
            ));
        }
        if let Some(ref custom_dir) = settings.backup.custom_export_dir {
            let trimmed = custom_dir.trim();
            if trimmed.len() > 512
                || trimmed.contains('\0')
                || Path::new(trimmed)
                    .components()
                    .any(|c| matches!(c, std::path::Component::ParentDir))
            {
                return Err(AppError::Validation(
                    "Invalid custom export directory path".to_string(),
                ));
            }
        }
        Ok(())
    }

    fn write_atomic(path: &Path, settings: &AppSettings) -> AppResult<()> {
        let tmp_path = path.with_extension("json.tmp");
        let serialized = serde_json::to_string_pretty(settings)?;
        fs::write(&tmp_path, serialized)?;
        crate::io::restrict_file_permissions(&tmp_path);
        fs::rename(&tmp_path, path)?;
        crate::io::restrict_file_permissions(path);
        Ok(())
    }
}
