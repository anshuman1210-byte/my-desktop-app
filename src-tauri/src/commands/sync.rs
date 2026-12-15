use std::collections::{HashMap, HashSet};
use std::fs;
use std::path::{Path, PathBuf};

use chrono::{DateTime, Utc};
use rusqlite::{Connection, OptionalExtension, params};
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, State};

use crate::commands::measurements::{
    MAX_PHOTO_BYTES, MAX_THUMB_BYTES, decode_base64, detect_and_validate_image_bytes,
    encode_base64, mime_for_rel_path, photos_dir,
};
use crate::io::crypto::{constant_time_eq, sha256_hex};
use crate::db::Database;
use crate::domain::pr_engine::{recalculate_all_e1rms_and_prs, recalculate_prs_for_exercises};
use crate::error::{AppError, AppResult};
use crate::io::cloud_sync::{CloudSyncConfig, CloudSyncStore};
use crate::io::profiles::{ProfilesStore, UserProfile};
use crate::io::settings::{AppSettings, SettingsStore};

pub fn record_tombstone(conn: &Connection, entity_type: &str, entity_id: &str) -> AppResult<()> {
    let now = Utc::now().to_rfc3339();
    conn.execute(
        "INSERT INTO sync_tombstones (entity_type, entity_id, deleted_at)
         VALUES (?1, ?2, ?3)
         ON CONFLICT(entity_type, entity_id) DO UPDATE SET deleted_at = excluded.deleted_at",
        params![entity_type, entity_id, now],
    )?;
    Ok(())
}

pub fn set_sync_state(conn: &Connection, key: &str, value: &str) -> AppResult<()> {
    conn.execute(
        "INSERT INTO sync_state (key, value) VALUES (?1, ?2)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value",
        params![key, value],
    )?;
    Ok(())
}

pub fn get_sync_state(conn: &Connection, key: &str) -> AppResult<Option<String>> {
    let val: Option<String> = conn
        .query_row(
            "SELECT value FROM sync_state WHERE key = ?1",
            params![key],
            |r| r.get(0),
        )
        .optional()?;
    Ok(val)
}

fn parse_ts(raw: &str) -> Option<DateTime<chrono::FixedOffset>> {
    DateTime::parse_from_rfc3339(raw).ok()
}

fn ts_gt(a: &str, b: &str) -> bool {
    match (parse_ts(a), parse_ts(b)) {
        (Some(ta), Some(tb)) => ta > tb,
        _ => a > b,
    }
}

fn max_ts<'a>(a: Option<&'a str>, b: Option<&'a str>) -> Option<&'a str> {
    match (a, b) {
        (Some(x), Some(y)) => {
            if ts_gt(x, y) {
                Some(x)
            } else {
                Some(y)
            }
        }
        (Some(x), None) => Some(x),
        (None, Some(y)) => Some(y),
        (None, None) => None,
    }
}

const MAX_REMOTE_SYNC_ENTITIES: usize = 20_000;

/// Strict allowlist for synced progress-photo relative paths:
/// `<stem>.<ext>` or `thumbs/<stem>.<ext>` where `<stem>` is 1..=64 ASCII `[A-Za-z0-9_-]`
/// and `<ext>` is one of `jpg`, `jpeg`, `png`, `webp`.
fn validate_photo_rel_path(rel: &str) -> AppResult<()> {
    let trimmed = rel.trim();
    if trimmed.is_empty() || trimmed != rel {
        return Err(AppError::Validation("Invalid photo relative path".to_string()));
    }
    let filename = trimmed.strip_prefix("thumbs/").unwrap_or(trimmed);
    if filename.contains('/') || filename.contains('\\') || filename.contains("..") {
        return Err(AppError::Validation("Invalid photo relative path".to_string()));
    }
    let (stem, ext) = filename
        .rsplit_once('.')
        .ok_or_else(|| AppError::Validation("Photo path missing valid image extension".to_string()))?;
    if stem.is_empty()
        || stem.len() > 64
        || !stem
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
    {
        return Err(AppError::Validation("Invalid photo filename characters".to_string()));
    }
    if !matches!(ext, "jpg" | "jpeg" | "png" | "webp") {
        return Err(AppError::Validation("Unsupported photo file extension".to_string()));
    }
    Ok(())
}

/// Resolves a validated relative photo path inside `root`, rejecting symlinks and
/// verifying canonical parent containment inside `root`.
pub(crate) fn resolve_safe_photo_path(root: &Path, rel: &str) -> AppResult<PathBuf> {
    validate_photo_rel_path(rel)?;
    fs::create_dir_all(root)?;
    let canonical_root = fs::canonicalize(root)?;
    let candidate = root.join(rel);

    if let Some(parent) = candidate.parent() {
        fs::create_dir_all(parent)?;
        if let Ok(parent_meta) = fs::symlink_metadata(parent) {
            if parent_meta.file_type().is_symlink() {
                return Err(AppError::Validation(
                    "Refusing to access photos through a symbolic link directory".to_string(),
                ));
            }
        }
        let canonical_parent = fs::canonicalize(parent)?;
        if !canonical_parent.starts_with(&canonical_root) {
            return Err(AppError::Validation(
                "Photo path escapes the photos directory".to_string(),
            ));
        }
    }

    if let Ok(meta) = fs::symlink_metadata(&candidate) {
        if meta.file_type().is_symlink() || !meta.file_type().is_file() {
            return Err(AppError::Validation(
                "Refusing to read or write photo through a symbolic link".to_string(),
            ));
        }
    }

    Ok(candidate)
}

// ============================================================
// SYNC DTOS
// ============================================================
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SyncEntityRecord {
    pub entity_type: String,
    pub entity_id: String,
    pub payload: serde_json::Value,
    pub updated_at: String,
    pub deleted_at: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SyncProfilePayload {
    pub profile_id: String,
    pub name: String,
    pub avatar_color: String,
    pub bio: String,
    pub training_goal: String,
    pub experience_level: String,
    pub weekly_target_workouts: u32,
    pub settings: AppSettings,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LocalPhotoAsset {
    pub id: String,
    pub rel_path: String,
    pub thumb_rel_path: String,
    pub mime_type: String,
    pub sha256: String,
    pub has_full_file: bool,
    pub has_thumb_file: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LocalSyncSnapshotDto {
    pub profile: SyncProfilePayload,
    pub last_server_cursor: Option<String>,
    pub last_synced_at: Option<String>,
    pub entities: Vec<SyncEntityRecord>,
    pub photo_assets: Vec<LocalPhotoAsset>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ApplyRemoteSyncPayload {
    pub remote_profile: Option<SyncProfilePayload>,
    #[serde(default)]
    pub all_remote_profiles: Vec<SyncProfilePayload>,
    pub remote_entities: Vec<SyncEntityRecord>,
    pub new_server_cursor: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ApplyRemoteSyncResult {
    pub applied_upserts: usize,
    pub applied_deletes: usize,
    pub skipped_older: usize,
    pub profile_updated: bool,
    pub missing_photo_ids: Vec<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SyncPhotoBytesDto {
    pub id: String,
    pub rel_path: String,
    pub thumb_rel_path: String,
    pub mime_type: String,
    pub full_base64: Option<String>,
    pub thumb_base64: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WritePhotoBytesPayload {
    pub rel_path: String,
    pub thumb_rel_path: String,
    pub full_base64: Option<String>,
    pub thumb_base64: Option<String>,
}

// Entity payload shapes
#[derive(Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct ExercisePayload {
    id: String,
    name: String,
    equipment: String,
    exercise_type: String,
    instructions: Option<String>,
    default_rest_sec: Option<i64>,
    weight_unit_override: Option<String>,
    #[serde(default)]
    is_archived: bool,
    #[serde(default)]
    primary_muscles: Vec<String>,
    #[serde(default)]
    secondary_muscles: Vec<String>,
    created_at: String,
}

#[derive(Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct ExerciseOverridePayload {
    id: String,
    instructions: Option<String>,
    default_rest_sec: Option<i64>,
    weight_unit_override: Option<String>,
}

#[derive(Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct RoutineFolderPayload {
    id: String,
    name: String,
    sort_order: i64,
    created_at: String,
}

#[derive(Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct RoutineSetPayload {
    id: String,
    set_index: i64,
    set_type: String,
    target_weight_kg: Option<f64>,
    target_reps_min: Option<i64>,
    target_reps_max: Option<i64>,
    #[serde(default)]
    target_duration_s: Option<i64>,
    #[serde(default)]
    target_distance_m: Option<f64>,
    target_rpe: Option<f64>,
}

#[derive(Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct RoutineExercisePayload {
    id: String,
    exercise_id: String,
    sort_order: i64,
    superset_id: Option<String>,
    rest_seconds: Option<i64>,
    notes: Option<String>,
    sets: Vec<RoutineSetPayload>,
}

#[derive(Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct RoutinePayload {
    id: String,
    folder_id: Option<String>,
    name: String,
    notes: Option<String>,
    sort_order: i64,
    #[serde(default)]
    is_archived: bool,
    created_at: String,
    exercises: Vec<RoutineExercisePayload>,
}

#[derive(Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct WorkoutSetPayload {
    id: String,
    set_index: i64,
    set_type: String,
    weight_kg: Option<f64>,
    reps: Option<i64>,
    duration_seconds: Option<i64>,
    distance_meters: Option<f64>,
    rpe: Option<f64>,
    rir: Option<i64>,
    effective_weight_kg: Option<f64>,
    e1rm_kg: Option<f64>,
    set_volume_kg: Option<f64>,
    is_completed: bool,
    completed_at: Option<String>,
}

