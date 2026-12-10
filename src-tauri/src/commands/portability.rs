use std::collections::{BTreeMap, HashMap, HashSet};
use std::fs;
use std::path::PathBuf;

use chrono::{DateTime, NaiveDateTime, Utc};
use rusqlite::{Connection, OptionalExtension, params};
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Manager, State};
use uuid::Uuid;

use crate::db::Database;
use crate::domain::pr_engine::{
    calculate_e1rm, recalculate_prs_for_exercises, resolve_bodyweight_kg,
    resolve_effective_weight_kg, round2,
};
use crate::error::{AppError, AppResult};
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
pub struct ImportSummaryDto {
    pub workouts_imported: usize,
    pub sets_imported: usize,
    pub routines_imported: usize,
    pub measurements_imported: usize,
    pub custom_exercises_created: usize,
}

// ============================================================
// FULL JSON ARCHIVE STRUCTURES
// ============================================================
#[derive(Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct FullJsonArchive {
    schema_version: u32,
    exported_at: String,
    settings: AppSettings,
    custom_exercises: Vec<ArchiveExercise>,
    routine_folders: Vec<ArchiveRoutineFolder>,
    routines: Vec<ArchiveRoutine>,
    workouts: Vec<ArchiveWorkout>,
    measurements: Vec<ArchiveMeasurement>,
}

#[derive(Debug, Serialize, Deserialize)]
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

#[derive(Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct ArchiveRoutineFolder {
    id: String,
    name: String,
    sort_order: i64,
}

#[derive(Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct ArchiveRoutine {
    id: String,
    folder_id: Option<String>,
    name: String,
    notes: Option<String>,
    sort_order: i64,
    exercises: Vec<ArchiveRoutineExercise>,
}

#[derive(Debug, Serialize, Deserialize)]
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

#[derive(Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct ArchiveRoutineSet {
    id: String,
    set_index: i64,
    set_type: String,
    target_weight_kg: Option<f64>,
    target_reps_min: Option<i64>,
    target_reps_max: Option<i64>,
    target_rpe: Option<f64>,
}

#[derive(Debug, Serialize, Deserialize)]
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

#[derive(Debug, Serialize, Deserialize)]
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

#[derive(Debug, Serialize, Deserialize)]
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

#[derive(Debug, Serialize, Deserialize)]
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
        .path()
        .app_data_dir()
        .map_err(|e| AppError::Internal(e.to_string()))?
        .join("backups");
    fs::create_dir_all(&dir)?;
    Ok(dir)
}

#[tauri::command]
pub fn backup_create_sqlite(
    app: AppHandle,
    db: State<'_, Database>,
    settings_store: State<'_, SettingsStore>,
) -> AppResult<BackupFileInfo> {
    let dir = backups_dir(&app)?;
    let settings = settings_store.get()?;
    let stamp = Utc::now().format("%Y-%m-%d-%H%M%S").to_string();
    let filename = format!("ironlog-{stamp}.db");
    let dest = dir.join(&filename);
    let dest_str = dest.to_string_lossy().to_string();

    db.with_conn(|conn| {
        conn.execute("VACUUM INTO ?1", params![dest_str])?;
        Ok(())
    })?;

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
                        "SELECT id, set_index, set_type, target_weight_kg, target_reps_min, target_reps_max, target_rpe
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
                            target_rpe: r.get(6)?,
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

        Ok(FullJsonArchive {
            schema_version: 1,
            exported_at: now_iso,
            settings,
            custom_exercises,
            routine_folders,
            routines,
            workouts,
            measurements,
        })
    })?;

    let json_content = serde_json::to_string_pretty(&archive)?;
    let dir = backups_dir(&app)?;
    let stamp = Utc::now().format("%Y-%m-%d-%H%M%S").to_string();
    let dest = dir.join(format!("export-{stamp}.json"));
    fs::write(&dest, &json_content)?;

    Ok(ExportJsonResult {
        saved_path: dest.to_string_lossy().to_string(),
        json_content,
        workout_count: archive.workouts.len(),
        routine_count: archive.routines.len(),
        measurement_count: archive.measurements.len(),
    })
}

#[tauri::command]
pub fn import_full_json(
    db: State<'_, Database>,
    json_content: String,
) -> AppResult<ImportSummaryDto> {
    let archive: FullJsonArchive = serde_json::from_str(&json_content)?;
    let now = Utc::now().to_rfc3339();

    db.with_conn(|conn| {
        let tx = conn.transaction()?;
        let mut custom_exercises_created = 0_usize;
        let mut routines_imported = 0_usize;
        let mut workouts_imported = 0_usize;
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
                             (id, routine_exercise_id, set_index, set_type, target_weight_kg, target_reps_min, target_reps_max, target_rpe)
                             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)",
                            params![
                                s.id,
                                ex.id,
                                s.set_index,
                                s.set_type,
                                s.target_weight_kg,
                                s.target_reps_min,
                                s.target_reps_max,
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
            }
        }

        for m in &archive.measurements {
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
            sets_imported,
            routines_imported,
            measurements_imported,
            custom_exercises_created,
        })
    })
}

// ============================================================
// HEVY & STRONG CSV IMPORTER
// ============================================================
#[tauri::command]
pub fn import_csv(
    db: State<'_, Database>,
    settings_store: State<'_, SettingsStore>,
    format: String,
    csv_content: String,
) -> AppResult<ImportSummaryDto> {
    let settings = settings_store.get()?;
    db.with_conn(|conn| {
        import_csv_into_conn(
            conn,
            &format,
            &csv_content,
            &settings.analytics.e1rm_formula,
        )
    })
}

