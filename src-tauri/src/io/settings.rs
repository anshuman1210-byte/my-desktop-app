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
    pub e1rm_formula: String,        // "epley" | "brzycki"
    pub secondary_muscle_factor: f64, // default 0.5
    pub week_starts_on: String,      // "monday" | "sunday"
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
        }
    }
}

pub struct SettingsStore {
    path: PathBuf,
    current: Mutex<AppSettings>,
}

impl SettingsStore {
    pub fn load_or_create(path: impl AsRef<Path>) -> AppResult<Self> {
        let path = path.as_ref().to_path_buf();
        if let Some(parent) = path.parent() {
            fs::create_dir_all(parent)?;
        }

        let settings = if path.exists() {
            let raw = fs::read_to_string(&path)?;
            serde_json::from_str::<AppSettings>(&raw).unwrap_or_default()
        } else {
            let defaults = AppSettings::default();
            Self::write_atomic(&path, &defaults)?;
            defaults
        };

        Ok(Self {
            path,
            current: Mutex::new(settings),
        })
    }

    pub fn get(&self) -> AppResult<AppSettings> {
        let guard = self
            .current
            .lock()
            .map_err(|_| AppError::Internal("Settings mutex poisoned".to_string()))?;
        Ok(guard.clone())
    }

    pub fn save(&self, next: AppSettings) -> AppResult<AppSettings> {
        Self::validate(&next)?;
        let mut guard = self
            .current
            .lock()
            .map_err(|_| AppError::Internal("Settings mutex poisoned".to_string()))?;
        Self::write_atomic(&self.path, &next)?;
        *guard = next.clone();
        Ok(next)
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
        Ok(())
    }

    fn write_atomic(path: &Path, settings: &AppSettings) -> AppResult<()> {
        let tmp_path = path.with_extension("json.tmp");
        let serialized = serde_json::to_string_pretty(settings)?;
        fs::write(&tmp_path, serialized)?;
        fs::rename(&tmp_path, path)?;
        Ok(())
    }
}