#[derive(Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct WorkoutExercisePayload {
    id: String,
    exercise_id: String,
    sort_order: i64,
    superset_id: Option<String>,
    rest_seconds: Option<i64>,
    notes: Option<String>,
    sets: Vec<WorkoutSetPayload>,
}

#[derive(Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct WorkoutPayload {
    id: String,
    routine_id: Option<String>,
    title: String,
    notes: Option<String>,
    started_at: String,
    ended_at: Option<String>,
    duration_seconds: Option<i64>,
    total_volume_kg: f64,
    total_working_sets: i64,
    total_reps: i64,
    created_at: String,
    exercises: Vec<WorkoutExercisePayload>,
}

#[derive(Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct MeasurementMetricPayload {
    id: String,
    name: String,
    unit_category: String,
    custom_unit: Option<String>,
    sort_order: i64,
}

#[derive(Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct MeasurementPayload {
    id: String,
    metric_id: String,
    value_canonical: f64,
    recorded_at: String,
    notes: Option<String>,
    created_at: String,
}

#[derive(Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct PhotoPayload {
    id: String,
    recorded_at: String,
    pose: String,
    rel_path: String,
    thumb_rel_path: String,
    sha256: String,
    notes: Option<String>,
    created_at: String,
}

// ============================================================
// CONFIG COMMANDS
// ============================================================
#[tauri::command]
pub fn sync_config_get(store: State<'_, CloudSyncStore>) -> AppResult<CloudSyncConfig> {
    store.get()
}

#[tauri::command]
pub fn sync_config_save(
    store: State<'_, CloudSyncStore>,
    config: CloudSyncConfig,
) -> AppResult<CloudSyncConfig> {
    store.save(config)
}

#[tauri::command]
pub fn sync_config_clear_session(store: State<'_, CloudSyncStore>) -> AppResult<CloudSyncConfig> {
    store.clear_session()
}

