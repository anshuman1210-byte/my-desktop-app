use chrono::{DateTime, Datelike, Duration, Local};
use serde::{Deserialize, Serialize};
use tauri::State;

use crate::db::Database;
use crate::domain::pr_engine::round2;
use crate::error::AppResult;
use crate::io::profiles::{ProfilesRegistry, ProfilesStore, UserProfile};
use crate::io::settings::{AppSettings, SettingsStore};

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CreateProfilePayload {
    pub name: String,
    pub avatar_color: String,
    pub bio: String,
    pub training_goal: String,
    pub experience_level: String,
    pub weekly_target_workouts: u32,
    pub switch_immediately: bool,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SwitchProfileResult {
    pub registry: ProfilesRegistry,
    pub settings: AppSettings,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProfileStatsDto {
    pub total_workouts: i64,
    pub workouts_this_week: i64,
    pub total_volume_kg: f64,
    pub total_working_sets: i64,
    pub total_prs: i64,
    pub total_routines: i64,
}

#[tauri::command]
pub fn profile_list(store: State<'_, ProfilesStore>) -> AppResult<ProfilesRegistry> {
    store.list()
}

#[tauri::command]
pub fn profile_create(
    profiles: State<'_, ProfilesStore>,
    db: State<'_, Database>,
    settings_store: State<'_, SettingsStore>,
    payload: CreateProfilePayload,
) -> AppResult<SwitchProfileResult> {
    let created = profiles.create(
        payload.name,
        payload.avatar_color,
        payload.bio,
        payload.training_goal,
        payload.experience_level,
        payload.weekly_target_workouts,
    )?;

    let settings = if payload.switch_immediately {
        let dir = profiles.set_active(&created.id)?;
        db.switch_to(dir.join("ironlog.db"))?;
        settings_store.switch_to(dir.join("settings.json"))?
    } else {
        settings_store.get()?
    };

    Ok(SwitchProfileResult {
        registry: profiles.list()?,
        settings,
    })
}

#[tauri::command]
pub fn profile_update(
    profiles: State<'_, ProfilesStore>,
    profile: UserProfile,
) -> AppResult<ProfilesRegistry> {
    profiles.update(profile)?;
    profiles.list()
}

#[tauri::command]
pub fn profile_switch(
    profiles: State<'_, ProfilesStore>,
    db: State<'_, Database>,
    settings_store: State<'_, SettingsStore>,
    profile_id: String,
) -> AppResult<SwitchProfileResult> {
    let dir = profiles.set_active(&profile_id)?;
    db.switch_to(dir.join("ironlog.db"))?;
    let settings = settings_store.switch_to(dir.join("settings.json"))?;

    Ok(SwitchProfileResult {
        registry: profiles.list()?,
        settings,
    })
}

#[tauri::command]
pub fn profile_delete(
    profiles: State<'_, ProfilesStore>,
    db: State<'_, Database>,
    settings_store: State<'_, SettingsStore>,
    profile_id: String,
) -> AppResult<SwitchProfileResult> {
    let switched_dir = profiles.delete(&profile_id)?;
    let settings = if let Some(dir) = switched_dir {
        db.switch_to(dir.join("ironlog.db"))?;
        settings_store.switch_to(dir.join("settings.json"))?
    } else {
        settings_store.get()?
    };

    Ok(SwitchProfileResult {
        registry: profiles.list()?,
        settings,
    })
}

#[tauri::command]
pub fn profile_get_stats(
    db: State<'_, Database>,
    settings_store: State<'_, SettingsStore>,
) -> AppResult<ProfileStatsDto> {
    let settings = settings_store.get()?;
    let today = Local::now().date_naive();
    let offset = if settings.analytics.week_starts_on == "sunday" {
        today.weekday().num_days_from_sunday() as i64
    } else {
        today.weekday().num_days_from_monday() as i64
    };
    let week_start_date = today - Duration::days(offset);

    db.with_conn(|conn| {
        let (total_workouts, total_volume_kg, total_working_sets): (i64, f64, i64) = conn
            .query_row(
                "SELECT COUNT(*), COALESCE(SUM(total_volume_kg), 0), COALESCE(SUM(total_working_sets), 0)
                 FROM workouts WHERE status = 'completed'",
                [],
                |r| Ok((r.get(0)?, round2(r.get(1)?), r.get(2)?)),
            )?;

        let mut stmt = conn.prepare(
            "SELECT started_at FROM workouts WHERE status = 'completed'",
        )?;
        let rows = stmt.query_map([], |r| r.get::<_, String>(0))?;
        let mut workouts_this_week = 0_i64;
        for r in rows {
            if let Ok(dt) = DateTime::parse_from_rfc3339(&r?) {
                if dt.with_timezone(&Local).date_naive() >= week_start_date {
                    workouts_this_week += 1;
                }
            }
        }

        let total_prs: i64 = conn.query_row(
            "SELECT COUNT(*) FROM personal_records WHERE is_current = 1",
            [],
            |r| r.get(0),
        )?;

        let total_routines: i64 = conn.query_row(
            "SELECT COUNT(*) FROM routines WHERE is_archived = 0",
            [],
            |r| r.get(0),
        )?;

        Ok(ProfileStatsDto {
            total_workouts,
            workouts_this_week,
            total_volume_kg,
            total_working_sets,
            total_prs,
            total_routines,
        })
    })
}
