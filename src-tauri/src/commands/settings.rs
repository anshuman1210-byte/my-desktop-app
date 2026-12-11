use chrono::Utc;
use serde::Serialize;
use tauri::State;

use crate::commands::sync::set_sync_state;
use crate::db::Database;
use crate::domain::pr_engine::recalculate_all_e1rms_and_prs;
use crate::error::AppResult;
use crate::io::settings::{AppSettings, SettingsStore};

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BootstrapInfo {
    pub db_path: String,
    pub exercise_count: i64,
    pub muscle_group_count: i64,
    pub routine_count: i64,
    pub workout_count: i64,
    pub settings: AppSettings,
}

#[tauri::command]
pub fn settings_get(store: State<'_, SettingsStore>) -> AppResult<AppSettings> {
    store.get()
}

#[tauri::command]
pub fn settings_update(
    db: State<'_, Database>,
    store: State<'_, SettingsStore>,
    settings: AppSettings,
) -> AppResult<AppSettings> {
    let previous = store.get()?;
    let saved = store.save(settings)?;
    let now = Utc::now().to_rfc3339();
    db.with_conn(|conn| {
        set_sync_state(conn, "settings_updated_at", &now)?;
        if previous.analytics.e1rm_formula != saved.analytics.e1rm_formula {
            recalculate_all_e1rms_and_prs(conn, &saved.analytics.e1rm_formula)?;
        }
        Ok(())
    })?;
    Ok(saved)
}

#[tauri::command]
pub fn app_get_bootstrap_info(
    db: State<'_, Database>,
    store: State<'_, SettingsStore>,
) -> AppResult<BootstrapInfo> {
    let settings = store.get()?;
    let db_path = db.path().to_string_lossy().to_string();

    let (exercise_count, muscle_group_count, routine_count, workout_count) =
        db.with_conn(|conn| {
            let ex: i64 = conn.query_row(
                "SELECT COUNT(*) FROM exercises WHERE is_archived = 0",
                [],
                |r| r.get(0),
            )?;
            let mg: i64 =
                conn.query_row("SELECT COUNT(*) FROM muscle_groups", [], |r| r.get(0))?;
            let rt: i64 = conn.query_row(
                "SELECT COUNT(*) FROM routines WHERE is_archived = 0",
                [],
                |r| r.get(0),
            )?;
            let wk: i64 = conn.query_row(
                "SELECT COUNT(*) FROM workouts WHERE status = 'completed'",
                [],
                |r| r.get(0),
            )?;
            Ok((ex, mg, rt, wk))
        })?;

    Ok(BootstrapInfo {
        db_path,
        exercise_count,
        muscle_group_count,
        routine_count,
        workout_count,
        settings,
    })
}