// ============================================================
// CORE SNAPSHOT & MERGE ENGINE
// ============================================================
fn collect_local_snapshot_from_conn(
    conn: &Connection,
    profile: &UserProfile,
    settings: &AppSettings,
    photos_root: Option<&Path>,
) -> AppResult<LocalSyncSnapshotDto> {
    let last_server_cursor = get_sync_state(conn, "last_server_cursor")?;
    let last_synced_at = get_sync_state(conn, "last_synced_at")?;
    let settings_updated_at = get_sync_state(conn, "settings_updated_at")?;

    let profile_updated_at = max_ts(
        if profile.updated_at.is_empty() {
            Some(profile.created_at.as_str())
        } else {
            Some(profile.updated_at.as_str())
        },
        settings_updated_at.as_deref(),
    )
    .unwrap_or(profile.created_at.as_str())
    .to_string();

    let profile_payload = SyncProfilePayload {
        profile_id: profile.id.clone(),
        name: profile.name.clone(),
        avatar_color: profile.avatar_color.clone(),
        bio: profile.bio.clone(),
        training_goal: profile.training_goal.clone(),
        experience_level: profile.experience_level.clone(),
        weekly_target_workouts: profile.weekly_target_workouts,
        settings: settings.clone(),
        updated_at: profile_updated_at,
    };

    let mut entities: Vec<SyncEntityRecord> = Vec::new();

    // 1. Custom exercises
    {
        let mut stmt = conn.prepare(
            "SELECT id, name, equipment, exercise_type, instructions, default_rest_sec,
                    weight_unit_override, is_archived, created_at, updated_at
             FROM exercises WHERE is_custom = 1",
        )?;
        let rows = stmt.query_map([], |r| {
            Ok((
                ExercisePayload {
                    id: r.get(0)?,
                    name: r.get(1)?,
                    equipment: r.get(2)?,
                    exercise_type: r.get(3)?,
                    instructions: r.get(4)?,
                    default_rest_sec: r.get(5)?,
                    weight_unit_override: r.get(6)?,
                    is_archived: r.get::<_, i64>(7)? != 0,
                    primary_muscles: Vec::new(),
                    secondary_muscles: Vec::new(),
                    created_at: r.get(8)?,
                },
                r.get::<_, String>(9)?,
            ))
        })?;
        let mut list = Vec::new();
        for r in rows {
            list.push(r?);
        }
        for (mut ex, updated_at) in list {
            let mut ms = conn.prepare(
                "SELECT muscle_group_id, role FROM exercise_muscles WHERE exercise_id = ?1",
            )?;
            let mrows = ms.query_map(params![ex.id], |r| {
                Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?))
            })?;
            for mr in mrows {
                let (mg, role) = mr?;
                if role == "primary" {
                    ex.primary_muscles.push(mg);
                } else {
                    ex.secondary_muscles.push(mg);
                }
            }
            let entity_id = ex.id.clone();
            entities.push(SyncEntityRecord {
                entity_type: "exercise".to_string(),
                entity_id,
                payload: serde_json::to_value(&ex)?,
                updated_at,
                deleted_at: None,
            });
        }
    }

    // 2. Built-in exercise overrides (only where user customized unit/rest/instructions)
    {
        let mut stmt = conn.prepare(
            "SELECT id, instructions, default_rest_sec, weight_unit_override, created_at, updated_at
             FROM exercises
             WHERE is_custom = 0
               AND (updated_at != created_at OR weight_unit_override IS NOT NULL OR instructions IS NOT NULL)",
        )?;
        let rows = stmt.query_map([], |r| {
            Ok((
                ExerciseOverridePayload {
                    id: r.get(0)?,
                    instructions: r.get(1)?,
                    default_rest_sec: r.get(2)?,
                    weight_unit_override: r.get(3)?,
                },
                r.get::<_, String>(5)?,
            ))
        })?;
        for r in rows {
            let (ov, updated_at) = r?;
            let entity_id = ov.id.clone();
            entities.push(SyncEntityRecord {
                entity_type: "exercise_override".to_string(),
                entity_id,
                payload: serde_json::to_value(&ov)?,
                updated_at,
                deleted_at: None,
            });
        }
    }

    // 3. Routine folders
    {
        let mut stmt = conn.prepare(
            "SELECT id, name, sort_order, created_at, updated_at FROM routine_folders",
        )?;
        let rows = stmt.query_map([], |r| {
            Ok((
                RoutineFolderPayload {
                    id: r.get(0)?,
                    name: r.get(1)?,
                    sort_order: r.get(2)?,
                    created_at: r.get(3)?,
                },
                r.get::<_, String>(4)?,
            ))
        })?;
        for r in rows {
            let (folder, updated_at) = r?;
            let entity_id = folder.id.clone();
            entities.push(SyncEntityRecord {
                entity_type: "routine_folder".to_string(),
                entity_id,
                payload: serde_json::to_value(&folder)?,
                updated_at,
                deleted_at: None,
            });
        }
    }

    // 4. Routines
    {
        let mut stmt = conn.prepare(
            "SELECT id, folder_id, name, notes, sort_order, is_archived, created_at, updated_at
             FROM routines",
        )?;
        let rows = stmt.query_map([], |r| {
            Ok((
                RoutinePayload {
                    id: r.get(0)?,
                    folder_id: r.get(1)?,
                    name: r.get(2)?,
                    notes: r.get(3)?,
                    sort_order: r.get(4)?,
                    is_archived: r.get::<_, i64>(5)? != 0,
                    created_at: r.get(6)?,
                    exercises: Vec::new(),
                },
                r.get::<_, String>(7)?,
            ))
        })?;
        let mut list = Vec::new();
        for r in rows {
            list.push(r?);
        }
        for (mut rt, updated_at) in list {
            let mut ex_stmt = conn.prepare(
                "SELECT id, exercise_id, sort_order, superset_id, rest_seconds, notes
                 FROM routine_exercises WHERE routine_id = ?1 ORDER BY sort_order ASC",
            )?;
            let ex_rows = ex_stmt.query_map(params![rt.id], |r| {
                Ok(RoutineExercisePayload {
                    id: r.get(0)?,
                    exercise_id: r.get(1)?,
                    sort_order: r.get(2)?,
                    superset_id: r.get(3)?,
                    rest_seconds: r.get(4)?,
                    notes: r.get(5)?,
                    sets: Vec::new(),
                })
            })?;
            for ex in ex_rows {
                rt.exercises.push(ex?);
            }
            for ex in &mut rt.exercises {
                let mut s_stmt = conn.prepare(
                    "SELECT id, set_index, set_type, target_weight_kg, target_reps_min,
                            target_reps_max, target_duration_s, target_distance_m, target_rpe
                     FROM routine_sets WHERE routine_exercise_id = ?1 ORDER BY set_index ASC",
                )?;
                let s_rows = s_stmt.query_map(params![ex.id], |r| {
                    Ok(RoutineSetPayload {
                        id: r.get(0)?,
                        set_index: r.get(1)?,
                        set_type: r.get(2)?,
                        target_weight_kg: r.get(3)?,
                        target_reps_min: r.get(4)?,
                        target_reps_max: r.get(5)?,
                        target_duration_s: r.get(6)?,
                        target_distance_m: r.get(7)?,
                        target_rpe: r.get(8)?,
                    })
                })?;
                for s in s_rows {
                    ex.sets.push(s?);
                }
            }
            let entity_id = rt.id.clone();
            entities.push(SyncEntityRecord {
                entity_type: "routine".to_string(),
                entity_id,
                payload: serde_json::to_value(&rt)?,
                updated_at,
                deleted_at: None,
            });
        }
    }

    // 5. Completed workouts
    {
        let mut stmt = conn.prepare(
            "SELECT id, routine_id, title, notes, started_at, ended_at, duration_seconds,
                    total_volume_kg, total_working_sets, total_reps, created_at, updated_at
             FROM workouts WHERE status = 'completed'",
        )?;
        let rows = stmt.query_map([], |r| {
            Ok((
                WorkoutPayload {
                    id: r.get(0)?,
                    routine_id: r.get(1)?,
                    title: r.get(2)?,
                    notes: r.get(3)?,
                    started_at: r.get(4)?,
                    ended_at: r.get(5)?,
                    duration_seconds: r.get(6)?,
                    total_volume_kg: r.get(7)?,
                    total_working_sets: r.get(8)?,
                    total_reps: r.get(9)?,
                    created_at: r.get(10)?,
                    exercises: Vec::new(),
                },
                r.get::<_, String>(11)?,
            ))
        })?;
        let mut list = Vec::new();
        for r in rows {
            list.push(r?);
        }
        for (mut wk, updated_at) in list {
            let mut ex_stmt = conn.prepare(
                "SELECT id, exercise_id, sort_order, superset_id, rest_seconds, notes
                 FROM workout_exercises WHERE workout_id = ?1 ORDER BY sort_order ASC",
            )?;
            let ex_rows = ex_stmt.query_map(params![wk.id], |r| {
                Ok(WorkoutExercisePayload {
                    id: r.get(0)?,
                    exercise_id: r.get(1)?,
                    sort_order: r.get(2)?,
                    superset_id: r.get(3)?,
                    rest_seconds: r.get(4)?,
                    notes: r.get(5)?,
                    sets: Vec::new(),
                })
            })?;
            for ex in ex_rows {
                wk.exercises.push(ex?);
            }
            for ex in &mut wk.exercises {
                let mut s_stmt = conn.prepare(
                    "SELECT id, set_index, set_type, weight_kg, reps, duration_seconds,
                            distance_meters, rpe, rir, effective_weight_kg, e1rm_kg,
                            set_volume_kg, is_completed, completed_at
                     FROM workout_sets WHERE workout_exercise_id = ?1 ORDER BY set_index ASC",
                )?;
                let s_rows = s_stmt.query_map(params![ex.id], |r| {
                    Ok(WorkoutSetPayload {
                        id: r.get(0)?,
                        set_index: r.get(1)?,
                        set_type: r.get(2)?,
                        weight_kg: r.get(3)?,
                        reps: r.get(4)?,
                        duration_seconds: r.get(5)?,
                        distance_meters: r.get(6)?,
                        rpe: r.get(7)?,
                        rir: r.get(8)?,
                        effective_weight_kg: r.get(9)?,
                        e1rm_kg: r.get(10)?,
                        set_volume_kg: r.get(11)?,
                        is_completed: r.get::<_, i64>(12)? != 0,
                        completed_at: r.get(13)?,
                    })
                })?;
                for s in s_rows {
                    ex.sets.push(s?);
                }
            }
            let entity_id = wk.id.clone();
            entities.push(SyncEntityRecord {
                entity_type: "workout".to_string(),
                entity_id,
                payload: serde_json::to_value(&wk)?,
                updated_at,
                deleted_at: None,
            });
        }
    }

    // 6. Custom measurement metrics
    {
        let mut stmt = conn.prepare(
            "SELECT id, name, unit_category, custom_unit, sort_order
             FROM measurement_metrics WHERE is_builtin = 0",
        )?;
        let rows = stmt.query_map([], |r| {
            Ok(MeasurementMetricPayload {
                id: r.get(0)?,
                name: r.get(1)?,
                unit_category: r.get(2)?,
                custom_unit: r.get(3)?,
                sort_order: r.get(4)?,
            })
        })?;
        for r in rows {
            let m = r?;
            let ts_key = format!("metric_ts:{}", m.id);
            let updated_at = get_sync_state(conn, &ts_key)?
                .unwrap_or_else(|| profile.created_at.clone());
            let entity_id = m.id.clone();
            entities.push(SyncEntityRecord {
                entity_type: "measurement_metric".to_string(),
                entity_id,
                payload: serde_json::to_value(&m)?,
                updated_at,
                deleted_at: None,
            });
        }
    }

    // 7. Body measurements
    {
        let mut stmt = conn.prepare(
            "SELECT id, metric_id, value_canonical, recorded_at, notes, created_at
             FROM body_measurements",
        )?;
        let rows = stmt.query_map([], |r| {
            Ok(MeasurementPayload {
                id: r.get(0)?,
                metric_id: r.get(1)?,
                value_canonical: r.get(2)?,
                recorded_at: r.get(3)?,
                notes: r.get(4)?,
                created_at: r.get(5)?,
            })
        })?;
        for r in rows {
            let bm = r?;
            let entity_id = bm.id.clone();
            let updated_at = bm.created_at.clone();
            entities.push(SyncEntityRecord {
                entity_type: "measurement".to_string(),
                entity_id,
                payload: serde_json::to_value(&bm)?,
                updated_at,
                deleted_at: None,
            });
        }
    }

    // 8. Progress photos metadata + disk manifest
    let mut photo_assets: Vec<LocalPhotoAsset> = Vec::new();
    {
        let mut stmt = conn.prepare(
            "SELECT id, recorded_at, pose, rel_path, thumb_rel_path, sha256, notes, created_at
             FROM progress_photos",
        )?;
        let rows = stmt.query_map([], |r| {
            Ok(PhotoPayload {
                id: r.get(0)?,
                recorded_at: r.get(1)?,
                pose: r.get(2)?,
                rel_path: r.get(3)?,
                thumb_rel_path: r.get(4)?,
                sha256: r.get(5)?,
                notes: r.get(6)?,
                created_at: r.get(7)?,
            })
        })?;
        for r in rows {
            let ph = r?;
            let (has_full, has_thumb) = match photos_root {
                Some(root) => (
                    root.join(&ph.rel_path).is_file(),
                    root.join(&ph.thumb_rel_path).is_file(),
                ),
                None => (false, false),
            };
            photo_assets.push(LocalPhotoAsset {
                id: ph.id.clone(),
                rel_path: ph.rel_path.clone(),
                thumb_rel_path: ph.thumb_rel_path.clone(),
                mime_type: mime_for_rel_path(&ph.rel_path, &ph.sha256).to_string(),
                sha256: ph.sha256.clone(),
                has_full_file: has_full,
                has_thumb_file: has_thumb,
            });
            let entity_id = ph.id.clone();
            let updated_at = ph.created_at.clone();
            entities.push(SyncEntityRecord {
                entity_type: "photo".to_string(),
                entity_id,
                payload: serde_json::to_value(&ph)?,
                updated_at,
                deleted_at: None,
            });
        }
    }

    // 9. Local soft-delete tombstones
    {
        let mut stmt = conn.prepare(
            "SELECT entity_type, entity_id, deleted_at FROM sync_tombstones",
        )?;
        let rows = stmt.query_map([], |r| {
            Ok((
                r.get::<_, String>(0)?,
                r.get::<_, String>(1)?,
                r.get::<_, String>(2)?,
            ))
        })?;
        for r in rows {
            let (entity_type, entity_id, deleted_at) = r?;
            entities.push(SyncEntityRecord {
                entity_type,
                entity_id,
                payload: serde_json::json!({}),
                updated_at: deleted_at.clone(),
                deleted_at: Some(deleted_at),
            });
        }
    }

    Ok(LocalSyncSnapshotDto {
        profile: profile_payload,
        last_server_cursor,
        last_synced_at,
        entities,
        photo_assets,
    })
}

