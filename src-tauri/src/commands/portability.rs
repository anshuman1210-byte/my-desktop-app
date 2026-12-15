use std::collections::{BTreeMap, HashMap, HashSet};
use std::fs;
use std::path::PathBuf;

use chrono::{DateTime, NaiveDateTime, Utc};
use rusqlite::{Connection, OptionalExtension, params};
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Manager, State};
use uuid::Uuid;

use crate::commands::measurements::photos_dir;
use crate::db::Database;
use crate::domain::pr_engine::{
    calculate_e1rm, recalculate_prs_for_exercises, resolve_bodyweight_kg,
    resolve_effective_weight_kg, round2,
};
use crate::error::{AppError, AppResult};
use crate::io::crypto::{
    constant_time_eq, decrypt_backup_json, encrypt_backup_json, is_encrypted_backup_json,
    sha256_hex,
};
use crate::io::settings::{AppSettings, SettingsStore};

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BackupFileInfo {
    pub name: String,
    pub path: String,
    pub size_bytes: u64,
    pub kind: String, // "sqlite" | "json"
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ExportJsonResult {
    pub saved_path: String,
    pub json_content: String,
    pub workout_count: usize,
    pub routine_count: usize,
    pub measurement_count: usize,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ExportCsvResult {
    pub saved_path: String,
    pub csv_content: String,
    pub workout_count: usize,
    pub row_count: usize,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ImportSummaryDto {
    pub workouts_imported: usize,
    pub workouts_skipped: usize,
    pub sets_imported: usize,
    pub routines_imported: usize,
    pub measurements_imported: usize,
    pub custom_exercises_created: usize,
}

// ============================================================
// FULL JSON ARCHIVE STRUCTURES
// ============================================================
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct FullJsonArchive {
    schema_version: u32,
    exported_at: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    checksum_sha256: Option<String>,
    settings: AppSettings,
    custom_exercises: Vec<ArchiveExercise>,
    #[serde(default)]
    custom_measurement_metrics: Vec<ArchiveMeasurementMetric>,
    routine_folders: Vec<ArchiveRoutineFolder>,
    routines: Vec<ArchiveRoutine>,
    workouts: Vec<ArchiveWorkout>,
    measurements: Vec<ArchiveMeasurement>,
}

fn compute_archive_checksum(archive: &FullJsonArchive) -> AppResult<String> {
    let mut unsigned = archive.clone();
    unsigned.checksum_sha256 = None;
    let canonical = serde_json::to_vec(&unsigned)?;
    Ok(sha256_hex(&canonical))
}

fn create_safety_snapshot(app: &AppHandle, db: &Database, prefix: &str) -> AppResult<String> {
    let dir = backups_dir(app)?;
    let stamp = Utc::now().format("%Y-%m-%d-%H%M%S").to_string();
    let safety_name = format!("{prefix}-{stamp}.db");
    let safety_dest = dir.join(&safety_name);
    let safety_str = safety_dest.to_string_lossy().to_string();
    db.with_conn(|conn| {
        conn.execute("VACUUM INTO ?1", params![safety_str])?;
        Ok(())
    })?;
    crate::io::restrict_file_permissions(&safety_dest);
    Ok(safety_name)
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct ArchiveMeasurementMetric {
    id: String,
    name: String,
    unit_category: String,
    custom_unit: Option<String>,
    sort_order: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct ArchiveExercise {
    id: String,
    name: String,
    equipment: String,
    exercise_type: String,
    instructions: Option<String>,
    default_rest_sec: Option<i64>,
    primary_muscles: Vec<String>,
    secondary_muscles: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct ArchiveRoutineFolder {
    id: String,
    name: String,
    sort_order: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct ArchiveRoutine {
    id: String,
    folder_id: Option<String>,
    name: String,
    notes: Option<String>,
    sort_order: i64,
    exercises: Vec<ArchiveRoutineExercise>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct ArchiveRoutineExercise {
    id: String,
    exercise_id: String,
    sort_order: i64,
    superset_id: Option<String>,
    rest_seconds: Option<i64>,
    notes: Option<String>,
    sets: Vec<ArchiveRoutineSet>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct ArchiveRoutineSet {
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

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct ArchiveWorkout {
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
    exercises: Vec<ArchiveWorkoutExercise>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct ArchiveWorkoutExercise {
    id: String,
    exercise_id: String,
    sort_order: i64,
    superset_id: Option<String>,
    rest_seconds: Option<i64>,
    notes: Option<String>,
    sets: Vec<ArchiveWorkoutSet>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct ArchiveWorkoutSet {
    id: String,
    set_index: i64,
    set_type: String,
    weight_kg: Option<f64>,
    reps: Option<i64>,
    duration_seconds: Option<i64>,
    distance_meters: Option<f64>,
    rpe: Option<f64>,
    effective_weight_kg: Option<f64>,
    e1rm_kg: Option<f64>,
    set_volume_kg: Option<f64>,
    is_completed: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct ArchiveMeasurement {
    id: String,
    metric_id: String,
    value_canonical: f64,
    recorded_at: String,
    notes: Option<String>,
}

fn backups_dir(app: &AppHandle) -> AppResult<PathBuf> {
    let dir = app
        .state::<crate::io::profiles::ProfilesStore>()
        .active_profile_dir()?
        .join("backups");
    fs::create_dir_all(&dir)?;
    Ok(dir)
}

pub fn run_sqlite_backup(
    app: &AppHandle,
    db: &Database,
    settings: &AppSettings,
) -> AppResult<BackupFileInfo> {
    let dir = backups_dir(app)?;
    let stamp = Utc::now().format("%Y-%m-%d-%H%M%S").to_string();
    let filename = format!("ironlog-{stamp}.db");
    let dest = dir.join(&filename);
    let dest_str = dest.to_string_lossy().to_string();

    db.with_conn(|conn| {
        conn.execute("VACUUM INTO ?1", params![dest_str])?;
        Ok(())
    })?;
    crate::io::restrict_file_permissions(&dest);

    // Prune older .db backups beyond retention_count
    let retention = settings.backup.retention_count.max(1) as usize;
    let mut db_files: Vec<PathBuf> = fs::read_dir(&dir)?
        .filter_map(|e| e.ok().map(|x| x.path()))
        .filter(|p| p.extension().and_then(|s| s.to_str()) == Some("db"))
        .collect();
    db_files.sort();
    if db_files.len() > retention {
        for old in &db_files[..db_files.len() - retention] {
            let _ = fs::remove_file(old);
        }
    }

    let size_bytes = fs::metadata(&dest).map(|m| m.len()).unwrap_or(0);
    Ok(BackupFileInfo {
        name: filename,
        path: dest_str,
        size_bytes,
        kind: "sqlite".to_string(),
    })
}

#[tauri::command]
pub fn backup_create_sqlite(
    app: AppHandle,
    db: State<'_, Database>,
    settings_store: State<'_, SettingsStore>,
) -> AppResult<BackupFileInfo> {
    let settings = settings_store.get()?;
    run_sqlite_backup(&app, &db, &settings)
}

#[tauri::command]
pub fn backup_restore_sqlite(
    app: AppHandle,
    db: State<'_, Database>,
    backup_name: String,
) -> AppResult<String> {
    let trimmed = backup_name.trim();
    if trimmed.is_empty()
        || trimmed.contains('/')
        || trimmed.contains('\\')
        || trimmed.contains("..")
        || !trimmed.ends_with(".db")
    {
        return Err(AppError::Validation(
            "Invalid SQLite backup filename".to_string(),
        ));
    }

    let dir = backups_dir(&app)?;
    let source = dir.join(trimmed);
    let meta = fs::symlink_metadata(&source)
        .map_err(|_| AppError::NotFound(format!("Backup file {trimmed} not found")))?;
    if meta.file_type().is_symlink() || !meta.file_type().is_file() {
        return Err(AppError::Validation(
            "Backup must be a regular file inside the backups directory".to_string(),
        ));
    }
    let canonical_dir = fs::canonicalize(&dir)?;
    let canonical_source = fs::canonicalize(&source)?;
    if !canonical_source.starts_with(&canonical_dir) {
        return Err(AppError::Validation(
            "Backup file escapes the backups directory".to_string(),
        ));
    }

    // Create a safety snapshot before replacing the active database
    let safety_name = create_safety_snapshot(&app, &db, "pre-restore")?;

    db.restore_from(&canonical_source)?;
    Ok(safety_name)
}

#[tauri::command]
pub fn backup_list(app: AppHandle) -> AppResult<Vec<BackupFileInfo>> {
    let dir = backups_dir(&app)?;
    let mut items = Vec::new();
    for entry in fs::read_dir(&dir)? {
        let entry = entry?;
        let path = entry.path();
        let ext = path.extension().and_then(|s| s.to_str()).unwrap_or("");
        if ext != "db" && ext != "json" {
            continue;
        }
        let meta = entry.metadata()?;
        items.push(BackupFileInfo {
            name: entry.file_name().to_string_lossy().to_string(),
            path: path.to_string_lossy().to_string(),
            size_bytes: meta.len(),
            kind: if ext == "db" {
                "sqlite".to_string()
            } else {
                "json".to_string()
            },
        });
    }
    items.sort_by(|a, b| b.name.cmp(&a.name));
    Ok(items)
}

#[tauri::command]
pub fn export_full_json(
    app: AppHandle,
    db: State<'_, Database>,
    settings_store: State<'_, SettingsStore>,
    passphrase: Option<String>,
) -> AppResult<ExportJsonResult> {
    let settings = settings_store.get()?;
    let now_iso = Utc::now().to_rfc3339();

    let archive = db.with_conn(|conn| {
        // Custom exercises
        let mut custom_exercises = Vec::new();
        {
            let mut stmt = conn.prepare(
                "SELECT id, name, equipment, exercise_type, instructions, default_rest_sec
                 FROM exercises WHERE is_custom = 1",
            )?;
            let rows = stmt.query_map([], |r| {
                Ok(ArchiveExercise {
                    id: r.get(0)?,
                    name: r.get(1)?,
                    equipment: r.get(2)?,
                    exercise_type: r.get(3)?,
                    instructions: r.get(4)?,
                    default_rest_sec: r.get(5)?,
                    primary_muscles: Vec::new(),
                    secondary_muscles: Vec::new(),
                })
            })?;
            for r in rows {
                custom_exercises.push(r?);
            }
            for ex in &mut custom_exercises {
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
            }
        }

        // Routine folders
        let mut routine_folders = Vec::new();
        {
            let mut stmt = conn.prepare(
                "SELECT id, name, sort_order FROM routine_folders ORDER BY sort_order ASC",
            )?;
            let rows = stmt.query_map([], |r| {
                Ok(ArchiveRoutineFolder {
                    id: r.get(0)?,
                    name: r.get(1)?,
                    sort_order: r.get(2)?,
                })
            })?;
            for r in rows {
                routine_folders.push(r?);
            }
        }

        // Routines
        let mut routines = Vec::new();
        {
            let mut stmt = conn.prepare(
                "SELECT id, folder_id, name, notes, sort_order FROM routines WHERE is_archived = 0",
            )?;
            let rows = stmt.query_map([], |r| {
                Ok(ArchiveRoutine {
                    id: r.get(0)?,
                    folder_id: r.get(1)?,
                    name: r.get(2)?,
                    notes: r.get(3)?,
                    sort_order: r.get(4)?,
                    exercises: Vec::new(),
                })
            })?;
            for r in rows {
                routines.push(r?);
            }
            for rt in &mut routines {
                let mut ex_stmt = conn.prepare(
                    "SELECT id, exercise_id, sort_order, superset_id, rest_seconds, notes
                     FROM routine_exercises WHERE routine_id = ?1 ORDER BY sort_order ASC",
                )?;
                let ex_rows = ex_stmt.query_map(params![rt.id], |r| {
                    Ok(ArchiveRoutineExercise {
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
                        "SELECT id, set_index, set_type, target_weight_kg, target_reps_min, target_reps_max, target_duration_s, target_distance_m, target_rpe
                         FROM routine_sets WHERE routine_exercise_id = ?1 ORDER BY set_index ASC",
                    )?;
                    let s_rows = s_stmt.query_map(params![ex.id], |r| {
                        Ok(ArchiveRoutineSet {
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
            }
        }

        // Completed workouts
        let mut workouts = Vec::new();
        {
            let mut stmt = conn.prepare(
                "SELECT id, routine_id, title, notes, started_at, ended_at, duration_seconds,
                        total_volume_kg, total_working_sets, total_reps
                 FROM workouts WHERE status = 'completed' ORDER BY started_at ASC",
            )?;
            let rows = stmt.query_map([], |r| {
                Ok(ArchiveWorkout {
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
                    exercises: Vec::new(),
                })
            })?;
            for r in rows {
                workouts.push(r?);
            }
            for wk in &mut workouts {
                let mut ex_stmt = conn.prepare(
                    "SELECT id, exercise_id, sort_order, superset_id, rest_seconds, notes
                     FROM workout_exercises WHERE workout_id = ?1 ORDER BY sort_order ASC",
                )?;
                let ex_rows = ex_stmt.query_map(params![wk.id], |r| {
                    Ok(ArchiveWorkoutExercise {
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
                                distance_meters, rpe, effective_weight_kg, e1rm_kg, set_volume_kg, is_completed
                         FROM workout_sets WHERE workout_exercise_id = ?1 ORDER BY set_index ASC",
                    )?;
                    let s_rows = s_stmt.query_map(params![ex.id], |r| {
                        Ok(ArchiveWorkoutSet {
                            id: r.get(0)?,
                            set_index: r.get(1)?,
                            set_type: r.get(2)?,
                            weight_kg: r.get(3)?,
                            reps: r.get(4)?,
                            duration_seconds: r.get(5)?,
                            distance_meters: r.get(6)?,
                            rpe: r.get(7)?,
                            effective_weight_kg: r.get(8)?,
                            e1rm_kg: r.get(9)?,
                            set_volume_kg: r.get(10)?,
                            is_completed: r.get::<_, i64>(11)? != 0,
                        })
                    })?;
                    for s in s_rows {
                        ex.sets.push(s?);
                    }
                }
            }
        }

        // Custom measurement metrics
        let mut custom_measurement_metrics = Vec::new();
        {
            let mut stmt = conn.prepare(
                "SELECT id, name, unit_category, custom_unit, sort_order
                 FROM measurement_metrics WHERE is_builtin = 0 ORDER BY sort_order ASC",
            )?;
            let rows = stmt.query_map([], |r| {
                Ok(ArchiveMeasurementMetric {
                    id: r.get(0)?,
                    name: r.get(1)?,
                    unit_category: r.get(2)?,
                    custom_unit: r.get(3)?,
                    sort_order: r.get(4)?,
                })
            })?;
            for r in rows {
                custom_measurement_metrics.push(r?);
            }
        }

        // Body measurements
        let mut measurements = Vec::new();
        {
            let mut stmt = conn.prepare(
                "SELECT id, metric_id, value_canonical, recorded_at, notes
                 FROM body_measurements ORDER BY recorded_at ASC",
            )?;
            let rows = stmt.query_map([], |r| {
                Ok(ArchiveMeasurement {
                    id: r.get(0)?,
                    metric_id: r.get(1)?,
                    value_canonical: r.get(2)?,
                    recorded_at: r.get(3)?,
                    notes: r.get(4)?,
                })
            })?;
            for r in rows {
                measurements.push(r?);
            }
        }

        let mut archive = FullJsonArchive {
            schema_version: 1,
            exported_at: now_iso,
            checksum_sha256: None,
            settings,
            custom_exercises,
            custom_measurement_metrics,
            routine_folders,
            routines,
            workouts,
            measurements,
        };
        archive.checksum_sha256 = Some(compute_archive_checksum(&archive)?);
        Ok(archive)
    })?;

    let plain_json = serde_json::to_string_pretty(&archive)?;
    let trimmed_pass = passphrase
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty());
    let (json_content, file_prefix) = if let Some(pass) = trimmed_pass {
        (encrypt_backup_json(&plain_json, pass)?, "export-encrypted")
    } else {
        (plain_json, "export")
    };

    let dir = backups_dir(&app)?;
    let stamp = Utc::now().format("%Y-%m-%d-%H%M%S").to_string();
    let dest = dir.join(format!("{file_prefix}-{stamp}.json"));
    fs::write(&dest, &json_content)?;
    crate::io::restrict_file_permissions(&dest);

    Ok(ExportJsonResult {
        saved_path: dest.to_string_lossy().to_string(),
        json_content,
        workout_count: archive.workouts.len(),
        routine_count: archive.routines.len(),
        measurement_count: archive.measurements.len(),
    })
}

const MAX_IMPORT_BYTES: usize = 25 * 1024 * 1024; // 25 MB

fn sanitize_weight_kg(val: Option<f64>) -> Option<f64> {
    val.filter(|w| w.is_finite() && *w >= 0.0 && *w <= 2000.0)
        .map(round2)
}

fn sanitize_reps(val: Option<i64>) -> Option<i64> {
    val.filter(|r| *r >= 0 && *r <= 5000)
}

fn sanitize_duration_s(val: Option<i64>) -> Option<i64> {
    val.filter(|d| *d >= 0 && *d <= 86_400)
}

fn sanitize_distance_m(val: Option<f64>) -> Option<f64> {
    val.filter(|d| d.is_finite() && *d >= 0.0 && *d <= 500_000.0)
        .map(round2)
}

fn sanitize_rpe(val: Option<f64>) -> Option<f64> {
    val.filter(|r| r.is_finite() && *r >= 5.0 && *r <= 10.0)
        .map(round2)
}

fn sanitize_text(val: &str, max_chars: usize) -> String {
    val.trim().chars().take(max_chars).collect()
}

/// Escapes CSV text fields per RFC 4180 and neutralizes spreadsheet formula injection
/// (values starting with `=`, `+`, `-`, `@`, `\t`, or `\r`).
fn csv_escape(value: &str) -> String {
    let trimmed_start = value.trim_start_matches(' ');
    let neutralized = match trimmed_start.chars().next() {
        Some('=' | '+' | '-' | '@' | '\t' | '\r') => format!("'{value}"),
        _ => value.to_string(),
    };
    if neutralized.contains(',')
        || neutralized.contains('"')
        || neutralized.contains('\n')
        || neutralized.contains('\r')
    {
        format!("\"{}\"", neutralized.replace('"', "\"\""))
    } else {
        neutralized
    }
}

fn build_workouts_csv(conn: &Connection) -> AppResult<(String, usize, usize)> {
    let mut stmt = conn.prepare(
        "SELECT w.id, w.started_at, w.title, COALESCE(w.duration_seconds, 0),
                e.name, e.equipment, ws.set_index, ws.set_type,
                ws.weight_kg, ws.reps, ws.duration_seconds, ws.distance_meters,
                ws.rpe, ws.e1rm_kg, ws.set_volume_kg, COALESCE(we.notes, '')
         FROM workout_sets ws
         JOIN workout_exercises we ON ws.workout_exercise_id = we.id
         JOIN workouts w ON we.workout_id = w.id
         JOIN exercises e ON we.exercise_id = e.id
         WHERE w.status = 'completed' AND ws.is_completed = 1
         ORDER BY w.started_at ASC, we.sort_order ASC, ws.set_index ASC",
    )?;

    let mut out = String::from(
        "date,workout_title,workout_duration_s,exercise_name,equipment,set_index,set_type,weight_kg,weight_lb,reps,set_duration_s,distance_m,rpe,e1rm_kg,set_volume_kg,exercise_notes\n",
    );
    let mut workout_ids: HashSet<String> = HashSet::new();
    let mut row_count = 0_usize;

    let rows = stmt.query_map([], |r| {
        Ok((
            r.get::<_, String>(0)?,
            r.get::<_, String>(1)?,
            r.get::<_, String>(2)?,
            r.get::<_, i64>(3)?,
            r.get::<_, String>(4)?,
            r.get::<_, String>(5)?,
            r.get::<_, i64>(6)?,
            r.get::<_, String>(7)?,
            r.get::<_, Option<f64>>(8)?,
            r.get::<_, Option<i64>>(9)?,
            r.get::<_, Option<i64>>(10)?,
            r.get::<_, Option<f64>>(11)?,
            r.get::<_, Option<f64>>(12)?,
            r.get::<_, Option<f64>>(13)?,
            r.get::<_, Option<f64>>(14)?,
            r.get::<_, String>(15)?,
        ))
    })?;

    for row in rows {
        let (
            w_id,
            started_at,
            title,
            w_dur,
            ex_name,
            equipment,
            set_idx,
            set_type,
            weight_kg,
            reps,
            set_dur,
            dist_m,
            rpe,
            e1rm_kg,
            set_vol_kg,
            ex_notes,
        ) = row?;
        workout_ids.insert(w_id);
        row_count += 1;

        let w_kg_str = weight_kg.map(|v| format!("{v}")).unwrap_or_default();
        let w_lb_str = weight_kg
            .map(|v| format!("{}", round2(v * 2.20462262185)))
            .unwrap_or_default();
        let reps_str = reps.map(|v| format!("{v}")).unwrap_or_default();
        let dur_str = set_dur.map(|v| format!("{v}")).unwrap_or_default();
        let dist_str = dist_m.map(|v| format!("{v}")).unwrap_or_default();
        let rpe_str = rpe.map(|v| format!("{v}")).unwrap_or_default();
        let e1rm_str = e1rm_kg.map(|v| format!("{v}")).unwrap_or_default();
        let vol_str = set_vol_kg.map(|v| format!("{v}")).unwrap_or_default();

        let line = [
            csv_escape(&started_at),
            csv_escape(&title),
            w_dur.to_string(),
            csv_escape(&ex_name),
            csv_escape(&equipment),
            (set_idx + 1).to_string(),
            csv_escape(&set_type),
            w_kg_str,
            w_lb_str,
            reps_str,
            dur_str,
            dist_str,
            rpe_str,
            e1rm_str,
            vol_str,
            csv_escape(&ex_notes),
        ]
        .join(",");
        out.push_str(&line);
        out.push('\n');
    }

    Ok((out, workout_ids.len(), row_count))
}

#[tauri::command]
pub fn export_workouts_csv(
    app: AppHandle,
    db: State<'_, Database>,
) -> AppResult<ExportCsvResult> {
    let (csv_content, workout_count, row_count) = db.with_conn(|conn| build_workouts_csv(conn))?;
    let dir = backups_dir(&app)?;
    let stamp = Utc::now().format("%Y-%m-%d-%H%M%S").to_string();
    let dest = dir.join(format!("workouts-{stamp}.csv"));
    fs::write(&dest, &csv_content)?;
    crate::io::restrict_file_permissions(&dest);

    Ok(ExportCsvResult {
        saved_path: dest.to_string_lossy().to_string(),
        csv_content,
        workout_count,
        row_count,
    })
}

#[tauri::command]
pub fn import_full_json(
    app: AppHandle,
    db: State<'_, Database>,
    json_content: String,
    passphrase: Option<String>,
) -> AppResult<ImportSummaryDto> {
    if json_content.len() > MAX_IMPORT_BYTES {
        return Err(AppError::Validation(
            "JSON backup exceeds maximum allowed size (25 MB)".to_string(),
        ));
    }
    let resolved_json = if is_encrypted_backup_json(&json_content) {
        let pass = passphrase.as_deref().map(str::trim).unwrap_or("");
        decrypt_backup_json(&json_content, pass)?
    } else {
        json_content
    };
    let _ = create_safety_snapshot(&app, &db, "pre-import-json");
    db.with_conn(|conn| import_full_json_into_conn(conn, &resolved_json))
}

fn import_full_json_into_conn(
    conn: &mut Connection,
    json_content: &str,
) -> AppResult<ImportSummaryDto> {
    if json_content.len() > MAX_IMPORT_BYTES {
        return Err(AppError::Validation(
            "JSON backup exceeds maximum allowed size (25 MB)".to_string(),
        ));
    }
    let archive: FullJsonArchive = serde_json::from_str(json_content)?;
    if let Some(ref declared) = archive.checksum_sha256 {
        let computed = compute_archive_checksum(&archive)?;
        if !constant_time_eq(declared.trim().to_ascii_lowercase().as_bytes(), computed.as_bytes()) {
            return Err(AppError::Validation(
                "JSON backup failed SHA-256 integrity verification (file may be corrupted or modified)."
                    .to_string(),
            ));
        }
    }
    let now = Utc::now().to_rfc3339();

    let tx = conn.transaction()?;
    let mut custom_exercises_created = 0_usize;
    let mut routines_imported = 0_usize;
    let mut workouts_imported = 0_usize;
    let mut workouts_skipped = 0_usize;
    let mut sets_imported = 0_usize;
    let mut measurements_imported = 0_usize;
    let mut affected_exercises: HashSet<String> = HashSet::new();

    for ex in &archive.custom_exercises {
        let changed = tx.execute(
            "INSERT OR IGNORE INTO exercises
             (id, name, equipment, exercise_type, instructions, default_rest_sec,
              weight_unit_override, is_custom, is_archived, created_at, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, NULL, 1, 0, ?7, ?7)",
            params![
                ex.id,
                ex.name,
                ex.equipment,
                ex.exercise_type,
                ex.instructions,
                ex.default_rest_sec,
                now
            ],
        )?;
        if changed > 0 {
            custom_exercises_created += 1;
        }
        for mg in &ex.primary_muscles {
            let _ = tx.execute(
                "INSERT OR IGNORE INTO exercise_muscles (exercise_id, muscle_group_id, role)
                 VALUES (?1, ?2, 'primary')",
                params![ex.id, mg],
            );
        }
        for mg in &ex.secondary_muscles {
            let _ = tx.execute(
                "INSERT OR IGNORE INTO exercise_muscles (exercise_id, muscle_group_id, role)
                 VALUES (?1, ?2, 'secondary')",
                params![ex.id, mg],
            );
        }
    }

    for mm in &archive.custom_measurement_metrics {
        let _ = tx.execute(
            "INSERT OR IGNORE INTO measurement_metrics
             (id, name, unit_category, custom_unit, is_builtin, sort_order)
             VALUES (?1, ?2, ?3, ?4, 0, ?5)",
            params![mm.id, mm.name, mm.unit_category, mm.custom_unit, mm.sort_order],
        );
    }

    for f in &archive.routine_folders {
        tx.execute(
            "INSERT OR IGNORE INTO routine_folders (id, name, sort_order, created_at, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?4)",
            params![f.id, f.name, f.sort_order, now],
        )?;
    }

    for rt in &archive.routines {
        let changed = tx.execute(
            "INSERT OR IGNORE INTO routines (id, folder_id, name, notes, sort_order, is_archived, created_at, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5, 0, ?6, ?6)",
            params![rt.id, rt.folder_id, rt.name, rt.notes, rt.sort_order, now],
        )?;
        if changed > 0 {
            routines_imported += 1;
            for ex in &rt.exercises {
                tx.execute(
                    "INSERT OR IGNORE INTO routine_exercises
                     (id, routine_id, exercise_id, sort_order, superset_id, rest_seconds, notes)
                     VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
                    params![
                        ex.id,
                        rt.id,
                        ex.exercise_id,
                        ex.sort_order,
                        ex.superset_id,
                        ex.rest_seconds,
                        ex.notes
                    ],
                )?;
                for s in &ex.sets {
                    tx.execute(
                        "INSERT OR IGNORE INTO routine_sets
                         (id, routine_exercise_id, set_index, set_type, target_weight_kg, target_reps_min, target_reps_max, target_duration_s, target_distance_m, target_rpe)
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
        }
    }

    for wk in &archive.workouts {
        let changed = tx.execute(
            "INSERT OR IGNORE INTO workouts
             (id, routine_id, title, notes, status, started_at, ended_at, duration_seconds,
              total_volume_kg, total_working_sets, total_reps, created_at, updated_at)
             VALUES (?1, ?2, ?3, ?4, 'completed', ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?11)",
            params![
                wk.id,
                wk.routine_id,
                wk.title,
                wk.notes,
                wk.started_at,
                wk.ended_at,
                wk.duration_seconds,
                wk.total_volume_kg,
                wk.total_working_sets,
                wk.total_reps,
                now
            ],
        )?;
        if changed > 0 {
            workouts_imported += 1;
            for ex in &wk.exercises {
                affected_exercises.insert(ex.exercise_id.clone());
                tx.execute(
                    "INSERT OR IGNORE INTO workout_exercises
                     (id, workout_id, exercise_id, sort_order, superset_id, rest_seconds, notes)
                     VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
                    params![
                        ex.id,
                        wk.id,
                        ex.exercise_id,
                        ex.sort_order,
                        ex.superset_id,
                        ex.rest_seconds,
                        ex.notes
                    ],
                )?;
                for s in &ex.sets {
                    tx.execute(
                        "INSERT OR IGNORE INTO workout_sets
                         (id, workout_exercise_id, set_index, set_type, weight_kg, reps, duration_seconds,
                          distance_meters, rpe, effective_weight_kg, e1rm_kg, set_volume_kg, is_completed)
                         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13)",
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
                            s.effective_weight_kg,
                            s.e1rm_kg,
                            s.set_volume_kg,
                            if s.is_completed { 1 } else { 0 }
                        ],
                    )?;
                    sets_imported += 1;
                }
            }
        } else {
            workouts_skipped += 1;
        }
    }

    for m in &archive.measurements {
        // Ensure referenced metric exists before inserting measurement
        let metric_exists: i64 = tx.query_row(
            "SELECT COUNT(1) FROM measurement_metrics WHERE id = ?1",
            params![m.metric_id],
            |r| r.get(0),
        )?;
        if metric_exists == 0 {
            continue;
        }
        let changed = tx.execute(
            "INSERT OR IGNORE INTO body_measurements
             (id, metric_id, value_canonical, recorded_at, notes, created_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
            params![m.id, m.metric_id, m.value_canonical, m.recorded_at, m.notes, now],
        )?;
        if changed > 0 {
            measurements_imported += 1;
        }
    }

    recalculate_prs_for_exercises(&tx, &affected_exercises)?;
    tx.commit()?;

    Ok(ImportSummaryDto {
        workouts_imported,
        workouts_skipped,
        sets_imported,
        routines_imported,
        measurements_imported,
        custom_exercises_created,
    })
}

// ============================================================
// HEVY & STRONG CSV IMPORTER
// ============================================================
#[tauri::command]
pub fn import_csv(
    app: AppHandle,
    db: State<'_, Database>,
    settings_store: State<'_, SettingsStore>,
    format: String,
    csv_content: String,
    weight_unit: Option<String>,
) -> AppResult<ImportSummaryDto> {
    let settings = settings_store.get()?;
    let _ = create_safety_snapshot(&app, &db, "pre-import-csv");
    db.with_conn(|conn| {
        import_csv_into_conn(
            conn,
            &format,
            &csv_content,
            &settings.analytics.e1rm_formula,
            weight_unit.as_deref(),
        )
    })
}

fn import_csv_into_conn(
    conn: &mut Connection,
    format: &str,
    csv_content: &str,
    e1rm_formula: &str,
    weight_unit_override: Option<&str>,
) -> AppResult<ImportSummaryDto> {
    if csv_content.len() > MAX_IMPORT_BYTES {
        return Err(AppError::Validation(
            "CSV file exceeds maximum allowed size (25 MB)".to_string(),
        ));
    }
    let rows = parse_csv(csv_content);
    if rows.len() < 2 {
        return Err(AppError::Validation(
            "CSV file has no data rows to import".to_string(),
        ));
    }

    let headers: HashMap<String, usize> = rows[0]
        .iter()
        .enumerate()
        .map(|(i, h)| (h.trim().to_lowercase(), i))
        .collect();

    let get_col = |row: &[String], names: &[&str]| -> Option<String> {
        for n in names {
            if let Some(&idx) = headers.get(*n) {
                if let Some(val) = row.get(idx) {
                    let t = val.trim();
                    if !t.is_empty() {
                        return Some(t.to_string());
                    }
                }
            }
        }
        None
    };

    struct ParsedSet {
        exercise_name: String,
        set_type: String,
        weight_kg: Option<f64>,
        reps: Option<i64>,
        duration_seconds: Option<i64>,
        distance_meters: Option<f64>,
        rpe: Option<f64>,
    }

    struct ParsedWorkoutGroup {
        duration_seconds: Option<i64>,
        ended_at: Option<String>,
        sets: Vec<ParsedSet>,
    }

    // Group rows by (start_iso, workout_title)
    let mut grouped: BTreeMap<(String, String), ParsedWorkoutGroup> = BTreeMap::new();
    let hevy_uses_lbs = headers.contains_key("weight_lbs");
    let strong_uses_lbs = weight_unit_override == Some("lb")
        || headers.contains_key("weight (lbs)")
        || headers.contains_key("weight_lbs");

    for row in &rows[1..] {
        if row.iter().all(|c| c.trim().is_empty()) {
            continue;
        }
        let (title, raw_date, workout_dur, raw_end, ex_name, set_type, weight_kg, reps, set_dur, set_dist, rpe) =
            if format == "strong" {
                let title =
                    get_col(row, &["workout name"]).unwrap_or_else(|| "Imported Workout".to_string());
                let raw_date = get_col(row, &["date"]).unwrap_or_else(|| Utc::now().to_rfc3339());
                let ex_name = match get_col(row, &["exercise name"]) {
                    Some(n) => n,
                    None => continue,
                };
                let workout_dur = get_col(row, &["duration"]).and_then(|d| parse_human_duration_seconds(&d));
                let set_order = get_col(row, &["set order"]).unwrap_or_default().to_lowercase();
                let set_type = if set_order == "w" {
                    "warmup"
                } else if set_order == "d" {
                    "dropset"
                } else if set_order == "f" {
                    "failure"
                } else {
                    "normal"
                }
                .to_string();
                let raw_weight = get_col(row, &["weight", "weight (kg)", "weight (lbs)", "weight_lbs"])
                    .and_then(|v| v.parse::<f64>().ok());
                let weight = raw_weight.map(|w| {
                    if strong_uses_lbs {
                        round2(w / 2.20462262185)
                    } else {
                        round2(w)
                    }
                });
                let reps = get_col(row, &["reps"])
                    .and_then(|v| v.parse::<f64>().ok())
                    .map(|r| r.round() as i64);
                let set_dur = get_col(row, &["seconds"]).and_then(|v| v.parse::<f64>().ok()).map(|s| s.round() as i64);
                let set_dist = get_col(row, &["distance"]).and_then(|v| v.parse::<f64>().ok());
                let rpe = get_col(row, &["rpe"]).and_then(|v| v.parse::<f64>().ok());
                (title, raw_date, workout_dur, None, ex_name, set_type, weight, reps, set_dur, set_dist, rpe)
            } else {
                // Hevy CSV format
                let title =
                    get_col(row, &["title"]).unwrap_or_else(|| "Imported Workout".to_string());
                let raw_date =
                    get_col(row, &["start_time"]).unwrap_or_else(|| Utc::now().to_rfc3339());
                let raw_end = get_col(row, &["end_time"]);
                let ex_name = match get_col(row, &["exercise_title"]) {
                    Some(n) => n,
                    None => continue,
                };
                let st_raw = get_col(row, &["set_type"]).unwrap_or_default().to_lowercase();
                let set_type = match st_raw.as_str() {
                    "warmup" => "warmup",
                    "dropset" => "dropset",
                    "failure" => "failure",
                    _ => "normal",
                }
                .to_string();
                let weight = if hevy_uses_lbs {
                    get_col(row, &["weight_lbs"])
                        .and_then(|v| v.parse::<f64>().ok())
                        .map(|lb| round2(lb / 2.20462262185))
                } else {
                    get_col(row, &["weight_kg"]).and_then(|v| v.parse::<f64>().ok())
                };
                let reps = get_col(row, &["reps"])
                    .and_then(|v| v.parse::<f64>().ok())
                    .map(|r| r.round() as i64);
                let set_dur = get_col(row, &["duration_seconds"])
                    .and_then(|v| v.parse::<f64>().ok())
                    .map(|s| s.round() as i64);
                let set_dist = get_col(row, &["distance_km"])
                    .and_then(|v| v.parse::<f64>().ok())
                    .map(|km| round2(km * 1000.0))
                    .or_else(|| {
                        get_col(row, &["distance_miles"])
                            .and_then(|v| v.parse::<f64>().ok())
                            .map(|mi| round2(mi * 1609.344))
                    });
                let rpe = get_col(row, &["rpe"]).and_then(|v| v.parse::<f64>().ok());
                (title, raw_date, None, raw_end, ex_name, set_type, weight, reps, set_dur, set_dist, rpe)
            };

        let title = sanitize_text(&title, 200);
        let title = if title.is_empty() {
            "Imported Workout".to_string()
        } else {
            title
        };
        let ex_name = sanitize_text(&ex_name, 160);
        if ex_name.is_empty() {
            continue;
        }
        let weight_kg = sanitize_weight_kg(weight_kg);
        let reps = sanitize_reps(reps);
        let set_dur = sanitize_duration_s(set_dur);
        let set_dist = sanitize_distance_m(set_dist);
        let rpe = sanitize_rpe(rpe);
        let workout_dur = sanitize_duration_s(workout_dur);

        let start_iso = normalize_csv_timestamp(&raw_date);
        let end_iso = raw_end.as_deref().map(normalize_csv_timestamp);
        let computed_dur = workout_dur.or_else(|| {
            let s_dt = DateTime::parse_from_rfc3339(&start_iso).ok()?;
            let e_dt = DateTime::parse_from_rfc3339(end_iso.as_deref()?).ok()?;
            let diff = e_dt.timestamp() - s_dt.timestamp();
            if diff > 0 {
                Some(diff.max(60))
            } else {
                None
            }
        });

        let entry = grouped.entry((start_iso, title)).or_insert_with(|| ParsedWorkoutGroup {
            duration_seconds: computed_dur,
            ended_at: end_iso.clone(),
            sets: Vec::new(),
        });
        if entry.duration_seconds.is_none() {
            entry.duration_seconds = computed_dur;
        }
        if entry.ended_at.is_none() {
            entry.ended_at = end_iso;
        }
        entry.sets.push(ParsedSet {
            exercise_name: ex_name,
            set_type,
            weight_kg,
            reps,
            duration_seconds: set_dur,
            distance_meters: set_dist,
            rpe,
        });
    }

    let now = Utc::now().to_rfc3339();
    let tx = conn.transaction()?;

    let mut workouts_imported = 0_usize;
    let mut workouts_skipped = 0_usize;
    let mut sets_imported = 0_usize;
    let mut custom_exercises_created = 0_usize;
    let mut affected_exercises: HashSet<String> = HashSet::new();

    for ((started_at, title), group) in grouped {
        // Duplicate protection: skip if a completed workout with identical timestamp & title exists
        let already_exists: i64 = tx.query_row(
            "SELECT COUNT(1) FROM workouts
             WHERE status = 'completed' AND started_at = ?1 AND LOWER(title) = LOWER(?2)",
            params![started_at, title],
            |r| r.get(0),
        )?;
        if already_exists > 0 {
            workouts_skipped += 1;
            continue;
        }

        let workout_id = Uuid::now_v7().to_string();
        let bw = resolve_bodyweight_kg(&tx, &started_at)?;
        let duration_seconds = group.duration_seconds.unwrap_or(3600);
        let ended_at = group.ended_at.unwrap_or_else(|| {
            DateTime::parse_from_rfc3339(&started_at)
                .map(|dt| (dt + chrono::Duration::seconds(duration_seconds)).to_rfc3339())
                .unwrap_or_else(|_| started_at.clone())
        });

        // Group consecutive or same-exercise sets preserving encounter order
        let mut ex_order: Vec<String> = Vec::new();
        let mut ex_sets: HashMap<String, Vec<ParsedSet>> = HashMap::new();
        for s in group.sets {
            if !ex_sets.contains_key(&s.exercise_name) {
                ex_order.push(s.exercise_name.clone());
            }
            ex_sets.entry(s.exercise_name.clone()).or_default().push(s);
        }

        let mut total_volume_kg = 0.0_f64;
        let mut total_working_sets = 0_i64;
        let mut total_reps = 0_i64;

        tx.execute(
            "INSERT INTO workouts
             (id, routine_id, title, notes, status, started_at, ended_at, duration_seconds,
              total_volume_kg, total_working_sets, total_reps, created_at, updated_at)
             VALUES (?1, NULL, ?2, 'Imported from CSV', 'completed', ?3, ?4, ?5, 0, 0, 0, ?6, ?6)",
            params![workout_id, title, started_at, ended_at, duration_seconds, now],
        )?;

        for (sort_idx, ex_name) in ex_order.into_iter().enumerate() {
            // Find existing exercise by name (case-insensitive) or create custom
            let existing: Option<(String, String)> = tx
                .query_row(
                    "SELECT id, exercise_type FROM exercises WHERE LOWER(name) = LOWER(?1) LIMIT 1",
                    params![ex_name],
                    |r| Ok((r.get(0)?, r.get(1)?)),
                )
                .optional()?;

            let (exercise_id, exercise_type) = match existing {
                Some(pair) => pair,
                None => {
                    let new_id = Uuid::now_v7().to_string();
                    tx.execute(
                        "INSERT INTO exercises
                         (id, name, equipment, exercise_type, instructions, default_rest_sec,
                          weight_unit_override, is_custom, is_archived, created_at, updated_at)
                         VALUES (?1, ?2, 'other', 'weight_reps', NULL, 90, NULL, 1, 0, ?3, ?3)",
                        params![new_id, ex_name, now],
                    )?;
                    custom_exercises_created += 1;
                    (new_id, "weight_reps".to_string())
                }
            };

            affected_exercises.insert(exercise_id.clone());
            let we_id = Uuid::now_v7().to_string();
            tx.execute(
                "INSERT INTO workout_exercises (id, workout_id, exercise_id, sort_order, superset_id, rest_seconds, notes)
                 VALUES (?1, ?2, ?3, ?4, NULL, 90, NULL)",
                params![we_id, workout_id, exercise_id, sort_idx as i64],
            )?;

            if let Some(p_sets) = ex_sets.remove(&ex_name) {
                for (set_idx, ps) in p_sets.into_iter().enumerate() {
                    let eff_w = resolve_effective_weight_kg(&exercise_type, ps.weight_kg, bw);
                    let e1rm = match (eff_w, ps.reps) {
                        (Some(w), Some(r)) if ps.set_type != "warmup" => {
                            calculate_e1rm(w, r, e1rm_formula)
                        }
                        _ => None,
                    };
                    let set_vol = match (eff_w, ps.reps) {
                        (Some(w), Some(r)) if ps.set_type != "warmup" && r > 0 => {
                            Some(round2(w * (r as f64)))
                        }
                        _ => None,
                    };

                    if ps.set_type != "warmup" {
                        total_working_sets += 1;
                        total_volume_kg += set_vol.unwrap_or(0.0);
                        total_reps += ps.reps.unwrap_or(0);
                    }

                    let ws_id = Uuid::now_v7().to_string();
                    tx.execute(
                        "INSERT INTO workout_sets
                         (id, workout_exercise_id, set_index, set_type, weight_kg, reps, duration_seconds, distance_meters, rpe,
                          effective_weight_kg, e1rm_kg, set_volume_kg, is_completed, completed_at)
                         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, 1, ?13)",
                        params![
                            ws_id,
                            we_id,
                            set_idx as i64,
                            ps.set_type,
                            ps.weight_kg,
                            ps.reps,
                            ps.duration_seconds,
                            ps.distance_meters,
                            ps.rpe.filter(|v| *v >= 5.0 && *v <= 10.0),
                            eff_w,
                            e1rm,
                            set_vol,
                            started_at
                        ],
                    )?;
                    sets_imported += 1;
                }
            }
        }

        tx.execute(
            "UPDATE workouts SET total_volume_kg = ?1, total_working_sets = ?2, total_reps = ?3 WHERE id = ?4",
            params![round2(total_volume_kg), total_working_sets, total_reps, workout_id],
        )?;
        workouts_imported += 1;
    }

    recalculate_prs_for_exercises(&tx, &affected_exercises)?;
    tx.commit()?;

    Ok(ImportSummaryDto {
        workouts_imported,
        workouts_skipped,
        sets_imported,
        routines_imported: 0,
        measurements_imported: 0,
        custom_exercises_created,
    })
}

fn parse_human_duration_seconds(raw: &str) -> Option<i64> {
    let s = raw.trim().to_lowercase();
    if s.is_empty() {
        return None;
    }
    if let Ok(secs) = s.parse::<f64>() {
        return (secs > 0.0).then_some(secs.round() as i64);
    }
    if s.contains(':') {
        let parts: Vec<i64> = s.split(':').filter_map(|p| p.trim().parse::<i64>().ok()).collect();
        if parts.len() == 2 {
            return Some(parts[0] * 60 + parts[1]);
        }
        if parts.len() == 3 {
            return Some(parts[0] * 3600 + parts[1] * 60 + parts[2]);
        }
    }
    let mut total: i64 = 0;
    let mut num_buf = String::new();
    let mut chars = s.chars().peekable();
    while let Some(c) = chars.next() {
        if c.is_ascii_digit() {
            num_buf.push(c);
        } else if !num_buf.is_empty() && c.is_ascii_alphabetic() {
            let val = num_buf.parse::<i64>().unwrap_or(0);
            num_buf.clear();
            let mut unit = String::from(c);
            while let Some(&nc) = chars.peek() {
                if nc.is_ascii_alphabetic() {
                    unit.push(nc);
                    chars.next();
                } else {
                    break;
                }
            }
            if unit.starts_with('h') {
                total += val * 3600;
            } else if unit.starts_with('m') {
                total += val * 60;
            } else if unit.starts_with('s') {
                total += val;
            }
        }
    }
    if total > 0 { Some(total) } else { None }
}

fn normalize_csv_timestamp(raw: &str) -> String {
    let s = raw.trim();
    if DateTime::parse_from_rfc3339(s).is_ok() {
        return s.to_string();
    }
    let fmts = [
        "%d %b %Y, %H:%M",
        "%Y-%m-%d %H:%M:%S",
        "%Y-%m-%d %H:%M",
        "%Y-%m-%d",
    ];
    for fmt in fmts {
        if let Ok(ndt) = NaiveDateTime::parse_from_str(s, fmt) {
            return ndt.and_utc().to_rfc3339();
        }
    }
    Utc::now().to_rfc3339()
}

fn parse_csv(input: &str) -> Vec<Vec<String>> {
    let mut rows = Vec::new();
    let mut row = Vec::new();
    let mut field = String::new();
    let mut in_quotes = false;
    let mut chars = input.chars().peekable();

    while let Some(c) = chars.next() {
        match c {
            '"' => {
                if in_quotes && chars.peek() == Some(&'"') {
                    field.push('"');
                    chars.next();
                } else {
                    in_quotes = !in_quotes;
                }
            }
            ',' if !in_quotes => {
                row.push(std::mem::take(&mut field));
            }
            '\n' if !in_quotes => {
                row.push(std::mem::take(&mut field));
                rows.push(std::mem::take(&mut row));
            }
            '\r' if !in_quotes => {}
            other => field.push(other),
        }
    }
    if !field.is_empty() || !row.is_empty() {
        row.push(field);
        rows.push(row);
    }
    rows
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn imports_hevy_csv_computes_prs_and_skips_duplicates() {
        let db = Database::open_in_memory().expect("db init");
        let csv_quoted = "\
title,start_time,end_time,description,exercise_title,superset_id,exercise_notes,set_index,set_type,weight_kg,reps,distance_km,duration_seconds,rpe
Push Day,\"10 Dec 2026, 09:00\",\"10 Dec 2026, 09:45\",,Bench Press (Barbell),,,0,normal,80,8,,,8.0
Push Day,\"10 Dec 2026, 09:00\",\"10 Dec 2026, 09:45\",,Bench Press (Barbell),,,1,normal,85,5,,,8.5
";
        let summary = db
            .with_conn(|conn| import_csv_into_conn(conn, "hevy", csv_quoted, "epley", None))
            .expect("hevy csv import should succeed");

        assert_eq!(summary.workouts_imported, 1);
        assert_eq!(summary.workouts_skipped, 0);
        assert_eq!(summary.sets_imported, 2);
        assert_eq!(summary.custom_exercises_created, 0);

        let dur: i64 = db
            .with_conn(|conn| {
                Ok(conn.query_row("SELECT duration_seconds FROM workouts LIMIT 1", [], |r| r.get(0))?)
            })
            .expect("duration query");
        assert_eq!(dur, 2700); // 45 minutes

        // Re-importing the exact same CSV should skip the duplicate workout
        let dup = db
            .with_conn(|conn| import_csv_into_conn(conn, "hevy", csv_quoted, "epley", None))
            .expect("re-import should succeed");
        assert_eq!(dup.workouts_imported, 0);
        assert_eq!(dup.workouts_skipped, 1);

        let pr_count: i64 = db
            .with_conn(|conn| {
                Ok(conn.query_row("SELECT COUNT(*) FROM personal_records", [], |r| r.get(0))?)
            })
            .expect("pr count");
        assert!(pr_count >= 3, "expected PRs to be generated, got {pr_count}");
    }

    #[test]
    fn imports_strong_csv_in_lbs_and_parses_duration() {
        let db = Database::open_in_memory().expect("db init");
        let csv = "\
Date,Workout Name,Duration,Exercise Name,Set Order,Weight,Reps,Distance,Seconds,RPE
2026-12-05 08:00:00,Upper A,1h 10m,Bench Press (Barbell),1,220.462262185,5,,,8.5
";
        let summary = db
            .with_conn(|conn| import_csv_into_conn(conn, "strong", csv, "epley", Some("lb")))
            .expect("strong csv import should succeed");

        assert_eq!(summary.workouts_imported, 1);
        let (dur, weight_kg): (i64, f64) = db
            .with_conn(|conn| {
                let dur: i64 = conn.query_row("SELECT duration_seconds FROM workouts LIMIT 1", [], |r| r.get(0))?;
                let w: f64 = conn.query_row("SELECT weight_kg FROM workout_sets LIMIT 1", [], |r| r.get(0))?;
                Ok((dur, w))
            })
            .expect("query");
        assert_eq!(dur, 4200);
        assert_eq!(weight_kg, 100.0);
    }

    #[test]
    fn imports_full_json_with_custom_measurement_metrics() {
        let db = Database::open_in_memory().expect("db init");
        let archive = FullJsonArchive {
            schema_version: 1,
            exported_at: "2026-12-10T00:00:00Z".to_string(),
            checksum_sha256: None,
            settings: AppSettings::default(),
            custom_exercises: vec![],
            custom_measurement_metrics: vec![ArchiveMeasurementMetric {
                id: "custom-rhr".to_string(),
                name: "Resting HR".to_string(),
                unit_category: "custom".to_string(),
                custom_unit: Some("bpm".to_string()),
                sort_order: 20,
            }],
            routine_folders: vec![],
            routines: vec![],
            workouts: vec![],
            measurements: vec![ArchiveMeasurement {
                id: "m1".to_string(),
                metric_id: "custom-rhr".to_string(),
                value_canonical: 54.0,
                recorded_at: "2026-12-10T07:00:00Z".to_string(),
                notes: None,
            }],
        };
        let json = serde_json::to_string(&archive).unwrap();
        let summary = db
            .with_conn(|conn| import_full_json_into_conn(conn, &json))
            .expect("json import with custom metric should succeed");
        assert_eq!(summary.measurements_imported, 1);
    }

    #[test]
    fn exports_workouts_to_escaped_csv() {
        let db = Database::open_in_memory().expect("db init");
        let csv_in = "\
title,start_time,end_time,description,exercise_title,superset_id,exercise_notes,set_index,set_type,weight_kg,reps,distance_km,duration_seconds,rpe
\"Push, Heavy\",\"10 Dec 2026, 09:00\",\"10 Dec 2026, 10:00\",,Bench Press (Barbell),,,0,normal,100,5,,,8.5
";
        db.with_conn(|conn| import_csv_into_conn(conn, "hevy", csv_in, "epley", None))
            .expect("import");

        let (csv_out, wk_count, row_count) = db
            .with_conn(|conn| build_workouts_csv(conn))
            .expect("csv export");
        assert_eq!(wk_count, 1);
        assert_eq!(row_count, 1);
        assert!(csv_out.contains("\"Push, Heavy\""));
        assert!(csv_out.contains("Bench Press (Barbell)"));
        assert!(csv_out.contains(",100,220.46,5,"));
    }

    #[test]
    fn rejects_tampered_json_backup_checksum() {
        let db = Database::open_in_memory().expect("db init");
        let mut archive = FullJsonArchive {
            schema_version: 1,
            exported_at: "2026-12-10T00:00:00Z".to_string(),
            checksum_sha256: None,
            settings: AppSettings::default(),
            custom_exercises: vec![],
            custom_measurement_metrics: vec![],
            routine_folders: vec![],
            routines: vec![],
            workouts: vec![],
            measurements: vec![],
        };
        archive.checksum_sha256 = Some(compute_archive_checksum(&archive).unwrap());
        let valid_json = serde_json::to_string(&archive).unwrap();
        assert!(db.with_conn(|conn| import_full_json_into_conn(conn, &valid_json)).is_ok());

        // Tamper with exported_at after signing
        let tampered_json = valid_json.replace("2026-12-10T00:00:00Z", "2026-12-11T00:00:00Z");
        let err = db.with_conn(|conn| import_full_json_into_conn(conn, &tampered_json));
        assert!(err.is_err());
    }

    #[test]
    fn integrity_check_detects_and_repairs_drifted_workout_totals() {
        let db = Database::open_in_memory().expect("db init");
        let csv_in = "\
title,start_time,end_time,description,exercise_title,superset_id,exercise_notes,set_index,set_type,weight_kg,reps,distance_km,duration_seconds,rpe
Push Day,\"10 Dec 2026, 09:00\",\"10 Dec 2026, 10:00\",,Bench Press (Barbell),,,0,normal,100,5,,,8.5
";
        db.with_conn(|conn| import_csv_into_conn(conn, "hevy", csv_in, "epley", None))
            .expect("import");

        // Deliberately corrupt stored summary volume
        db.with_conn(|conn| {
            conn.execute("UPDATE workouts SET total_volume_kg = 99999.0", [])?;
            Ok(())
        })
        .expect("corrupt");

        let report_before = db
            .with_conn(|conn| run_integrity_check_on_conn(conn, None, false))
            .expect("check");
        assert!(report_before.sqlite_integrity_ok);
        assert_eq!(report_before.foreign_key_violations, 0);
        assert_eq!(report_before.mismatched_workout_totals, 1);

        let report_after = db
            .with_conn(|conn| run_integrity_check_on_conn(conn, None, true))
            .expect("repair");
        assert_eq!(report_after.repaired_workouts, 1);
        assert_eq!(report_after.mismatched_workout_totals, 0);
    }

    #[test]
    fn neutralizes_csv_formula_injection_and_sanitizes_impossible_csv_values() {
        assert_eq!(csv_escape("=SUM(A1:A10)"), "'=SUM(A1:A10)");
        assert_eq!(csv_escape("+cmd|' /C calc'!A0"), "'+cmd|' /C calc'!A0");
        assert_eq!(csv_escape("@import"), "'@import");
        assert_eq!(csv_escape("-2+3"), "'-2+3");
        assert_eq!(csv_escape("Push, Heavy"), "\"Push, Heavy\"");

        let db = Database::open_in_memory().expect("db init");
        let csv_in = "\
title,start_time,end_time,description,exercise_title,superset_id,exercise_notes,set_index,set_type,weight_kg,reps,distance_km,duration_seconds,rpe
=EVIL(),\"10 Dec 2026, 09:00\",\"10 Dec 2026, 10:00\",,Bench Press (Barbell),,,0,normal,-50,99999,,,15
";
        let summary = db
            .with_conn(|conn| import_csv_into_conn(conn, "hevy", csv_in, "epley", None))
            .expect("import should sanitize out-of-range fields cleanly");
        assert_eq!(summary.workouts_imported, 1);

        let (w, reps, rpe): (Option<f64>, Option<i64>, Option<f64>) = db
            .with_conn(|conn| {
                conn.query_row(
                    "SELECT weight_kg, reps, rpe FROM workout_sets LIMIT 1",
                    [],
                    |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
                )
                .map_err(Into::into)
            })
            .expect("query");
        assert_eq!(w, None);
        assert_eq!(reps, None);
        assert_eq!(rpe, None);

        let (exported, _, _) = db
            .with_conn(|conn| build_workouts_csv(conn))
            .expect("export");
        assert!(exported.contains(",'=EVIL(),"));
    }
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct IntegrityReportDto {
    pub sqlite_integrity_ok: bool,
    pub sqlite_integrity_details: Vec<String>,
    pub foreign_key_violations: usize,
    pub mismatched_workout_totals: usize,
    pub missing_photo_files: usize,
    pub orphaned_photo_files: usize,
    pub repaired_workouts: usize,
    pub recalculated_pr_exercises: usize,
    pub cleaned_orphan_files: usize,
    pub vacuumed: bool,
    pub checked_at: String,
}

#[tauri::command]
pub fn db_integrity_check(
    app: AppHandle,
    db: State<'_, Database>,
    repair: Option<bool>,
) -> AppResult<IntegrityReportDto> {
    let should_repair = repair.unwrap_or(false);
    let photo_root = photos_dir(&app).ok();
    db.with_conn(|conn| run_integrity_check_on_conn(conn, photo_root.as_deref(), should_repair))
}

fn run_integrity_check_on_conn(
    conn: &mut Connection,
    photo_root: Option<&std::path::Path>,
    repair: bool,
) -> AppResult<IntegrityReportDto> {
    // 1. SQLite B-tree & page integrity
    let sqlite_integrity_details: Vec<String> = {
        let mut stmt = conn.prepare("PRAGMA integrity_check(20)")?;
        let rows = stmt.query_map([], |r| r.get::<_, String>(0))?;
        let mut out = Vec::new();
        for r in rows {
            out.push(r?);
        }
        out
    };
    let sqlite_integrity_ok = sqlite_integrity_details.len() == 1
        && sqlite_integrity_details[0].eq_ignore_ascii_case("ok");

    // 2. Foreign key violations
    let foreign_key_violations: usize = {
        let mut stmt = conn.prepare("PRAGMA foreign_key_check")?;
        let rows = stmt.query_map([], |_r| Ok(()))?;
        rows.count()
    };

    // 3. Reconcile completed workout summary totals against live workout_sets
    let drifted: Vec<(String, f64, i64, i64)> = {
        let mut stmt = conn.prepare(
            "SELECT w.id,
                    w.total_volume_kg,
                    w.total_working_sets,
                    w.total_reps,
                    COALESCE((
                        SELECT SUM(CASE WHEN ws.set_type != 'warmup' THEN COALESCE(ws.set_volume_kg, 0) ELSE 0 END)
                        FROM workout_sets ws
                        JOIN workout_exercises we ON ws.workout_exercise_id = we.id
                        WHERE we.workout_id = w.id AND ws.is_completed = 1
                    ), 0.0) AS calc_vol,
                    COALESCE((
                        SELECT SUM(CASE WHEN ws.set_type != 'warmup' THEN 1 ELSE 0 END)
                        FROM workout_sets ws
                        JOIN workout_exercises we ON ws.workout_exercise_id = we.id
                        WHERE we.workout_id = w.id AND ws.is_completed = 1
                    ), 0) AS calc_sets,
                    COALESCE((
                        SELECT SUM(CASE WHEN ws.set_type != 'warmup' THEN COALESCE(ws.reps, 0) ELSE 0 END)
                        FROM workout_sets ws
                        JOIN workout_exercises we ON ws.workout_exercise_id = we.id
                        WHERE we.workout_id = w.id AND ws.is_completed = 1
                    ), 0) AS calc_reps
             FROM workouts w
             WHERE w.status = 'completed'",
        )?;
        let rows = stmt.query_map([], |r| {
            let id: String = r.get(0)?;
            let stored_vol: f64 = r.get(1)?;
            let stored_sets: i64 = r.get(2)?;
            let stored_reps: i64 = r.get(3)?;
            let calc_vol: f64 = round2(r.get(4)?);
            let calc_sets: i64 = r.get(5)?;
            let calc_reps: i64 = r.get(6)?;
            Ok((id, stored_vol, stored_sets, stored_reps, calc_vol, calc_sets, calc_reps))
        })?;
        let mut out = Vec::new();
        for r in rows {
            let (id, sv, ss, sr, cv, cs, cr) = r?;
            if (sv - cv).abs() > 0.05 || ss != cs || sr != cr {
                out.push((id, cv, cs, cr));
            }
        }
        out
    };

    let mut mismatched_workout_totals = drifted.len();
    let mut repaired_workouts = 0usize;
    let mut recalculated_pr_exercises = 0usize;

    if repair && !drifted.is_empty() {
        let now = Utc::now().to_rfc3339();
        let tx = conn.transaction()?;
        let mut affected: HashSet<String> = HashSet::new();
        for (wk_id, cv, cs, cr) in &drifted {
            tx.execute(
                "UPDATE workouts
                 SET total_volume_kg = ?1, total_working_sets = ?2, total_reps = ?3, updated_at = ?4
                 WHERE id = ?5",
                params![cv, cs, cr, now, wk_id],
            )?;
            repaired_workouts += 1;

            let mut ex_stmt = tx.prepare(
                "SELECT DISTINCT exercise_id FROM workout_exercises WHERE workout_id = ?1",
            )?;
            let ex_rows = ex_stmt.query_map(params![wk_id], |r| r.get::<_, String>(0))?;
            for ex in ex_rows {
                affected.insert(ex?);
            }
        }
        if !affected.is_empty() {
            recalculate_prs_for_exercises(&tx, &affected)?;
            recalculated_pr_exercises = affected.len();
        }
        tx.commit()?;
        mismatched_workout_totals = 0;
    }

    // 4. Progress photo file consistency
    let mut missing_photo_files = 0usize;
    let mut orphaned_photo_files = 0usize;
    let mut cleaned_orphan_files = 0usize;

    if let Some(root) = photo_root {
        let mut referenced: HashSet<String> = HashSet::new();
        {
            let mut stmt = conn.prepare("SELECT rel_path, thumb_rel_path FROM progress_photos")?;
            let rows = stmt.query_map([], |r| {
                Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?))
            })?;
            for r in rows {
                let (rel, thumb) = r?;
                if !root.join(&rel).is_file() {
                    missing_photo_files += 1;
                }
                referenced.insert(rel);
                referenced.insert(thumb);
            }
        }

        let scan_dirs = [("", root.to_path_buf()), ("thumbs/", root.join("thumbs"))];
        for (prefix, dir) in scan_dirs {
            if let Ok(entries) = fs::read_dir(&dir) {
                for entry in entries.flatten() {
                    let path = entry.path();
                    if !path.is_file() {
                        continue;
                    }
                    let fname = entry.file_name().to_string_lossy().to_string();
                    let rel_key = format!("{prefix}{fname}");
                    if !referenced.contains(&rel_key) {
                        if repair {
                            if fs::remove_file(&path).is_ok() {
                                cleaned_orphan_files += 1;
                            } else {
                                orphaned_photo_files += 1;
                            }
                        } else {
                            orphaned_photo_files += 1;
                        }
                    }
                }
            }
        }
    }

    let mut vacuumed = false;
    if repair {
        let _ = conn.execute_batch("PRAGMA optimize; VACUUM;");
        vacuumed = true;
    }

    Ok(IntegrityReportDto {
        sqlite_integrity_ok,
        sqlite_integrity_details,
        foreign_key_violations,
        mismatched_workout_totals,
        missing_photo_files,
        orphaned_photo_files,
        repaired_workouts,
        recalculated_pr_exercises,
        cleaned_orphan_files,
        vacuumed,
        checked_at: Utc::now().to_rfc3339(),
    })
}