fn import_csv_into_conn(
    conn: &mut Connection,
    format: &str,
    csv_content: &str,
    e1rm_formula: &str,
) -> AppResult<ImportSummaryDto> {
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
        rpe: Option<f64>,
    }

    // Group rows by (start_iso, workout_title)
    let mut grouped: BTreeMap<(String, String), Vec<ParsedSet>> = BTreeMap::new();
    let uses_lbs = headers.contains_key("weight_lbs");

    for row in &rows[1..] {
        if row.iter().all(|c| c.trim().is_empty()) {
            continue;
        }
        let (title, raw_date, ex_name, set_type, weight_kg, reps, rpe) = if format == "strong" {
            let title = get_col(row, &["workout name"]).unwrap_or_else(|| "Imported Workout".to_string());
            let raw_date = get_col(row, &["date"]).unwrap_or_else(|| Utc::now().to_rfc3339());
            let ex_name = match get_col(row, &["exercise name"]) {
                Some(n) => n,
                None => continue,
            };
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
            let weight = get_col(row, &["weight"]).and_then(|v| v.parse::<f64>().ok());
            let reps = get_col(row, &["reps"]).and_then(|v| v.parse::<f64>().ok()).map(|r| r.round() as i64);
            let rpe = get_col(row, &["rpe"]).and_then(|v| v.parse::<f64>().ok());
            (title, raw_date, ex_name, set_type, weight, reps, rpe)
        } else {
            // Hevy CSV format
            let title = get_col(row, &["title"]).unwrap_or_else(|| "Imported Workout".to_string());
            let raw_date = get_col(row, &["start_time"]).unwrap_or_else(|| Utc::now().to_rfc3339());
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
            let weight = if uses_lbs {
                get_col(row, &["weight_lbs"])
                    .and_then(|v| v.parse::<f64>().ok())
                    .map(|lb| round2(lb / 2.20462262185))
            } else {
                get_col(row, &["weight_kg"]).and_then(|v| v.parse::<f64>().ok())
            };
            let reps = get_col(row, &["reps"]).and_then(|v| v.parse::<f64>().ok()).map(|r| r.round() as i64);
            let rpe = get_col(row, &["rpe"]).and_then(|v| v.parse::<f64>().ok());
            (title, raw_date, ex_name, set_type, weight, reps, rpe)
        };

        let start_iso = normalize_csv_timestamp(&raw_date);
        grouped
            .entry((start_iso, title))
            .or_default()
            .push(ParsedSet {
                exercise_name: ex_name,
                set_type,
                weight_kg,
                reps,
                rpe,
            });
    }

    let now = Utc::now().to_rfc3339();
    let tx = conn.transaction()?;

    let mut workouts_imported = 0_usize;
    let mut sets_imported = 0_usize;
    let mut custom_exercises_created = 0_usize;
    let mut affected_exercises: HashSet<String> = HashSet::new();

    for ((started_at, title), sets) in grouped {
        let workout_id = Uuid::now_v7().to_string();
        let bw = resolve_bodyweight_kg(&tx, &started_at)?;

        // Group consecutive or same-exercise sets preserving encounter order
        let mut ex_order: Vec<String> = Vec::new();
        let mut ex_sets: HashMap<String, Vec<ParsedSet>> = HashMap::new();
        for s in sets {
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
             VALUES (?1, NULL, ?2, 'Imported from CSV', 'completed', ?3, ?3, 3600, 0, 0, 0, ?4, ?4)",
            params![workout_id, title, started_at, now],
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
                         (id, workout_exercise_id, set_index, set_type, weight_kg, reps, rpe,
                          effective_weight_kg, e1rm_kg, set_volume_kg, is_completed, completed_at)
                         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, 1, ?11)",
                        params![
                            ws_id,
                            we_id,
                            set_idx as i64,
                            ps.set_type,
                            ps.weight_kg,
                            ps.reps,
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
        sets_imported,
        routines_imported: 0,
        measurements_imported: 0,
        custom_exercises_created,
    })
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
    fn imports_hevy_csv_and_computes_prs() {
        let db = Database::open_in_memory().expect("db init");
        let csv = "\
title,start_time,end_time,description,exercise_title,superset_id,exercise_notes,set_index,set_type,weight_kg,reps,distance_km,duration_seconds,rpe
Push Day,10 Dec 2026, 09:00,10 Dec 2026, 10:00,,Bench Press (Barbell),,,0,normal,80,8,,,8.0
Push Day,10 Dec 2026, 09:00,10 Dec 2026, 10:00,,Bench Press (Barbell),,,1,normal,85,5,,,8.5
";
        // Quote dates containing commas properly as Hevy exports them
        let csv_quoted = "\
title,start_time,end_time,description,exercise_title,superset_id,exercise_notes,set_index,set_type,weight_kg,reps,distance_km,duration_seconds,rpe
Push Day,\"10 Dec 2026, 09:00\",\"10 Dec 2026, 10:00\",,Bench Press (Barbell),,,0,normal,80,8,,,8.0
Push Day,\"10 Dec 2026, 09:00\",\"10 Dec 2026, 10:00\",,Bench Press (Barbell),,,1,normal,85,5,,,8.5
";
        let _ = csv;
        let summary = db
            .with_conn(|conn| import_csv_into_conn(conn, "hevy", csv_quoted, "epley"))
            .expect("hevy csv import should succeed");

        assert_eq!(summary.workouts_imported, 1);
        assert_eq!(summary.sets_imported, 2);
        assert_eq!(summary.custom_exercises_created, 0); // Matched built-in Bench Press (Barbell)

        let pr_count: i64 = db
            .with_conn(|conn| {
                Ok(conn.query_row("SELECT COUNT(*) FROM personal_records", [], |r| r.get(0))?)
            })
            .expect("pr count");
        assert!(pr_count >= 3, "expected PRs to be generated, got {pr_count}");
    }
}