fn local_entity_timestamp(
    tx: &Connection,
    entity_type: &str,
    entity_id: &str,
) -> AppResult<Option<String>> {
    let tomb_ts: Option<String> = tx
        .query_row(
            "SELECT deleted_at FROM sync_tombstones WHERE entity_type = ?1 AND entity_id = ?2",
            params![entity_type, entity_id],
            |r| r.get(0),
        )
        .optional()?;

    let live_ts: Option<String> = match entity_type {
        "exercise" | "exercise_override" => tx
            .query_row(
                "SELECT updated_at FROM exercises WHERE id = ?1",
                params![entity_id],
                |r| r.get(0),
            )
            .optional()?,
        "routine_folder" => tx
            .query_row(
                "SELECT updated_at FROM routine_folders WHERE id = ?1",
                params![entity_id],
                |r| r.get(0),
            )
            .optional()?,
        "routine" => tx
            .query_row(
                "SELECT updated_at FROM routines WHERE id = ?1",
                params![entity_id],
                |r| r.get(0),
            )
            .optional()?,
        "workout" => tx
            .query_row(
                "SELECT updated_at FROM workouts WHERE id = ?1",
                params![entity_id],
                |r| r.get(0),
            )
            .optional()?,
        "measurement_metric" => {
            let exists: bool = tx
                .query_row(
                    "SELECT COUNT(1) FROM measurement_metrics WHERE id = ?1",
                    params![entity_id],
                    |r| Ok(r.get::<_, i64>(0)? > 0),
                )?;
            if exists {
                get_sync_state(tx, &format!("metric_ts:{entity_id}"))?
                    .or_else(|| Some("1970-01-01T00:00:00Z".to_string()))
            } else {
                None
            }
        }
        "measurement" => tx
            .query_row(
                "SELECT created_at FROM body_measurements WHERE id = ?1",
                params![entity_id],
                |r| r.get(0),
            )
            .optional()?,
        "photo" => tx
            .query_row(
                "SELECT created_at FROM progress_photos WHERE id = ?1",
                params![entity_id],
                |r| r.get(0),
            )
            .optional()?,
        _ => None,
    };

    Ok(max_ts(live_ts.as_deref(), tomb_ts.as_deref()).map(|s| s.to_string()))
}

fn entity_sort_rank(entity_type: &str) -> u8 {
    match entity_type {
        "exercise" => 1,
        "exercise_override" => 2,
        "routine_folder" => 3,
        "routine" => 4,
        "workout" => 5,
        "measurement_metric" => 6,
        "measurement" => 7,
        "photo" => 8,
        _ => 9,
    }
}

