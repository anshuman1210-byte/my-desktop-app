use std::collections::HashMap;

use chrono::Utc;
use rusqlite::params;
use serde::{Deserialize, Serialize};
use tauri::State;
use uuid::Uuid;

use crate::db::Database;
use crate::error::{AppError, AppResult};

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RoutineFolderDto {
    pub id: String,
    pub name: String,
    pub sort_order: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RoutineSetDto {
    pub id: Option<String>,
    pub set_index: i64,
    pub set_type: String,
    pub target_weight_kg: Option<f64>,
    pub target_reps_min: Option<i64>,
    pub target_reps_max: Option<i64>,
    pub target_duration_s: Option<i64>,
    pub target_distance_m: Option<f64>,
    pub target_rpe: Option<f64>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RoutineExerciseDto {
    pub id: String,
    pub exercise_id: String,
    pub exercise_name: String,
    pub equipment: String,
    pub exercise_type: String,
    pub sort_order: i64,
    pub superset_id: Option<String>,
    pub rest_seconds: Option<i64>,
    pub notes: Option<String>,
    pub sets: Vec<RoutineSetDto>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RoutineSummaryDto {
    pub id: String,
    pub folder_id: Option<String>,
    pub name: String,
    pub notes: Option<String>,
    pub sort_order: i64,
    pub exercise_names: Vec<String>,
    pub total_sets: i64,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RoutineDetailDto {
    pub id: String,
    pub folder_id: Option<String>,
    pub name: String,
    pub notes: Option<String>,
    pub sort_order: i64,
    pub exercises: Vec<RoutineExerciseDto>,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RoutineTreeDto {
    pub folders: Vec<RoutineFolderDto>,
    pub routines: Vec<RoutineSummaryDto>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SaveRoutineExercisePayload {
    pub exercise_id: String,
    pub superset_id: Option<String>,
    pub rest_seconds: Option<i64>,
    pub notes: Option<String>,
    pub sets: Vec<RoutineSetDto>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SaveRoutinePayload {
    pub id: Option<String>,
    pub folder_id: Option<String>,
    pub name: String,
    pub notes: Option<String>,
    pub exercises: Vec<SaveRoutineExercisePayload>,
}

#[tauri::command]
pub fn routine_list_tree(db: State<'_, Database>) -> AppResult<RoutineTreeDto> {
    db.with_conn(|conn| {
        let folders = {
            let mut stmt = conn.prepare(
                "SELECT id, name, sort_order FROM routine_folders ORDER BY sort_order ASC, name COLLATE NOCASE ASC",
            )?;
            let rows = stmt.query_map([], |row| {
                Ok(RoutineFolderDto {
                    id: row.get(0)?,
                    name: row.get(1)?,
                    sort_order: row.get(2)?,
                })
            })?;
            let mut out = Vec::new();
            for r in rows {
                out.push(r?);
            }
            out
        };

        // Preload exercise summaries & set counts per routine
        let mut ex_names_map: HashMap<String, Vec<String>> = HashMap::new();
        let mut set_counts_map: HashMap<String, i64> = HashMap::new();
        {
            let mut stmt = conn.prepare(
                "SELECT re.routine_id, e.name,
                        (SELECT COUNT(*) FROM routine_sets rs WHERE rs.routine_exercise_id = re.id)
                 FROM routine_exercises re
                 JOIN exercises e ON e.id = re.exercise_id
                 ORDER BY re.sort_order ASC",
            )?;
            let rows = stmt.query_map([], |row| {
                Ok((
                    row.get::<_, String>(0)?,
                    row.get::<_, String>(1)?,
                    row.get::<_, i64>(2)?,
                ))
            })?;
            for r in rows {
                let (rid, ename, sc) = r?;
                ex_names_map.entry(rid.clone()).or_default().push(ename);
                *set_counts_map.entry(rid).or_insert(0) += sc;
            }
        }

        let routines = {
            let mut stmt = conn.prepare(
                "SELECT id, folder_id, name, notes, sort_order, updated_at
                 FROM routines
                 WHERE is_archived = 0
                 ORDER BY sort_order ASC, updated_at DESC",
            )?;
            let rows = stmt.query_map([], |row| {
                let id: String = row.get(0)?;
                Ok(RoutineSummaryDto {
                    folder_id: row.get(1)?,
                    name: row.get(2)?,
                    notes: row.get(3)?,
                    sort_order: row.get(4)?,
                    updated_at: row.get(5)?,
                    exercise_names: ex_names_map.remove(&id).unwrap_or_default(),
                    total_sets: *set_counts_map.get(&id).unwrap_or(&0),
                    id,
                })
            })?;
            let mut out = Vec::new();
            for r in rows {
                out.push(r?);
            }
            out
        };

        Ok(RoutineTreeDto { folders, routines })
    })
}

#[tauri::command]
pub fn routine_get(db: State<'_, Database>, routine_id: String) -> AppResult<RoutineDetailDto> {
    db.with_conn(|conn| {
        let (id, folder_id, name, notes, sort_order, updated_at): (
            String,
            Option<String>,
            String,
            Option<String>,
            i64,
            String,
        ) = conn
            .query_row(
                "SELECT id, folder_id, name, notes, sort_order, updated_at
                 FROM routines WHERE id = ?1",
                params![routine_id],
                |row| {
                    Ok((
                        row.get(0)?,
                        row.get(1)?,
                        row.get(2)?,
                        row.get(3)?,
                        row.get(4)?,
                        row.get(5)?,
                    ))
                },
            )
            .map_err(|_| AppError::NotFound(format!("Routine {routine_id} not found")))?;

        let mut ex_stmt = conn.prepare(
            "SELECT re.id, re.exercise_id, e.name, e.equipment, e.exercise_type,
                    re.sort_order, re.superset_id, re.rest_seconds, re.notes
             FROM routine_exercises re
             JOIN exercises e ON e.id = re.exercise_id
             WHERE re.routine_id = ?1
             ORDER BY re.sort_order ASC",
        )?;

        let ex_rows = ex_stmt.query_map(params![id], |row| {
            Ok(RoutineExerciseDto {
                id: row.get(0)?,
                exercise_id: row.get(1)?,
                exercise_name: row.get(2)?,
                equipment: row.get(3)?,
                exercise_type: row.get(4)?,
                sort_order: row.get(5)?,
                superset_id: row.get(6)?,
                rest_seconds: row.get(7)?,
                notes: row.get(8)?,
                sets: Vec::new(),
            })
        })?;

        let mut exercises = Vec::new();
        for ex in ex_rows {
            exercises.push(ex?);
        }

        let mut set_stmt = conn.prepare(
            "SELECT id, set_index, set_type, target_weight_kg, target_reps_min,
                    target_reps_max, target_duration_s, target_distance_m, target_rpe
             FROM routine_sets
             WHERE routine_exercise_id = ?1
             ORDER BY set_index ASC",
        )?;

        for ex in &mut exercises {
            let s_rows = set_stmt.query_map(params![ex.id], |row| {
                Ok(RoutineSetDto {
                    id: Some(row.get(0)?),
                    set_index: row.get(1)?,
                    set_type: row.get(2)?,
                    target_weight_kg: row.get(3)?,
                    target_reps_min: row.get(4)?,
                    target_reps_max: row.get(5)?,
                    target_duration_s: row.get(6)?,
                    target_distance_m: row.get(7)?,
                    target_rpe: row.get(8)?,
                })
            })?;
            for s in s_rows {
                ex.sets.push(s?);
            }
        }

        Ok(RoutineDetailDto {
            id,
            folder_id,
            name,
            notes,
            sort_order,
            exercises,
            updated_at,
        })
    })
}

#[tauri::command]
pub fn routine_folder_upsert(
    db: State<'_, Database>,
    id: Option<String>,
    name: String,
) -> AppResult<RoutineFolderDto> {
    let trimmed = name.trim().to_string();
    if trimmed.is_empty() || trimmed.chars().count() > 80 {
        return Err(AppError::Validation(
            "Folder name must be between 1 and 80 characters".to_string(),
        ));
    }
    let now = Utc::now().to_rfc3339();

    db.with_conn(|conn| {
        if let Some(existing_id) = id {
            conn.execute(
                "UPDATE routine_folders SET name = ?1, updated_at = ?2 WHERE id = ?3",
                params![trimmed, now, existing_id],
            )?;
            let sort_order: i64 = conn.query_row(
                "SELECT sort_order FROM routine_folders WHERE id = ?1",
                params![existing_id],
                |r| r.get(0),
            )?;
            Ok(RoutineFolderDto {
                id: existing_id,
                name: trimmed,
                sort_order,
            })
        } else {
            let new_id = Uuid::now_v7().to_string();
            let next_order: i64 = conn.query_row(
                "SELECT COALESCE(MAX(sort_order), -1) + 1 FROM routine_folders",
                [],
                |r| r.get(0),
            )?;
            conn.execute(
                "INSERT INTO routine_folders (id, name, sort_order, created_at, updated_at)
                 VALUES (?1, ?2, ?3, ?4, ?4)",
                params![new_id, trimmed, next_order, now],
            )?;
            Ok(RoutineFolderDto {
                id: new_id,
                name: trimmed,
                sort_order: next_order,
            })
        }
    })
}

#[tauri::command]
pub fn routine_folder_delete(db: State<'_, Database>, id: String) -> AppResult<()> {
    db.with_conn(|conn| {
        conn.execute("DELETE FROM routine_folders WHERE id = ?1", params![id])?;
        crate::commands::sync::record_tombstone(conn, "routine_folder", &id)?;
        Ok(())
    })
}

#[tauri::command]
pub fn routine_save(
    db: State<'_, Database>,
    payload: SaveRoutinePayload,
) -> AppResult<RoutineDetailDto> {
    let name = payload.name.trim().to_string();
    if name.is_empty() || name.chars().count() > 100 {
        return Err(AppError::Validation(
            "Routine name must be between 1 and 100 characters".to_string(),
        ));
    }
    if let Some(ref notes) = payload.notes {
        if notes.chars().count() > 2000 {
            return Err(AppError::Validation(
                "Routine notes cannot exceed 2000 characters".to_string(),
            ));
        }
    }
    if payload.exercises.len() > 100 {
        return Err(AppError::Validation(
            "Routine cannot contain more than 100 exercises".to_string(),
        ));
    }
    let now = Utc::now().to_rfc3339();
    let routine_id = payload.id.unwrap_or_else(|| Uuid::now_v7().to_string());

    db.with_conn(|conn| {
        let tx = conn.transaction()?;

        let exists: i64 = tx.query_row(
            "SELECT COUNT(1) FROM routines WHERE id = ?1",
            params![routine_id],
            |r| r.get(0),
        )?;

        if exists > 0 {
            tx.execute(
                "UPDATE routines SET folder_id = ?1, name = ?2, notes = ?3, updated_at = ?4
                 WHERE id = ?5",
                params![payload.folder_id, name, payload.notes, now, routine_id],
            )?;
            tx.execute(
                "DELETE FROM routine_exercises WHERE routine_id = ?1",
                params![routine_id],
            )?;
        } else {
            let next_order: i64 = tx.query_row(
                "SELECT COALESCE(MAX(sort_order), -1) + 1 FROM routines",
                [],
                |r| r.get(0),
            )?;
            tx.execute(
                "INSERT INTO routines (id, folder_id, name, notes, sort_order, is_archived, created_at, updated_at)
                 VALUES (?1, ?2, ?3, ?4, ?5, 0, ?6, ?6)",
                params![routine_id, payload.folder_id, name, payload.notes, next_order, now],
            )?;
        }

        for (ex_idx, ex) in payload.exercises.iter().enumerate() {
            let re_id = Uuid::now_v7().to_string();
            tx.execute(
                "INSERT INTO routine_exercises (id, routine_id, exercise_id, sort_order, superset_id, rest_seconds, notes)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
                params![
                    re_id,
                    routine_id,
                    ex.exercise_id,
                    ex_idx as i64,
                    ex.superset_id,
                    ex.rest_seconds,
                    ex.notes
                ],
            )?;

            for (set_idx, s) in ex.sets.iter().enumerate() {
                let rs_id = Uuid::now_v7().to_string();
                tx.execute(
                    "INSERT INTO routine_sets
                     (id, routine_exercise_id, set_index, set_type, target_weight_kg,
                      target_reps_min, target_reps_max, target_duration_s, target_distance_m, target_rpe)
                     VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)",
                    params![
                        rs_id,
                        re_id,
                        set_idx as i64,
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

        tx.commit()?;
        Ok(())
    })?;

    routine_get(db, routine_id)
}

#[tauri::command]
pub fn routine_duplicate(
    db: State<'_, Database>,
    routine_id: String,
) -> AppResult<RoutineDetailDto> {
    let now = Utc::now().to_rfc3339();
    let new_routine_id = Uuid::now_v7().to_string();

    db.with_conn(|conn| {
        let tx = conn.transaction()?;

        let (folder_id, name, notes): (Option<String>, String, Option<String>) = tx
            .query_row(
                "SELECT folder_id, name, notes FROM routines WHERE id = ?1",
                params![routine_id],
                |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
            )
            .map_err(|_| AppError::NotFound(format!("Routine {routine_id} not found")))?;

        let copy_name = format!("{name} (Copy)");
        let next_order: i64 = tx.query_row(
            "SELECT COALESCE(MAX(sort_order), -1) + 1 FROM routines",
            [],
            |r| r.get(0),
        )?;

        tx.execute(
            "INSERT INTO routines (id, folder_id, name, notes, sort_order, is_archived, created_at, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5, 0, ?6, ?6)",
            params![new_routine_id, folder_id, copy_name, notes, next_order, now],
        )?;

        let src_exercises: Vec<(String, String, i64, Option<String>, Option<i64>, Option<String>)> = {
            let mut stmt = tx.prepare(
                "SELECT id, exercise_id, sort_order, superset_id, rest_seconds, notes
                 FROM routine_exercises WHERE routine_id = ?1 ORDER BY sort_order ASC",
            )?;
            let rows = stmt.query_map(params![routine_id], |r| {
                Ok((
                    r.get(0)?,
                    r.get(1)?,
                    r.get(2)?,
                    r.get(3)?,
                    r.get(4)?,
                    r.get(5)?,
                ))
            })?;
            let mut out = Vec::new();
            for r in rows {
                out.push(r?);
            }
            out
        };

        let mut ss_remap: HashMap<String, String> = HashMap::new();
        for (src_re_id, ex_id, sort_order, ss_id, rest_sec, ex_notes) in src_exercises {
            let new_ss = ss_id.map(|tok| {
                ss_remap
                    .entry(tok)
                    .or_insert_with(|| Uuid::now_v7().to_string())
                    .clone()
            });
            let new_re_id = Uuid::now_v7().to_string();
            tx.execute(
                "INSERT INTO routine_exercises (id, routine_id, exercise_id, sort_order, superset_id, rest_seconds, notes)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
                params![
                    new_re_id,
                    new_routine_id,
                    ex_id,
                    sort_order,
                    new_ss,
                    rest_sec,
                    ex_notes
                ],
            )?;

            let src_sets: Vec<(
                i64,
                String,
                Option<f64>,
                Option<i64>,
                Option<i64>,
                Option<i64>,
                Option<f64>,
                Option<f64>,
            )> = {
                let mut stmt = tx.prepare(
                    "SELECT set_index, set_type, target_weight_kg, target_reps_min,
                            target_reps_max, target_duration_s, target_distance_m, target_rpe
                     FROM routine_sets WHERE routine_exercise_id = ?1 ORDER BY set_index ASC",
                )?;
                let rows = stmt.query_map(params![src_re_id], |r| {
                    Ok((
                        r.get(0)?,
                        r.get(1)?,
                        r.get(2)?,
                        r.get(3)?,
                        r.get(4)?,
                        r.get(5)?,
                        r.get(6)?,
                        r.get(7)?,
                    ))
                })?;
                let mut out = Vec::new();
                for r in rows {
                    out.push(r?);
                }
                out
            };

            for (s_idx, s_type, w, r_min, r_max, dur, dist, rpe) in src_sets {
                let new_rs_id = Uuid::now_v7().to_string();
                tx.execute(
                    "INSERT INTO routine_sets
                     (id, routine_exercise_id, set_index, set_type, target_weight_kg,
                      target_reps_min, target_reps_max, target_duration_s, target_distance_m, target_rpe)
                     VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)",
                    params![
                        new_rs_id, new_re_id, s_idx, s_type, w, r_min, r_max, dur, dist, rpe
                    ],
                )?;
            }
        }

        tx.commit()?;
        Ok(())
    })?;

    routine_get(db, new_routine_id)
}

#[tauri::command]
pub fn routine_delete(db: State<'_, Database>, id: String) -> AppResult<()> {
    db.with_conn(|conn| {
        conn.execute("DELETE FROM routines WHERE id = ?1", params![id])?;
        crate::commands::sync::record_tombstone(conn, "routine", &id)?;
        Ok(())
    })
}