fn apply_remote_entities_on_conn(
    conn: &mut Connection,
    mut remote_entities: Vec<SyncEntityRecord>,
    new_server_cursor: Option<&str>,
    photos_root: Option<&Path>,
) -> AppResult<(usize, usize, usize, Vec<String>, Vec<(String, String)>)> {
    remote_entities.sort_by_key(|e| {
        let is_del = if e.deleted_at.is_some() { 1u8 } else { 0u8 };
        (is_del, entity_sort_rank(&e.entity_type))
    });

    let mut applied_upserts = 0usize;
    let mut applied_deletes = 0usize;
    let mut skipped_older = 0usize;
    let mut affected_pr_exercises: HashSet<String> = HashSet::new();
    let mut deleted_photo_paths: Vec<(String, String)> = Vec::new();
    let mut candidate_photo_ids: Vec<String> = Vec::new();

    let tx = conn.transaction()?;

    for rec in remote_entities {
        let remote_ts = max_ts(Some(rec.updated_at.as_str()), rec.deleted_at.as_deref())
            .unwrap_or(rec.updated_at.as_str())
            .to_string();

        if let Some(local_ts) = local_entity_timestamp(&tx, &rec.entity_type, &rec.entity_id)? {
            if !ts_gt(&remote_ts, &local_ts) {
                skipped_older += 1;
                continue;
            }
        }

        if let Some(ref deleted_at) = rec.deleted_at {
            // Apply remote soft-delete tombstone
            match rec.entity_type.as_str() {
                "exercise" => {
                    let usage: i64 = tx.query_row(
                        "SELECT (SELECT COUNT(*) FROM workout_exercises WHERE exercise_id = ?1)
                              + (SELECT COUNT(*) FROM routine_exercises WHERE exercise_id = ?1)",
                        params![rec.entity_id],
                        |r| r.get(0),
                    )?;
                    if usage == 0 {
                        tx.execute(
                            "DELETE FROM exercises WHERE id = ?1 AND is_custom = 1",
                            params![rec.entity_id],
                        )?;
                    } else {
                        tx.execute(
                            "UPDATE exercises SET is_archived = 1, updated_at = ?1 WHERE id = ?2 AND is_custom = 1",
                            params![deleted_at, rec.entity_id],
                        )?;
                    }
                }
                "routine_folder" => {
                    tx.execute(
                        "DELETE FROM routine_folders WHERE id = ?1",
                        params![rec.entity_id],
                    )?;
                }
                "routine" => {
                    tx.execute("DELETE FROM routines WHERE id = ?1", params![rec.entity_id])?;
                }
                "workout" => {
                    let mut stmt = tx.prepare(
                        "SELECT DISTINCT exercise_id FROM workout_exercises WHERE workout_id = ?1",
                    )?;
                    let rows = stmt.query_map(params![rec.entity_id], |r| r.get::<_, String>(0))?;
                    for ex_id in rows {
                        affected_pr_exercises.insert(ex_id?);
                    }
                    drop(stmt);
                    tx.execute("DELETE FROM workouts WHERE id = ?1", params![rec.entity_id])?;
                }
                "measurement_metric" => {
                    tx.execute(
                        "DELETE FROM measurement_metrics WHERE id = ?1 AND is_builtin = 0",
                        params![rec.entity_id],
                    )?;
                }
                "measurement" => {
                    tx.execute(
                        "DELETE FROM body_measurements WHERE id = ?1",
                        params![rec.entity_id],
                    )?;
                }
                "photo" => {
                    if let Ok((rel, thumb)) = tx.query_row(
                        "SELECT rel_path, thumb_rel_path FROM progress_photos WHERE id = ?1",
                        params![rec.entity_id],
                        |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?)),
                    ) {
                        deleted_photo_paths.push((rel, thumb));
                    }
                    tx.execute(
                        "DELETE FROM progress_photos WHERE id = ?1",
                        params![rec.entity_id],
                    )?;
                }
                _ => {}
            }

            tx.execute(
                "INSERT INTO sync_tombstones (entity_type, entity_id, deleted_at)
                 VALUES (?1, ?2, ?3)
                 ON CONFLICT(entity_type, entity_id) DO UPDATE SET deleted_at = excluded.deleted_at",
                params![rec.entity_type, rec.entity_id, deleted_at],
            )?;
            applied_deletes += 1;
            continue;
        }

        // Live upsert: clear any older tombstone
        tx.execute(
            "DELETE FROM sync_tombstones WHERE entity_type = ?1 AND entity_id = ?2",
            params![rec.entity_type, rec.entity_id],
        )?;

        match rec.entity_type.as_str() {
            "exercise" => {
                let p: ExercisePayload = serde_json::from_value(rec.payload)?;
                tx.execute(
                    "INSERT INTO exercises
                     (id, name, equipment, exercise_type, instructions, default_rest_sec,
                      weight_unit_override, is_custom, is_archived, created_at, updated_at)
                     VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, 1, ?8, ?9, ?10)
                     ON CONFLICT(id) DO UPDATE SET
                       name = excluded.name,
                       equipment = excluded.equipment,
                       exercise_type = excluded.exercise_type,
                       instructions = excluded.instructions,
                       default_rest_sec = excluded.default_rest_sec,
                       weight_unit_override = excluded.weight_unit_override,
                       is_archived = excluded.is_archived,
                       updated_at = excluded.updated_at",
                    params![
                        p.id,
                        p.name,
                        p.equipment,
                        p.exercise_type,
                        p.instructions,
                        p.default_rest_sec,
                        p.weight_unit_override,
                        if p.is_archived { 1 } else { 0 },
                        p.created_at,
                        rec.updated_at,
                    ],
                )?;
                tx.execute(
                    "DELETE FROM exercise_muscles WHERE exercise_id = ?1",
                    params![p.id],
                )?;
                for mg in &p.primary_muscles {
                    tx.execute(
                        "INSERT OR IGNORE INTO exercise_muscles (exercise_id, muscle_group_id, role)
                         VALUES (?1, ?2, 'primary')",
                        params![p.id, mg],
                    )?;
                }
                for mg in &p.secondary_muscles {
                    if !p.primary_muscles.contains(mg) {
                        tx.execute(
                            "INSERT OR IGNORE INTO exercise_muscles (exercise_id, muscle_group_id, role)
                             VALUES (?1, ?2, 'secondary')",
                            params![p.id, mg],
                        )?;
                    }
                }
                applied_upserts += 1;
            }
            "exercise_override" => {
                let p: ExerciseOverridePayload = serde_json::from_value(rec.payload)?;
                tx.execute(
                    "UPDATE exercises
                     SET instructions = ?1, default_rest_sec = ?2, weight_unit_override = ?3, updated_at = ?4
                     WHERE id = ?5 AND is_custom = 0",
                    params![
                        p.instructions,
                        p.default_rest_sec,
                        p.weight_unit_override,
                        rec.updated_at,
                        p.id
                    ],
                )?;
                applied_upserts += 1;
            }
            "routine_folder" => {
                let p: RoutineFolderPayload = serde_json::from_value(rec.payload)?;
                tx.execute(
                    "INSERT INTO routine_folders (id, name, sort_order, created_at, updated_at)
                     VALUES (?1, ?2, ?3, ?4, ?5)
                     ON CONFLICT(id) DO UPDATE SET
                       name = excluded.name,
                       sort_order = excluded.sort_order,
                       updated_at = excluded.updated_at",
                    params![p.id, p.name, p.sort_order, p.created_at, rec.updated_at],
                )?;
                applied_upserts += 1;
            }
            "routine" => {
                let p: RoutinePayload = serde_json::from_value(rec.payload)?;
                let valid_folder_id: Option<String> = match p.folder_id {
                    Some(ref fid) => {
                        let ok: bool = tx.query_row(
                            "SELECT COUNT(1) FROM routine_folders WHERE id = ?1",
                            params![fid],
                            |r| Ok(r.get::<_, i64>(0)? > 0),
                        )?;
                        if ok { Some(fid.clone()) } else { None }
                    }
                    None => None,
                };
                tx.execute(
                    "INSERT INTO routines (id, folder_id, name, notes, sort_order, is_archived, created_at, updated_at)
                     VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)
                     ON CONFLICT(id) DO UPDATE SET
                       folder_id = excluded.folder_id,
                       name = excluded.name,
                       notes = excluded.notes,
                       sort_order = excluded.sort_order,
                       is_archived = excluded.is_archived,
                       updated_at = excluded.updated_at",
                    params![
                        p.id,
                        valid_folder_id,
                        p.name,
                        p.notes,
                        p.sort_order,
                        if p.is_archived { 1 } else { 0 },
                        p.created_at,
                        rec.updated_at
                    ],
                )?;
                tx.execute(
                    "DELETE FROM routine_exercises WHERE routine_id = ?1",
                    params![p.id],
                )?;
                for ex in &p.exercises {
                    let ex_exists: bool = tx.query_row(
                        "SELECT COUNT(1) FROM exercises WHERE id = ?1",
                        params![ex.exercise_id],
                        |r| Ok(r.get::<_, i64>(0)? > 0),
                    )?;
                    if !ex_exists {
                        continue;
                    }
                    tx.execute(
                        "INSERT INTO routine_exercises (id, routine_id, exercise_id, sort_order, superset_id, rest_seconds, notes)
                         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
                        params![
                            ex.id,
                            p.id,
                            ex.exercise_id,
                            ex.sort_order,
                            ex.superset_id,
                            ex.rest_seconds,
                            ex.notes
                        ],
                    )?;
                    for s in &ex.sets {
                        tx.execute(
                            "INSERT INTO routine_sets
                             (id, routine_exercise_id, set_index, set_type, target_weight_kg,
                              target_reps_min, target_reps_max, target_duration_s, target_distance_m, target_rpe)
                             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)",
                            params![
                                s.id,
                                ex.id,
                                s.set_index,
                                s.set_type,
                                s.target_weight_kg,
                                s.target_reps_min,
                                s.target_reps_max,
                                s.target_duration_s,
                                s.target_distance_m,
                                s.target_rpe
                            ],
                        )?;
                    }
                }
                applied_upserts += 1;
            }
            "workout" => {
                let p: WorkoutPayload = serde_json::from_value(rec.payload)?;
                // Collect existing exercises before replacement so PRs recalculate accurately
                {
                    let mut stmt = tx.prepare(
                        "SELECT DISTINCT exercise_id FROM workout_exercises WHERE workout_id = ?1",
                    )?;
                    let rows = stmt.query_map(params![p.id], |r| r.get::<_, String>(0))?;
                    for ex_id in rows {
                        affected_pr_exercises.insert(ex_id?);
                    }
                }
                let valid_routine_id: Option<String> = match p.routine_id {
                    Some(ref rid) => {
                        let ok: bool = tx.query_row(
                            "SELECT COUNT(1) FROM routines WHERE id = ?1",
                            params![rid],
                            |r| Ok(r.get::<_, i64>(0)? > 0),
                        )?;
                        if ok { Some(rid.clone()) } else { None }
                    }
                    None => None,
                };
                tx.execute(
                    "INSERT INTO workouts
                     (id, routine_id, title, notes, status, started_at, ended_at, duration_seconds,
                      total_volume_kg, total_working_sets, total_reps, created_at, updated_at)
                     VALUES (?1, ?2, ?3, ?4, 'completed', ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12)
                     ON CONFLICT(id) DO UPDATE SET
                       routine_id = excluded.routine_id,
                       title = excluded.title,
                       notes = excluded.notes,
                       status = 'completed',
                       started_at = excluded.started_at,
                       ended_at = excluded.ended_at,
                       duration_seconds = excluded.duration_seconds,
                       total_volume_kg = excluded.total_volume_kg,
                       total_working_sets = excluded.total_working_sets,
                       total_reps = excluded.total_reps,
                       updated_at = excluded.updated_at",
                    params![
                        p.id,
                        valid_routine_id,
                        p.title,
                        p.notes,
                        p.started_at,
                        p.ended_at,
                        p.duration_seconds,
                        p.total_volume_kg,
                        p.total_working_sets,
                        p.total_reps,
                        p.created_at,
                        rec.updated_at
                    ],
                )?;
                tx.execute(
                    "DELETE FROM workout_exercises WHERE workout_id = ?1",
                    params![p.id],
                )?;
                for ex in &p.exercises {
                    let ex_exists: bool = tx.query_row(
                        "SELECT COUNT(1) FROM exercises WHERE id = ?1",
                        params![ex.exercise_id],
                        |r| Ok(r.get::<_, i64>(0)? > 0),
                    )?;
                    if !ex_exists {
                        continue;
                    }
                    affected_pr_exercises.insert(ex.exercise_id.clone());
                    tx.execute(
                        "INSERT INTO workout_exercises (id, workout_id, exercise_id, sort_order, superset_id, rest_seconds, notes)
                         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
                        params![
                            ex.id,
                            p.id,
                            ex.exercise_id,
                            ex.sort_order,
                            ex.superset_id,
                            ex.rest_seconds,
                            ex.notes
                        ],
                    )?;
                    for s in &ex.sets {
                        tx.execute(
                            "INSERT INTO workout_sets
                             (id, workout_exercise_id, set_index, set_type, weight_kg, reps,
                              duration_seconds, distance_meters, rpe, rir, effective_weight_kg,
                              e1rm_kg, set_volume_kg, is_completed, completed_at)
                             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15)",
                            params![
                                s.id,
                                ex.id,
                                s.set_index,
                                s.set_type,
                                s.weight_kg,
                                s.reps,
                                s.duration_seconds,
                                s.distance_meters,
                                s.rpe,
                                s.rir,
                                s.effective_weight_kg,
                                s.e1rm_kg,
                                s.set_volume_kg,
                                if s.is_completed { 1 } else { 0 },
                                s.completed_at
                            ],
                        )?;
                    }
                }
                applied_upserts += 1;
            }
            "measurement_metric" => {
                let p: MeasurementMetricPayload = serde_json::from_value(rec.payload)?;
                tx.execute(
                    "INSERT INTO measurement_metrics (id, name, unit_category, custom_unit, is_builtin, sort_order)
                     VALUES (?1, ?2, ?3, ?4, 0, ?5)
                     ON CONFLICT(id) DO UPDATE SET
                       name = excluded.name,
                       unit_category = excluded.unit_category,
                       custom_unit = excluded.custom_unit,
                       sort_order = excluded.sort_order",
                    params![p.id, p.name, p.unit_category, p.custom_unit, p.sort_order],
                )?;
                set_sync_state(&tx, &format!("metric_ts:{}", p.id), &rec.updated_at)?;
                applied_upserts += 1;
            }
            "measurement" => {
                let p: MeasurementPayload = serde_json::from_value(rec.payload)?;
                let metric_exists: bool = tx.query_row(
                    "SELECT COUNT(1) FROM measurement_metrics WHERE id = ?1",
                    params![p.metric_id],
                    |r| Ok(r.get::<_, i64>(0)? > 0),
                )?;
                if !metric_exists {
                    continue;
                }
                tx.execute(
                    "INSERT INTO body_measurements (id, metric_id, value_canonical, recorded_at, notes, created_at)
                     VALUES (?1, ?2, ?3, ?4, ?5, ?6)
                     ON CONFLICT(id) DO UPDATE SET
                       value_canonical = excluded.value_canonical,
                       recorded_at = excluded.recorded_at,
                       notes = excluded.notes",
                    params![
                        p.id,
                        p.metric_id,
                        p.value_canonical,
                        p.recorded_at,
                        p.notes,
                        p.created_at
                    ],
                )?;
                applied_upserts += 1;
            }
            "photo" => {
                let p: PhotoPayload = serde_json::from_value(rec.payload)?;
                validate_photo_rel_path(&p.rel_path)?;
                validate_photo_rel_path(&p.thumb_rel_path)?;
                tx.execute(
                    "INSERT INTO progress_photos
                     (id, recorded_at, pose, rel_path, thumb_rel_path, sha256, notes, created_at)
                     VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)
                     ON CONFLICT(id) DO UPDATE SET
                       recorded_at = excluded.recorded_at,
                       pose = excluded.pose,
                       notes = excluded.notes",
                    params![
                        p.id,
                        p.recorded_at,
                        p.pose,
                        p.rel_path,
                        p.thumb_rel_path,
                        p.sha256,
                        p.notes,
                        p.created_at
                    ],
                )?;
                candidate_photo_ids.push(p.id);
                applied_upserts += 1;
            }
            _ => {}
        }
    }

    if !affected_pr_exercises.is_empty() {
        recalculate_prs_for_exercises(&tx, &affected_pr_exercises)?;
    }

    if let Some(cursor) = new_server_cursor {
        if !cursor.trim().is_empty() {
            set_sync_state(&tx, "last_server_cursor", cursor)?;
        }
    }

    // Identify any progress photos whose local disk files are missing (need download from Storage)
    let mut missing_photo_ids = Vec::new();
    {
        let mut stmt = tx.prepare("SELECT id, rel_path, thumb_rel_path FROM progress_photos")?;
        let rows = stmt.query_map([], |r| {
            Ok((
                r.get::<_, String>(0)?,
                r.get::<_, String>(1)?,
                r.get::<_, String>(2)?,
            ))
        })?;
        for r in rows {
            let (id, rel, thumb) = r?;
            if let Some(root) = photos_root {
                if !root.join(&rel).is_file() || !root.join(&thumb).is_file() {
                    missing_photo_ids.push(id);
                }
            } else if candidate_photo_ids.contains(&id) {
                missing_photo_ids.push(id);
            }
        }
    }

    tx.commit()?;
    Ok((
        applied_upserts,
        applied_deletes,
        skipped_older,
        missing_photo_ids,
        deleted_photo_paths,
    ))
}

#[tauri::command]
pub fn sync_get_snapshot(
    app: AppHandle,
    db: State<'_, Database>,
    profiles: State<'_, ProfilesStore>,
    settings_store: State<'_, SettingsStore>,
) -> AppResult<LocalSyncSnapshotDto> {
    let profile = profiles.active_profile()?;
    let settings = settings_store.get()?;
    let root = photos_dir(&app)?;
    db.with_conn(|conn| collect_local_snapshot_from_conn(conn, &profile, &settings, Some(&root)))
}

#[tauri::command]
pub fn sync_apply_remote(
    app: AppHandle,
    db: State<'_, Database>,
    profiles: State<'_, ProfilesStore>,
    settings_store: State<'_, SettingsStore>,
    payload: ApplyRemoteSyncPayload,
) -> AppResult<ApplyRemoteSyncResult> {
    if payload.remote_entities.len() > MAX_REMOTE_SYNC_ENTITIES {
        return Err(AppError::Validation(format!(
            "Remote sync batch exceeds maximum allowed entities ({MAX_REMOTE_SYNC_ENTITIES})"
        )));
    }
    let root = photos_dir(&app)?;
    let (applied_upserts, applied_deletes, skipped_older, missing_photo_ids, deleted_photo_paths) =
        db.with_conn(|conn| {
            apply_remote_entities_on_conn(
                conn,
                payload.remote_entities,
                payload.new_server_cursor.as_deref(),
                Some(&root),
            )
        })?;

    for (rel, thumb) in deleted_photo_paths {
        let _ = fs::remove_file(root.join(&rel));
        if thumb != rel {
            let _ = fs::remove_file(root.join(&thumb));
        }
    }

    let mut profile_updated = false;
    if !payload.all_remote_profiles.is_empty() {
        let converted: Vec<UserProfile> = payload
            .all_remote_profiles
            .into_iter()
            .map(|rp| UserProfile {
                id: rp.profile_id,
                name: rp.name,
                avatar_color: rp.avatar_color,
                bio: rp.bio,
                training_goal: rp.training_goal,
                experience_level: rp.experience_level,
                weekly_target_workouts: rp.weekly_target_workouts,
                created_at: rp.updated_at.clone(),
                updated_at: rp.updated_at,
            })
            .collect();
        if profiles.upsert_remote_profiles(converted)? > 0 {
            profile_updated = true;
        }
    }

    if let Some(remote_prof) = payload.remote_profile {
        let local_prof = profiles.active_profile()?;
        let settings_ts = db.with_conn(|conn| get_sync_state(conn, "settings_updated_at"))?;
        let local_ts = max_ts(
            if local_prof.updated_at.is_empty() {
                Some(local_prof.created_at.as_str())
            } else {
                Some(local_prof.updated_at.as_str())
            },
            settings_ts.as_deref(),
        )
        .unwrap_or(local_prof.created_at.as_str());

        if remote_prof.profile_id == local_prof.id && ts_gt(&remote_prof.updated_at, local_ts) {
            let updated_profile = UserProfile {
                id: local_prof.id.clone(),
                name: remote_prof.name,
                avatar_color: remote_prof.avatar_color,
                bio: remote_prof.bio,
                training_goal: remote_prof.training_goal,
                experience_level: remote_prof.experience_level,
                weekly_target_workouts: remote_prof.weekly_target_workouts,
                created_at: local_prof.created_at.clone(),
                updated_at: remote_prof.updated_at.clone(),
            };
            let _ = profiles.update_with_timestamp(updated_profile)?;

            // Preserve device-local export folder when syncing AppSettings
            let local_settings = settings_store.get()?;
            let mut merged_settings = remote_prof.settings;
            merged_settings.backup.custom_export_dir = local_settings.backup.custom_export_dir;
            let formula_changed =
                local_settings.analytics.e1rm_formula != merged_settings.analytics.e1rm_formula;
            let saved_settings = settings_store.save(merged_settings)?;
            db.with_conn(|conn| {
                set_sync_state(conn, "settings_updated_at", &remote_prof.updated_at)?;
                if formula_changed {
                    recalculate_all_e1rms_and_prs(conn, &saved_settings.analytics.e1rm_formula)?;
                }
                Ok(())
            })?;
            profile_updated = true;
        }
    }

    Ok(ApplyRemoteSyncResult {
        applied_upserts,
        applied_deletes,
        skipped_older,
        profile_updated,
        missing_photo_ids,
    })
}

#[tauri::command]
pub fn sync_mark_completed(
    db: State<'_, Database>,
    new_server_cursor: Option<String>,
) -> AppResult<String> {
    let now = Utc::now().to_rfc3339();
    db.with_conn(|conn| {
        if let Some(ref cursor) = new_server_cursor {
            if !cursor.trim().is_empty() {
                set_sync_state(conn, "last_server_cursor", cursor)?;
            }
        }
        set_sync_state(conn, "last_synced_at", &now)?;
        Ok(())
    })?;
    Ok(now)
}

#[tauri::command]
pub fn sync_reset_cursor(db: State<'_, Database>) -> AppResult<()> {
    db.with_conn(|conn| {
        conn.execute(
            "DELETE FROM sync_state WHERE key IN ('last_server_cursor', 'last_synced_at')",
            [],
        )?;
        Ok(())
    })
}

#[tauri::command]
pub fn sync_read_photo_bytes(
    app: AppHandle,
    db: State<'_, Database>,
    photo_id: String,
) -> AppResult<SyncPhotoBytesDto> {
    let root = photos_dir(&app)?;
    let (rel_path, thumb_rel_path, sha256): (String, String, String) = db.with_conn(|conn| {
        conn.query_row(
            "SELECT rel_path, thumb_rel_path, sha256 FROM progress_photos WHERE id = ?1",
            params![photo_id],
            |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
        )
        .map_err(|_| AppError::NotFound(format!("Photo {photo_id} not found")))
    })?;

    let full_path = resolve_safe_photo_path(&root, &rel_path)?;
    let thumb_path = resolve_safe_photo_path(&root, &thumb_rel_path)?;

    let full_base64 = fs::read(&full_path).ok().map(|b| encode_base64(&b));
    let thumb_base64 = fs::read(&thumb_path)
        .ok()
        .map(|b| encode_base64(&b));
    let mime_type = mime_for_rel_path(&rel_path, &sha256).to_string();

    Ok(SyncPhotoBytesDto {
        id: photo_id,
        rel_path,
        thumb_rel_path,
        mime_type,
        full_base64,
        thumb_base64,
    })
}

#[tauri::command]
pub fn sync_write_photo_bytes(
    app: AppHandle,
    db: State<'_, Database>,
    payload: WritePhotoBytesPayload,
) -> AppResult<()> {
    let root = photos_dir(&app)?;
    let full_dest = resolve_safe_photo_path(&root, &payload.rel_path)?;
    let thumb_dest = resolve_safe_photo_path(&root, &payload.thumb_rel_path)?;

    let expected_sha256: Option<String> = db.with_conn(|conn| {
        conn.query_row(
            "SELECT sha256 FROM progress_photos WHERE rel_path = ?1 LIMIT 1",
            params![payload.rel_path],
            |r| r.get::<_, String>(0),
        )
        .optional()
        .map_err(Into::into)
    })?;

    if let Some(full_b64) = payload.full_base64 {
        let bytes = decode_base64(&full_b64)
            .ok_or_else(|| AppError::Validation("Invalid full photo base64".to_string()))?;
        detect_and_validate_image_bytes(&bytes, MAX_PHOTO_BYTES)?;
        if let Some(ref expected) = expected_sha256 {
            let trimmed = expected.trim();
            // Verify SHA-256 digest when the DB stores a 64-char hex checksum
            if trimmed.len() == 64 && trimmed.bytes().all(|b| b.is_ascii_hexdigit()) {
                let actual = sha256_hex(&bytes);
                if !constant_time_eq(trimmed.to_ascii_lowercase().as_bytes(), actual.as_bytes()) {
                    return Err(AppError::Validation(
                        "Downloaded progress photo failed SHA-256 integrity verification"
                            .to_string(),
                    ));
                }
            }
        }
        fs::write(&full_dest, &bytes)?;
        crate::io::restrict_file_permissions(&full_dest);
    }
    if let Some(thumb_b64) = payload.thumb_base64 {
        let bytes = decode_base64(&thumb_b64)
            .ok_or_else(|| AppError::Validation("Invalid thumbnail photo base64".to_string()))?;
        detect_and_validate_image_bytes(&bytes, MAX_THUMB_BYTES)?;
        fs::write(&thumb_dest, &bytes)?;
        crate::io::restrict_file_permissions(&thumb_dest);
    }
    Ok(())
}

/// Helper to keep HashMap import clean if needed later
#[allow(dead_code)]
fn _unused_map() -> HashMap<String, String> {
    HashMap::new()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn photo_rel_path_allowlist_and_symlink_guard() {
        assert!(validate_photo_rel_path("photo-123_abc.jpg").is_ok());
        assert!(validate_photo_rel_path("thumbs/photo-123_abc.webp").is_ok());
        assert!(validate_photo_rel_path("../escape.jpg").is_err());
        assert!(validate_photo_rel_path("nested/dir/photo.jpg").is_err());
        assert!(validate_photo_rel_path(".hidden.jpg").is_err());
        assert!(validate_photo_rel_path("photo.exe").is_err());
        assert!(validate_photo_rel_path("photo.jpg.sh").is_err());
        assert!(validate_photo_rel_path(" photo.jpg").is_err());

        let temp_dir =
            std::env::temp_dir().join(format!("ironlog-photo-sec-{}", uuid::Uuid::now_v7()));
        fs::create_dir_all(&temp_dir).unwrap();
        assert!(resolve_safe_photo_path(&temp_dir, "valid_1.jpg").is_ok());
        assert!(resolve_safe_photo_path(&temp_dir, "thumbs/valid_1.png").is_ok());

        #[cfg(unix)]
        {
            let target = temp_dir.join("real.jpg");
            fs::write(&target, b"real").unwrap();
            let link = temp_dir.join("linked.jpg");
            std::os::unix::fs::symlink(&target, &link).unwrap();
            assert!(resolve_safe_photo_path(&temp_dir, "linked.jpg").is_err());
        }

        let _ = fs::remove_dir_all(&temp_dir);
    }

    fn sample_profile() -> UserProfile {
        UserProfile {
            id: "default".to_string(),
            name: "Athlete".to_string(),
            avatar_color: "#2563EB".to_string(),
            bio: String::new(),
            training_goal: "hypertrophy".to_string(),
            experience_level: "intermediate".to_string(),
            weekly_target_workouts: 4,
            created_at: "2026-01-01T00:00:00Z".to_string(),
            updated_at: "2026-01-01T00:00:00Z".to_string(),
        }
    }

    #[test]
    fn merges_remote_workout_respects_lww_and_applies_tombstone() {
        let db = Database::open_in_memory().expect("in-memory db");
        let workout_id = "wk-sync-001".to_string();

        let remote_workout = SyncEntityRecord {
            entity_type: "workout".to_string(),
            entity_id: workout_id.clone(),
            updated_at: "2026-06-01T10:00:00Z".to_string(),
            deleted_at: None,
            payload: serde_json::json!({
                "id": workout_id,
                "routineId": null,
                "title": "iPhone Push Day",
                "notes": "Felt strong",
                "startedAt": "2026-06-01T09:00:00Z",
                "endedAt": "2026-06-01T10:00:00Z",
                "durationSeconds": 3600,
                "totalVolumeKg": 1000.0,
                "totalWorkingSets": 1,
                "totalReps": 10,
                "createdAt": "2026-06-01T09:00:00Z",
                "exercises": [{
                    "id": "we-1",
                    "exerciseId": "ex-barbell-bench-press",
                    "sortOrder": 0,
                    "supersetId": null,
                    "restSeconds": 90,
                    "notes": null,
                    "sets": [{
                        "id": "ws-1",
                        "setIndex": 0,
                        "setType": "normal",
                        "weightKg": 100.0,
                        "reps": 10,
                        "durationSeconds": null,
                        "distanceMeters": null,
                        "rpe": 8.5,
                        "rir": null,
                        "effectiveWeightKg": 100.0,
                        "e1rmKg": 133.33,
                        "setVolumeKg": 1000.0,
                        "isCompleted": true,
                        "completedAt": "2026-06-01T09:30:00Z"
                    }]
                }]
            }),
        };

        // 1. Apply remote workout
        let (upserts, deletes, skipped, _, _) = db
            .with_conn(|conn| {
                apply_remote_entities_on_conn(
                    conn,
                    vec![remote_workout.clone()],
                    Some("2026-06-01T10:00:05Z"),
                    None,
                )
            })
            .expect("apply remote workout");
        assert_eq!(upserts, 1);
        assert_eq!(deletes, 0);
        assert_eq!(skipped, 0);

        // Verify PRs were recalculated
        let pr_count: i64 = db
            .with_conn(|conn| {
                Ok(conn.query_row(
                    "SELECT COUNT(*) FROM personal_records WHERE workout_id = ?1",
                    params![workout_id],
                    |r| r.get(0),
                )?)
            })
            .unwrap();
        assert!(pr_count > 0);

        // 2. Older remote edit must NOT overwrite newer local state
        let mut stale = remote_workout.clone();
        stale.updated_at = "2026-05-01T10:00:00Z".to_string();
        let (upserts2, _, skipped2, _, _) = db
            .with_conn(|conn| apply_remote_entities_on_conn(conn, vec![stale], None, None))
            .expect("stale remote should be skipped");
        assert_eq!(upserts2, 0);
        assert_eq!(skipped2, 1);

        // 3. Snapshot includes the workout and cursor
        let snap = db
            .with_conn(|conn| {
                collect_local_snapshot_from_conn(
                    conn,
                    &sample_profile(),
                    &AppSettings::default(),
                    None,
                )
            })
            .expect("snapshot");
        assert_eq!(snap.last_server_cursor.as_deref(), Some("2026-06-01T10:00:05Z"));
        assert!(snap
            .entities
            .iter()
            .any(|e| e.entity_type == "workout" && e.entity_id == workout_id));

        // 4. Remote delete tombstone deletes workout & clears PRs
        let tombstone = SyncEntityRecord {
            entity_type: "workout".to_string(),
            entity_id: workout_id.clone(),
            payload: serde_json::json!({}),
            updated_at: "2026-06-02T10:00:00Z".to_string(),
            deleted_at: Some("2026-06-02T10:00:00Z".to_string()),
        };
        let (_, deletes3, _, _, _) = db
            .with_conn(|conn| apply_remote_entities_on_conn(conn, vec![tombstone], None, None))
            .expect("apply tombstone");
        assert_eq!(deletes3, 1);

        let remaining: i64 = db
            .with_conn(|conn| {
                Ok(conn.query_row(
                    "SELECT COUNT(*) FROM workouts WHERE id = ?1",
                    params![workout_id],
                    |r| r.get(0),
                )?)
            })
            .unwrap();
        assert_eq!(remaining, 0);
    }
}
