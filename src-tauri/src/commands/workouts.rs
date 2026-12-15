use std::collections::{HashMap, HashSet};

use chrono::{DateTime, Duration, Utc};
use rusqlite::{Connection, OptionalExtension, params};
use serde::{Deserialize, Serialize};
use tauri::State;
use uuid::Uuid;

use crate::db::Database;
use crate::domain::overload_coach::{
    OverloadInput, OverloadRecommendationDto, RecentExerciseSession, SessionSetSummary,
    evaluate_overload,
};
use crate::domain::pr_engine::{
    calculate_e1rm, recalculate_prs_for_exercises, resolve_bodyweight_kg,
    resolve_effective_weight_kg, round2,
};
use crate::error::{AppError, AppResult};
use crate::io::settings::SettingsStore;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GhostSetDto {
    pub weight_kg: Option<f64>,
    pub reps: Option<i64>,
    pub duration_seconds: Option<i64>,
    pub distance_meters: Option<f64>,
    pub rpe: Option<f64>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WorkoutSetDto {
    pub id: String,
    pub workout_exercise_id: String,
    pub set_index: i64,
    pub set_type: String,
    pub weight_kg: Option<f64>,
    pub reps: Option<i64>,
    pub duration_seconds: Option<i64>,
    pub distance_meters: Option<f64>,
    pub rpe: Option<f64>,
    pub rir: Option<i64>,
    pub e1rm_kg: Option<f64>,
    pub set_volume_kg: Option<f64>,
    pub is_completed: bool,
    pub previous: Option<GhostSetDto>,
    pub target_reps_min: Option<i64>,
    pub target_reps_max: Option<i64>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WorkoutExerciseDto {
    pub id: String,
    pub exercise_id: String,
    pub exercise_name: String,
    pub equipment: String,
    pub exercise_type: String,
    pub weight_unit_override: Option<String>,
    pub sort_order: i64,
    pub superset_id: Option<String>,
    pub rest_seconds: Option<i64>,
    pub notes: Option<String>,
    pub best_weight_kg: Option<f64>,
    pub best_e1rm_kg: Option<f64>,
    pub sets: Vec<WorkoutSetDto>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WorkoutDetailDto {
    pub id: String,
    pub routine_id: Option<String>,
    pub title: String,
    pub notes: Option<String>,
    pub status: String,
    pub started_at: String,
    pub ended_at: Option<String>,
    pub duration_seconds: Option<i64>,
    pub total_volume_kg: f64,
    pub total_working_sets: i64,
    pub total_reps: i64,
    pub exercises: Vec<WorkoutExerciseDto>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AchievedPrDto {
    pub id: String,
    pub exercise_id: String,
    pub exercise_name: String,
    pub record_type: String,
    pub value: f64,
    pub previous_value: Option<f64>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WorkoutFinishSummaryDto {
    pub workout: WorkoutDetailDto,
    pub achieved_prs: Vec<AchievedPrDto>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WorkoutHistoryBestSetDto {
    pub exercise_name: String,
    pub set_count: i64,
    pub best_weight_kg: Option<f64>,
    pub best_reps: Option<i64>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WorkoutHistoryItemDto {
    pub id: String,
    pub title: String,
    pub notes: Option<String>,
    pub started_at: String,
    pub duration_seconds: i64,
    pub total_volume_kg: f64,
    pub total_working_sets: i64,
    pub total_reps: i64,
    pub pr_count: i64,
    pub exercises: Vec<String>,
    pub best_sets: Vec<WorkoutHistoryBestSetDto>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpsertWorkoutSetPayload {
    pub set_id: String,
    pub set_type: String,
    pub weight_kg: Option<f64>,
    pub reps: Option<i64>,
    pub duration_seconds: Option<i64>,
    pub distance_meters: Option<f64>,
    pub rpe: Option<f64>,
    pub is_completed: bool,
}

fn load_workout_detail(conn: &Connection, workout_id: &str) -> AppResult<WorkoutDetailDto> {
    load_workout_detail_with_opts(conn, workout_id, false)
}

fn load_workout_detail_with_opts(
    conn: &Connection,
    workout_id: &str,
    prefer_routine_previous: bool,
) -> AppResult<WorkoutDetailDto> {
    let (
        id,
        routine_id,
        title,
        notes,
        status,
        started_at,
        ended_at,
        duration_seconds,
        total_volume_kg,
        total_working_sets,
        total_reps,
    ): (
        String,
        Option<String>,
        String,
        Option<String>,
        String,
        String,
        Option<String>,
        Option<i64>,
        f64,
        i64,
        i64,
    ) = conn
        .query_row(
            "SELECT id, routine_id, title, notes, status, started_at, ended_at,
                    duration_seconds, total_volume_kg, total_working_sets, total_reps
             FROM workouts WHERE id = ?1",
            params![workout_id],
            |row| {
                Ok((
                    row.get(0)?,
                    row.get(1)?,
                    row.get(2)?,
                    row.get(3)?,
                    row.get(4)?,
                    row.get(5)?,
                    row.get(6)?,
                    row.get(7)?,
                    row.get(8)?,
                    row.get(9)?,
                    row.get(10)?,
                ))
            },
        )
        .map_err(|_| AppError::NotFound(format!("Workout {workout_id} not found")))?;

    let mut ex_stmt = conn.prepare(
        "SELECT we.id, we.exercise_id, e.name, e.equipment, e.exercise_type, e.weight_unit_override,
                we.sort_order, we.superset_id, we.rest_seconds, we.notes
         FROM workout_exercises we
         JOIN exercises e ON e.id = we.exercise_id
         WHERE we.workout_id = ?1
         ORDER BY we.sort_order ASC",
    )?;

    let ex_rows = ex_stmt.query_map(params![id], |row| {
        Ok(WorkoutExerciseDto {
            id: row.get(0)?,
            exercise_id: row.get(1)?,
            exercise_name: row.get(2)?,
            equipment: row.get(3)?,
            exercise_type: row.get(4)?,
            weight_unit_override: row.get(5)?,
            sort_order: row.get(6)?,
            superset_id: row.get(7)?,
            rest_seconds: row.get(8)?,
            notes: row.get(9)?,
            best_weight_kg: None,
            best_e1rm_kg: None,
            sets: Vec::new(),
        })
    })?;

    let mut exercises = Vec::new();
    for ex in ex_rows {
        exercises.push(ex?);
    }

    if !exercises.is_empty() {
        // 1. Batched historical PR baselines (excluding current workout)
        let mut pr_baselines: HashMap<String, (Option<f64>, Option<f64>)> = HashMap::new();
        {
            let mut pr_stmt = conn.prepare(
                "SELECT we.exercise_id,
                        MAX(ws.effective_weight_kg),
                        MAX(CASE WHEN COALESCE(ws.reps, 0) <= 15 THEN ws.e1rm_kg ELSE NULL END)
                 FROM workout_sets ws
                 JOIN workout_exercises we ON ws.workout_exercise_id = we.id
                 JOIN workouts w ON we.workout_id = w.id
                 WHERE we.exercise_id IN (
                     SELECT DISTINCT exercise_id FROM workout_exercises WHERE workout_id = ?1
                 )
                   AND w.status = 'completed'
                   AND w.id != ?1
                   AND ws.is_completed = 1
                   AND ws.set_type != 'warmup'
                 GROUP BY we.exercise_id",
            )?;
            let rows = pr_stmt.query_map(params![id], |r| {
                Ok((
                    r.get::<_, String>(0)?,
                    r.get::<_, Option<f64>>(1)?,
                    r.get::<_, Option<f64>>(2)?,
                ))
            })?;
            for r in rows {
                let (ex_id, bw, be1rm) = r?;
                pr_baselines.insert(ex_id, (bw, be1rm));
            }
        }

        // 2. Batched ghost sets for all exercises in this workout
        // When `prefer_routine_previous` is enabled and workout was launched from a routine,
        // prefer the latest completed session of that same routine, falling back to overall history.
        let mut ghosts_by_ex: HashMap<String, HashMap<i64, GhostSetDto>> = HashMap::new();
        if prefer_routine_previous {
            if let Some(ref rid) = routine_id {
                let mut rg_stmt = conn.prepare(
                    "WITH latest_we AS (
                         SELECT we.exercise_id, we.id AS we_id,
                                ROW_NUMBER() OVER (PARTITION BY we.exercise_id ORDER BY w.started_at DESC) AS rn
                         FROM workout_exercises we
                         JOIN workouts w ON w.id = we.workout_id
                         WHERE we.exercise_id IN (
                             SELECT DISTINCT exercise_id FROM workout_exercises WHERE workout_id = ?1
                         )
                           AND w.status = 'completed'
                           AND w.routine_id = ?2
                           AND w.id != ?1
                     )
                     SELECT lw.exercise_id, ws.set_index, ws.weight_kg, ws.reps,
                            ws.duration_seconds, ws.distance_meters, ws.rpe
                     FROM latest_we lw
                     JOIN workout_sets ws ON ws.workout_exercise_id = lw.we_id
                     WHERE lw.rn = 1 AND ws.is_completed = 1
                     ORDER BY ws.set_index ASC",
                )?;
                let rows = rg_stmt.query_map(params![id, rid], |r| {
                    Ok((
                        r.get::<_, String>(0)?,
                        r.get::<_, i64>(1)?,
                        GhostSetDto {
                            weight_kg: r.get(2)?,
                            reps: r.get(3)?,
                            duration_seconds: r.get(4)?,
                            distance_meters: r.get(5)?,
                            rpe: r.get(6)?,
                        },
                    ))
                })?;
                for r in rows {
                    let (ex_id, set_idx, ghost) = r?;
                    ghosts_by_ex.entry(ex_id).or_default().insert(set_idx, ghost);
                }
            }
        }
        {
            let mut g_stmt = conn.prepare(
                "WITH latest_we AS (
                     SELECT we.exercise_id, we.id AS we_id,
                            ROW_NUMBER() OVER (PARTITION BY we.exercise_id ORDER BY w.started_at DESC) AS rn
                     FROM workout_exercises we
                     JOIN workouts w ON w.id = we.workout_id
                     WHERE we.exercise_id IN (
                         SELECT DISTINCT exercise_id FROM workout_exercises WHERE workout_id = ?1
                     )
                       AND w.status = 'completed'
                       AND w.id != ?1
                 )
                 SELECT lw.exercise_id, ws.set_index, ws.weight_kg, ws.reps,
                        ws.duration_seconds, ws.distance_meters, ws.rpe
                 FROM latest_we lw
                 JOIN workout_sets ws ON ws.workout_exercise_id = lw.we_id
                 WHERE lw.rn = 1 AND ws.is_completed = 1
                 ORDER BY ws.set_index ASC",
            )?;
            let rows = g_stmt.query_map(params![id], |r| {
                Ok((
                    r.get::<_, String>(0)?,
                    r.get::<_, i64>(1)?,
                    GhostSetDto {
                        weight_kg: r.get(2)?,
                        reps: r.get(3)?,
                        duration_seconds: r.get(4)?,
                        distance_meters: r.get(5)?,
                        rpe: r.get(6)?,
                    },
                ))
            })?;
            for r in rows {
                let (ex_id, set_idx, ghost) = r?;
                let entry = ghosts_by_ex.entry(ex_id).or_default();
                entry.entry(set_idx).or_insert(ghost);
            }
        }

        // 2b. Routine rep-range targets when launched from a routine
        let mut targets_by_ex: HashMap<String, HashMap<i64, (Option<i64>, Option<i64>)>> =
            HashMap::new();
        if let Some(ref rid) = routine_id {
            let mut t_stmt = conn.prepare(
                "SELECT re.exercise_id, rs.set_index, rs.target_reps_min, rs.target_reps_max
                 FROM routine_sets rs
                 JOIN routine_exercises re ON re.id = rs.routine_exercise_id
                 WHERE re.routine_id = ?1
                 ORDER BY re.sort_order ASC, rs.set_index ASC",
            )?;
            let rows = t_stmt.query_map(params![rid], |r| {
                Ok((
                    r.get::<_, String>(0)?,
                    r.get::<_, i64>(1)?,
                    r.get::<_, Option<i64>>(2)?,
                    r.get::<_, Option<i64>>(3)?,
                ))
            })?;
            for r in rows {
                let (ex_id, set_idx, rmin, rmax) = r?;
                targets_by_ex
                    .entry(ex_id)
                    .or_default()
                    .entry(set_idx)
                    .or_insert((rmin, rmax));
            }
        }

        // 3. Batched sets for all exercises in this workout
        let mut sets_by_we: HashMap<String, Vec<WorkoutSetDto>> = HashMap::new();
        {
            let mut set_stmt = conn.prepare(
                "SELECT ws.id, ws.workout_exercise_id, we.exercise_id, ws.set_index, ws.set_type,
                        ws.weight_kg, ws.reps, ws.duration_seconds, ws.distance_meters,
                        ws.rpe, ws.rir, ws.e1rm_kg, ws.set_volume_kg, ws.is_completed
                 FROM workout_sets ws
                 JOIN workout_exercises we ON ws.workout_exercise_id = we.id
                 WHERE we.workout_id = ?1
                 ORDER BY we.sort_order ASC, ws.set_index ASC",
            )?;
            let s_rows = set_stmt.query_map(params![id], |row| {
                let we_id: String = row.get(1)?;
                let ex_id: String = row.get(2)?;
                let set_index: i64 = row.get(3)?;
                let previous = ghosts_by_ex
                    .get(&ex_id)
                    .and_then(|m| m.get(&set_index))
                    .cloned();
                let (target_reps_min, target_reps_max) = targets_by_ex
                    .get(&ex_id)
                    .and_then(|m| m.get(&set_index))
                    .copied()
                    .unwrap_or((None, None));
                Ok((
                    we_id.clone(),
                    WorkoutSetDto {
                        id: row.get(0)?,
                        workout_exercise_id: we_id,
                        set_index,
                        set_type: row.get(4)?,
                        weight_kg: row.get(5)?,
                        reps: row.get(6)?,
                        duration_seconds: row.get(7)?,
                        distance_meters: row.get(8)?,
                        rpe: row.get(9)?,
                        rir: row.get(10)?,
                        e1rm_kg: row.get(11)?,
                        set_volume_kg: row.get(12)?,
                        is_completed: row.get::<_, i64>(13)? != 0,
                        previous,
                        target_reps_min,
                        target_reps_max,
                    },
                ))
            })?;
            for s in s_rows {
                let (we_id, dto) = s?;
                sets_by_we.entry(we_id).or_default().push(dto);
            }
        }

        for ex in &mut exercises {
            if let Some(&(bw, be1rm)) = pr_baselines.get(&ex.exercise_id) {
                ex.best_weight_kg = bw;
                ex.best_e1rm_kg = be1rm;
            }
            if let Some(sets) = sets_by_we.remove(&ex.id) {
                ex.sets = sets;
            }
        }
    }

    Ok(WorkoutDetailDto {
        id,
        routine_id,
        title,
        notes,
        status,
        started_at,
        ended_at,
        duration_seconds,
        total_volume_kg,
        total_working_sets,
        total_reps,
        exercises,
    })
}

fn refresh_completed_workout_if_needed(
    tx: &rusqlite::Transaction<'_>,
    workout_id: &str,
    extra_exercises: Option<&HashSet<String>>,
) -> AppResult<()> {
    let status: Option<String> = tx
        .query_row(
            "SELECT status FROM workouts WHERE id = ?1",
            params![workout_id],
            |r| r.get(0),
        )
        .optional()?;

    if status.as_deref() != Some("completed") {
        return Ok(());
    }

    let now = Utc::now().to_rfc3339();
    let (total_volume_kg, total_working_sets, total_reps): (f64, i64, i64) = tx.query_row(
        "SELECT COALESCE(SUM(CASE WHEN ws.set_type != 'warmup' THEN COALESCE(ws.set_volume_kg, 0) ELSE 0 END), 0),
                COALESCE(SUM(CASE WHEN ws.set_type != 'warmup' THEN 1 ELSE 0 END), 0),
                COALESCE(SUM(CASE WHEN ws.set_type != 'warmup' THEN COALESCE(ws.reps, 0) ELSE 0 END), 0)
         FROM workout_sets ws
         JOIN workout_exercises we ON ws.workout_exercise_id = we.id
         WHERE we.workout_id = ?1 AND ws.is_completed = 1",
        params![workout_id],
        |r| Ok((round2(r.get(0)?), r.get(1)?, r.get(2)?)),
    )?;

    tx.execute(
        "UPDATE workouts
         SET total_volume_kg = ?1,
             total_working_sets = ?2,
             total_reps = ?3,
             updated_at = ?4
         WHERE id = ?5",
        params![total_volume_kg, total_working_sets, total_reps, now, workout_id],
    )?;

    let mut affected: HashSet<String> = {
        let mut stmt = tx.prepare(
            "SELECT DISTINCT exercise_id FROM workout_exercises WHERE workout_id = ?1",
        )?;
        let rows = stmt.query_map(params![workout_id], |r| r.get(0))?;
        let mut set = HashSet::new();
        for r in rows {
            set.insert(r?);
        }
        set
    };
    if let Some(extra) = extra_exercises {
        for id in extra {
            affected.insert(id.clone());
        }
    }

    recalculate_prs_for_exercises(tx, &affected)?;
    Ok(())
}

#[tauri::command]
pub fn workout_get(
    db: State<'_, Database>,
    settings_store: State<'_, SettingsStore>,
    workout_id: String,
) -> AppResult<WorkoutDetailDto> {
    let prefer_routine = settings_store
        .get()
        .map(|s| s.logger.previous_set_mode == "routine")
        .unwrap_or(false);
    db.with_conn(|conn| load_workout_detail_with_opts(conn, &workout_id, prefer_routine))
}

#[tauri::command]
pub fn workout_get_active(
    db: State<'_, Database>,
    settings_store: State<'_, SettingsStore>,
) -> AppResult<Option<WorkoutDetailDto>> {
    let prefer_routine = settings_store
        .get()
        .map(|s| s.logger.previous_set_mode == "routine")
        .unwrap_or(false);
    db.with_conn(|conn| {
        let active_id: Option<String> = conn
            .query_row(
                "SELECT id FROM workouts WHERE status = 'in_progress' ORDER BY started_at DESC LIMIT 1",
                [],
                |row| row.get(0),
            )
            .optional()?;

        match active_id {
            Some(id) => Ok(Some(load_workout_detail_with_opts(
                conn,
                &id,
                prefer_routine,
            )?)),
            None => Ok(None),
        }
    })
}

#[tauri::command]
pub fn workout_start(
    db: State<'_, Database>,
    routine_id: Option<String>,
    title: Option<String>,
    deload: Option<bool>,
) -> AppResult<WorkoutDetailDto> {
    let now = Utc::now().to_rfc3339();
    let is_deload = deload.unwrap_or(false);

    db.with_conn(|conn| {
        // Return existing active workout if one is already in progress
        if let Some(existing_id) = conn
            .query_row(
                "SELECT id FROM workouts WHERE status = 'in_progress' ORDER BY started_at DESC LIMIT 1",
                [],
                |row| row.get::<_, String>(0),
            )
            .optional()?
        {
            return load_workout_detail(conn, &existing_id);
        }

        let workout_id = Uuid::now_v7().to_string();
        let tx = conn.transaction()?;

        let mut resolved_title = if let Some(ref rid) = routine_id {
            let r_name: String = tx
                .query_row("SELECT name FROM routines WHERE id = ?1", params![rid], |r| {
                    r.get(0)
                })
                .map_err(|_| AppError::NotFound(format!("Routine {rid} not found")))?;
            title.filter(|t| !t.trim().is_empty()).unwrap_or(r_name)
        } else {
            title
                .filter(|t| !t.trim().is_empty())
                .unwrap_or_else(|| "Evening Workout".to_string())
        };
        if is_deload && !resolved_title.to_lowercase().contains("deload") {
            resolved_title = format!("{resolved_title} (Deload)");
        }

        tx.execute(
            "INSERT INTO workouts
             (id, routine_id, title, notes, status, started_at, ended_at, duration_seconds,
              total_volume_kg, total_working_sets, total_reps, created_at, updated_at)
             VALUES (?1, ?2, ?3, NULL, 'in_progress', ?4, NULL, NULL, 0, 0, 0, ?4, ?4)",
            params![workout_id, routine_id, resolved_title, now],
        )?;

        if let Some(ref rid) = routine_id {
            struct RoutEx {
                id: String,
                exercise_id: String,
                sort_order: i64,
                superset_id: Option<String>,
                rest_seconds: Option<i64>,
                notes: Option<String>,
            }
            let r_exercises: Vec<RoutEx> = {
                let mut stmt = tx.prepare(
                    "SELECT id, exercise_id, sort_order, superset_id, rest_seconds, notes
                     FROM routine_exercises WHERE routine_id = ?1 ORDER BY sort_order ASC",
                )?;
                let rows = stmt.query_map(params![rid], |row| {
                    Ok(RoutEx {
                        id: row.get(0)?,
                        exercise_id: row.get(1)?,
                        sort_order: row.get(2)?,
                        superset_id: row.get(3)?,
                        rest_seconds: row.get(4)?,
                        notes: row.get(5)?,
                    })
                })?;
                let mut out = Vec::new();
                for r in rows {
                    out.push(r?);
                }
                out
            };

            for rex in r_exercises {
                let we_id = Uuid::now_v7().to_string();
                tx.execute(
                    "INSERT INTO workout_exercises
                     (id, workout_id, exercise_id, sort_order, superset_id, rest_seconds, notes)
                     VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
                    params![
                        we_id,
                        workout_id,
                        rex.exercise_id,
                        rex.sort_order,
                        rex.superset_id,
                        rex.rest_seconds,
                        rex.notes
                    ],
                )?;

                struct RoutSet {
                    set_type: String,
                    target_weight_kg: Option<f64>,
                    target_reps_min: Option<i64>,
                    target_duration_s: Option<i64>,
                    target_distance_m: Option<f64>,
                    target_rpe: Option<f64>,
                }
                let r_sets: Vec<RoutSet> = {
                    let mut stmt = tx.prepare(
                        "SELECT set_type, target_weight_kg, target_reps_min, target_duration_s, target_distance_m, target_rpe
                         FROM routine_sets WHERE routine_exercise_id = ?1 ORDER BY set_index ASC",
                    )?;
                    let rows = stmt.query_map(params![rex.id], |row| {
                        Ok(RoutSet {
                            set_type: row.get(0)?,
                            target_weight_kg: row.get(1)?,
                            target_reps_min: row.get(2)?,
                            target_duration_s: row.get(3)?,
                            target_distance_m: row.get(4)?,
                            target_rpe: row.get(5)?,
                        })
                    })?;
                    let mut out = Vec::new();
                    for r in rows {
                        out.push(r?);
                    }
                    out
                };

                let working_count = r_sets.iter().filter(|s| s.set_type != "warmup").count();
                let drop_last_working = is_deload && working_count >= 3;
                let mut seen_working = 0usize;

                // When launching a deload without preset target weights, look up the exercise's
                // most recent completed working weight so we can auto-fill 75% deload load.
                let last_weight_kg: Option<f64> = if is_deload {
                    tx.query_row(
                        "SELECT ws.weight_kg
                         FROM workout_sets ws
                         JOIN workout_exercises we ON we.id = ws.workout_exercise_id
                         JOIN workouts w ON w.id = we.workout_id
                         WHERE we.exercise_id = ?1
                           AND w.status = 'completed'
                           AND ws.is_completed = 1
                           AND ws.set_type != 'warmup'
                           AND ws.weight_kg IS NOT NULL
                           AND ws.weight_kg > 0
                         ORDER BY w.started_at DESC, ws.weight_kg DESC
                         LIMIT 1",
                        params![rex.exercise_id],
                        |r| r.get(0),
                    )
                    .optional()?
                } else {
                    None
                };

                let mut next_set_index = 0_i64;
                for rs in r_sets {
                    let is_working = rs.set_type != "warmup";
                    if is_working {
                        seen_working += 1;
                        if drop_last_working && seen_working == working_count {
                            continue;
                        }
                    }

                    let resolved_weight = if is_deload && is_working {
                        let base = rs.target_weight_kg.or(last_weight_kg);
                        base.map(|w| ((w * 0.75) / 2.5).round() * 2.5)
                            .filter(|&w| w > 0.0)
                    } else {
                        rs.target_weight_kg
                    };

                    let resolved_rpe = if is_deload && is_working {
                        Some(6.5)
                    } else {
                        rs.target_rpe
                    };

                    let ws_id = Uuid::now_v7().to_string();
                    tx.execute(
                        "INSERT INTO workout_sets
                         (id, workout_exercise_id, set_index, set_type, weight_kg, reps, duration_seconds, distance_meters, rpe, is_completed)
                         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, 0)",
                        params![
                            ws_id,
                            we_id,
                            next_set_index,
                            rs.set_type,
                            resolved_weight,
                            rs.target_reps_min,
                            rs.target_duration_s,
                            rs.target_distance_m,
                            resolved_rpe
                        ],
                    )?;
                    next_set_index += 1;
                }
            }
        }

        tx.commit()?;
        load_workout_detail(conn, &workout_id)
    })
}

#[tauri::command]
pub fn workout_update_meta(
    db: State<'_, Database>,
    workout_id: String,
    title: String,
    notes: Option<String>,
) -> AppResult<()> {
    let trimmed = title.trim().to_string();
    if trimmed.is_empty() || trimmed.chars().count() > 120 {
        return Err(AppError::Validation(
            "Workout title must be between 1 and 120 characters".to_string(),
        ));
    }
    if let Some(ref n) = notes {
        if n.chars().count() > 4000 {
            return Err(AppError::Validation(
                "Workout notes cannot exceed 4000 characters".to_string(),
            ));
        }
    }
    let now = Utc::now().to_rfc3339();
    db.with_conn(|conn| {
        conn.execute(
            "UPDATE workouts SET title = ?1, notes = ?2, updated_at = ?3 WHERE id = ?4",
            params![trimmed, notes, now, workout_id],
        )?;
        Ok(())
    })
}

#[tauri::command]
pub fn workout_add_exercise(
    db: State<'_, Database>,
    workout_id: String,
    exercise_id: String,
) -> AppResult<WorkoutDetailDto> {
    db.with_conn(|conn| {
        let tx = conn.transaction()?;

        let next_order: i64 = tx.query_row(
            "SELECT COALESCE(MAX(sort_order), -1) + 1 FROM workout_exercises WHERE workout_id = ?1",
            params![workout_id],
            |r| r.get(0),
        )?;

        let default_rest: Option<i64> = tx
            .query_row(
                "SELECT default_rest_sec FROM exercises WHERE id = ?1",
                params![exercise_id],
                |r| r.get(0),
            )
            .optional()?
            .flatten();

        let we_id = Uuid::now_v7().to_string();
        tx.execute(
            "INSERT INTO workout_exercises (id, workout_id, exercise_id, sort_order, superset_id, rest_seconds, notes)
             VALUES (?1, ?2, ?3, ?4, NULL, ?5, NULL)",
            params![we_id, workout_id, exercise_id, next_order, default_rest],
        )?;

        // Seed 3 starter sets
        for idx in 0..3 {
            let ws_id = Uuid::now_v7().to_string();
            tx.execute(
                "INSERT INTO workout_sets (id, workout_exercise_id, set_index, set_type, is_completed)
                 VALUES (?1, ?2, ?3, 'normal', 0)",
                params![ws_id, we_id, idx],
            )?;
        }

        tx.commit()?;
        load_workout_detail(conn, &workout_id)
    })
}

#[tauri::command]
pub fn workout_update_exercise(
    db: State<'_, Database>,
    workout_id: String,
    workout_exercise_id: String,
    rest_seconds: Option<i64>,
    notes: Option<String>,
) -> AppResult<WorkoutDetailDto> {
    let clamped_rest = rest_seconds.map(|r| r.clamp(0, 3600));
    let cleaned_notes = notes.and_then(|n| {
        let t = n.trim().to_string();
        if t.is_empty() { None } else { Some(t) }
    });
    db.with_conn(|conn| {
        conn.execute(
            "UPDATE workout_exercises
             SET rest_seconds = ?1, notes = ?2
             WHERE id = ?3 AND workout_id = ?4",
            params![clamped_rest, cleaned_notes, workout_exercise_id, workout_id],
        )?;
        load_workout_detail(conn, &workout_id)
    })
}

#[tauri::command]
pub fn workout_swap_exercise(
    db: State<'_, Database>,
    workout_id: String,
    workout_exercise_id: String,
    new_exercise_id: String,
) -> AppResult<WorkoutDetailDto> {
    db.with_conn(|conn| {
        let tx = conn.transaction()?;

        let old_exercise_id: Option<String> = tx
            .query_row(
                "SELECT exercise_id FROM workout_exercises WHERE id = ?1 AND workout_id = ?2",
                params![workout_exercise_id, workout_id],
                |r| r.get(0),
            )
            .optional()?;

        let default_rest: Option<i64> = tx
            .query_row(
                "SELECT default_rest_sec FROM exercises WHERE id = ?1",
                params![new_exercise_id],
                |r| r.get(0),
            )
            .optional()?
            .flatten();

        tx.execute(
            "UPDATE workout_exercises
             SET exercise_id = ?1, rest_seconds = COALESCE(rest_seconds, ?2)
             WHERE id = ?3 AND workout_id = ?4",
            params![new_exercise_id, default_rest, workout_exercise_id, workout_id],
        )?;

        let mut extra = HashSet::new();
        if let Some(old_id) = old_exercise_id {
            extra.insert(old_id);
        }
        refresh_completed_workout_if_needed(&tx, &workout_id, Some(&extra))?;
        tx.commit()?;
        load_workout_detail(conn, &workout_id)
    })
}

#[tauri::command]
pub fn workout_remove_exercise(
    db: State<'_, Database>,
    workout_id: String,
    workout_exercise_id: String,
) -> AppResult<WorkoutDetailDto> {
    db.with_conn(|conn| {
        let tx = conn.transaction()?;
        let removed_ex_id: Option<String> = tx
            .query_row(
                "SELECT exercise_id FROM workout_exercises WHERE id = ?1 AND workout_id = ?2",
                params![workout_exercise_id, workout_id],
                |r| r.get(0),
            )
            .optional()?;
        tx.execute(
            "DELETE FROM workout_exercises WHERE id = ?1 AND workout_id = ?2",
            params![workout_exercise_id, workout_id],
        )?;
        let mut extra = HashSet::new();
        if let Some(eid) = removed_ex_id {
            extra.insert(eid);
        }
        refresh_completed_workout_if_needed(&tx, &workout_id, Some(&extra))?;
        tx.commit()?;
        load_workout_detail(conn, &workout_id)
    })
}

#[tauri::command]
pub fn workout_move_exercise(
    db: State<'_, Database>,
    workout_id: String,
    workout_exercise_id: String,
    direction: String,
) -> AppResult<WorkoutDetailDto> {
    db.with_conn(|conn| {
        let mut ids: Vec<String> = {
            let mut stmt = conn.prepare(
                "SELECT id FROM workout_exercises WHERE workout_id = ?1 ORDER BY sort_order ASC",
            )?;
            let rows = stmt.query_map(params![workout_id], |r| r.get(0))?;
            let mut out = Vec::new();
            for r in rows {
                out.push(r?);
            }
            out
        };

        if let Some(pos) = ids.iter().position(|id| id == &workout_exercise_id) {
            let target = match direction.as_str() {
                "up" if pos > 0 => Some(pos - 1),
                "down" if pos + 1 < ids.len() => Some(pos + 1),
                _ => None,
            };
            if let Some(t) = target {
                ids.swap(pos, t);
                let tx = conn.transaction()?;
                for (idx, id) in ids.iter().enumerate() {
                    tx.execute(
                        "UPDATE workout_exercises SET sort_order = ?1 WHERE id = ?2",
                        params![idx as i64, id],
                    )?;
                }
                tx.commit()?;
            }
        }

        load_workout_detail(conn, &workout_id)
    })
}

#[tauri::command]
pub fn workout_reorder_exercises(
    db: State<'_, Database>,
    workout_id: String,
    ordered_exercise_ids: Vec<String>,
) -> AppResult<WorkoutDetailDto> {
    db.with_conn(|conn| {
        let tx = conn.transaction()?;
        for (idx, we_id) in ordered_exercise_ids.iter().enumerate() {
            tx.execute(
                "UPDATE workout_exercises SET sort_order = ?1 WHERE id = ?2 AND workout_id = ?3",
                params![idx as i64, we_id, workout_id],
            )?;
        }
        tx.commit()?;
        load_workout_detail(conn, &workout_id)
    })
}

#[tauri::command]
pub fn workout_toggle_superset(
    db: State<'_, Database>,
    workout_id: String,
    workout_exercise_id: String,
) -> AppResult<WorkoutDetailDto> {
    db.with_conn(|conn| {
        let items: Vec<(String, Option<String>)> = {
            let mut stmt = conn.prepare(
                "SELECT id, superset_id FROM workout_exercises WHERE workout_id = ?1 ORDER BY sort_order ASC",
            )?;
            let rows = stmt.query_map(params![workout_id], |r| Ok((r.get(0)?, r.get(1)?)))?;
            let mut out = Vec::new();
            for r in rows {
                out.push(r?);
            }
            out
        };

        if let Some(pos) = items.iter().position(|(id, _)| id == &workout_exercise_id) {
            let current_ss = &items[pos].1;
            let tx = conn.transaction()?;
            if current_ss.is_some() {
                // Unlink this exercise from superset
                tx.execute(
                    "UPDATE workout_exercises SET superset_id = NULL WHERE id = ?1",
                    params![workout_exercise_id],
                )?;
            } else if pos + 1 < items.len() {
                // Link with next exercise (or join its superset)
                let ss_token = items[pos + 1]
                    .1
                    .clone()
                    .unwrap_or_else(|| Uuid::now_v7().to_string());
                tx.execute(
                    "UPDATE workout_exercises SET superset_id = ?1 WHERE id IN (?2, ?3)",
                    params![ss_token, items[pos].0, items[pos + 1].0],
                )?;
            } else if pos > 0 {
                // Link with previous exercise
                let ss_token = items[pos - 1]
                    .1
                    .clone()
                    .unwrap_or_else(|| Uuid::now_v7().to_string());
                tx.execute(
                    "UPDATE workout_exercises SET superset_id = ?1 WHERE id IN (?2, ?3)",
                    params![ss_token, items[pos - 1].0, items[pos].0],
                )?;
            }
            tx.commit()?;
        }

        load_workout_detail(conn, &workout_id)
    })
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WarmupSetInput {
    pub weight_kg: f64,
    pub reps: i64,
}

#[tauri::command]
pub fn workout_prepend_warmup_sets(
    db: State<'_, Database>,
    workout_id: String,
    workout_exercise_id: String,
    sets: Vec<WarmupSetInput>,
) -> AppResult<WorkoutDetailDto> {
    if sets.is_empty() {
        return db.with_conn(|conn| load_workout_detail(conn, &workout_id));
    }
    let count = sets.len() as i64;
    db.with_conn(|conn| {
        let tx = conn.transaction()?;

        // Shift existing set indices upward to make room at the top
        tx.execute(
            "UPDATE workout_sets
             SET set_index = set_index + ?1
             WHERE workout_exercise_id = ?2",
            params![count, workout_exercise_id],
        )?;

        for (idx, s) in sets.iter().enumerate() {
            let ws_id = Uuid::now_v7().to_string();
            tx.execute(
                "INSERT INTO workout_sets
                 (id, workout_exercise_id, set_index, set_type, weight_kg, reps, is_completed)
                 VALUES (?1, ?2, ?3, 'warmup', ?4, ?5, 0)",
                params![
                    ws_id,
                    workout_exercise_id,
                    idx as i64,
                    round2(s.weight_kg.max(0.0)),
                    s.reps.max(1)
                ],
            )?;
        }

        tx.commit()?;
        load_workout_detail(conn, &workout_id)
    })
}

#[tauri::command]
pub fn workout_add_set(
    db: State<'_, Database>,
    workout_id: String,
    workout_exercise_id: String,
) -> AppResult<WorkoutDetailDto> {
    db.with_conn(|conn| {
        let last: Option<(i64, Option<f64>, Option<i64>, Option<i64>, Option<f64>)> = conn
            .query_row(
                "SELECT set_index, weight_kg, reps, duration_seconds, distance_meters
                 FROM workout_sets
                 WHERE workout_exercise_id = ?1
                 ORDER BY set_index DESC
                 LIMIT 1",
                params![workout_exercise_id],
                |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?)),
            )
            .optional()?;

        let (next_idx, weight_kg, reps, duration_seconds, distance_meters) = match last {
            Some((idx, w, r, dur, dist)) => (idx + 1, w, r, dur, dist),
            None => (0, None, None, None, None),
        };

        let ws_id = Uuid::now_v7().to_string();
        conn.execute(
            "INSERT INTO workout_sets (id, workout_exercise_id, set_index, set_type, weight_kg, reps, duration_seconds, distance_meters, is_completed)
             VALUES (?1, ?2, ?3, 'normal', ?4, ?5, ?6, ?7, 0)",
            params![ws_id, workout_exercise_id, next_idx, weight_kg, reps, duration_seconds, distance_meters],
        )?;

        load_workout_detail(conn, &workout_id)
    })
}

#[tauri::command]
pub fn workout_delete_set(
    db: State<'_, Database>,
    workout_id: String,
    workout_exercise_id: String,
    set_id: String,
) -> AppResult<WorkoutDetailDto> {
    db.with_conn(|conn| {
        let tx = conn.transaction()?;
        tx.execute("DELETE FROM workout_sets WHERE id = ?1", params![set_id])?;

        let remaining_ids: Vec<String> = {
            let mut stmt = tx.prepare(
                "SELECT id FROM workout_sets WHERE workout_exercise_id = ?1 ORDER BY set_index ASC",
            )?;
            let rows = stmt.query_map(params![workout_exercise_id], |r| r.get(0))?;
            let mut out = Vec::new();
            for r in rows {
                out.push(r?);
            }
            out
        };

        for (idx, id) in remaining_ids.iter().enumerate() {
            tx.execute(
                "UPDATE workout_sets SET set_index = ?1 WHERE id = ?2",
                params![idx as i64, id],
            )?;
        }

        refresh_completed_workout_if_needed(&tx, &workout_id, None)?;
        tx.commit()?;
        load_workout_detail(conn, &workout_id)
    })
}

#[tauri::command]
pub fn workout_upsert_set(
    db: State<'_, Database>,
    settings_store: State<'_, SettingsStore>,
    payload: UpsertWorkoutSetPayload,
) -> AppResult<WorkoutSetDto> {
    if !matches!(
        payload.set_type.as_str(),
        "normal" | "warmup" | "dropset" | "failure"
    ) {
        return Err(AppError::Validation("Invalid set type".to_string()));
    }
    if let Some(rpe) = payload.rpe {
        if !rpe.is_finite() || !(5.0..=10.0).contains(&rpe) {
            return Err(AppError::Validation(
                "RPE must be a finite number between 5.0 and 10.0".to_string(),
            ));
        }
    }
    if let Some(w) = payload.weight_kg {
        if !w.is_finite() || !(0.0..=2000.0).contains(&w) {
            return Err(AppError::Validation(
                "Weight must be a finite number between 0 and 2000 kg".to_string(),
            ));
        }
    }
    if let Some(reps) = payload.reps {
        if !(0..=5000).contains(&reps) {
            return Err(AppError::Validation(
                "Reps must be between 0 and 5000".to_string(),
            ));
        }
    }
    if let Some(dur) = payload.duration_seconds {
        if !(0..=86_400).contains(&dur) {
            return Err(AppError::Validation(
                "Duration must be between 0 and 86400 seconds".to_string(),
            ));
        }
    }
    if let Some(dist) = payload.distance_meters {
        if !dist.is_finite() || !(0.0..=500_000.0).contains(&dist) {
            return Err(AppError::Validation(
                "Distance must be a finite number between 0 and 500000 meters".to_string(),
            ));
        }
    }

    let settings = settings_store.get()?;
    let now = Utc::now().to_rfc3339();

    db.with_conn(|conn| {
        let tx = conn.transaction()?;
        let (workout_id, we_id, exercise_type, started_at, set_index): (
            String,
            String,
            String,
            String,
            i64,
        ) = tx
            .query_row(
                "SELECT w.id, ws.workout_exercise_id, e.exercise_type, w.started_at, ws.set_index
                 FROM workout_sets ws
                 JOIN workout_exercises we ON ws.workout_exercise_id = we.id
                 JOIN exercises e ON we.exercise_id = e.id
                 JOIN workouts w ON we.workout_id = w.id
                 WHERE ws.id = ?1",
                params![payload.set_id],
                |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?)),
            )
            .map_err(|_| AppError::NotFound(format!("Set {} not found", payload.set_id)))?;

        let bw = resolve_bodyweight_kg(&tx, &started_at)?;
        let effective_weight =
            resolve_effective_weight_kg(&exercise_type, payload.weight_kg, bw);
        let e1rm = match (effective_weight, payload.reps) {
            (Some(w), Some(r)) if payload.set_type != "warmup" => {
                calculate_e1rm(w, r, &settings.analytics.e1rm_formula)
            }
            _ => None,
        };
        let set_volume = match (effective_weight, payload.reps) {
            (Some(w), Some(r)) if payload.set_type != "warmup" && r > 0 => {
                Some(round2(w * (r as f64)))
            }
            _ => None,
        };
        let completed_at = if payload.is_completed {
            Some(now.clone())
        } else {
            None
        };

        tx.execute(
            "UPDATE workout_sets
             SET set_type = ?1,
                 weight_kg = ?2,
                 reps = ?3,
                 duration_seconds = ?4,
                 distance_meters = ?5,
                 rpe = ?6,
                 effective_weight_kg = ?7,
                 e1rm_kg = ?8,
                 set_volume_kg = ?9,
                 is_completed = ?10,
                 completed_at = ?11
             WHERE id = ?12",
            params![
                payload.set_type,
                payload.weight_kg,
                payload.reps,
                payload.duration_seconds,
                payload.distance_meters,
                payload.rpe,
                effective_weight,
                e1rm,
                set_volume,
                if payload.is_completed { 1 } else { 0 },
                completed_at,
                payload.set_id
            ],
        )?;

        refresh_completed_workout_if_needed(&tx, &workout_id, None)?;
        tx.commit()?;

        Ok(WorkoutSetDto {
            id: payload.set_id,
            workout_exercise_id: we_id,
            set_index,
            set_type: payload.set_type,
            weight_kg: payload.weight_kg,
            reps: payload.reps,
            duration_seconds: payload.duration_seconds,
            distance_meters: payload.distance_meters,
            rpe: payload.rpe,
            rir: None,
            e1rm_kg: e1rm,
            set_volume_kg: set_volume,
            is_completed: payload.is_completed,
            previous: None,
            target_reps_min: None,
            target_reps_max: None,
        })
    })
}

#[tauri::command]
pub fn workout_finish(
    app: tauri::AppHandle,
    db: State<'_, Database>,
    settings_store: State<'_, SettingsStore>,
    workout_id: String,
    notes: Option<String>,
    update_routine: bool,
) -> AppResult<WorkoutFinishSummaryDto> {
    let now = Utc::now();
    let ended_at_iso = now.to_rfc3339();

    let summary = db.with_conn(|conn| {
        let tx = conn.transaction()?;

        let (started_at, routine_id): (String, Option<String>) = tx
            .query_row(
                "SELECT started_at, routine_id FROM workouts WHERE id = ?1",
                params![workout_id],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .map_err(|_| AppError::NotFound(format!("Workout {workout_id} not found")))?;

        let duration_seconds = DateTime::parse_from_rfc3339(&started_at)
            .map(|start| (now.timestamp() - start.timestamp()).max(1))
            .unwrap_or(1);

        // Compute session totals over completed working sets
        let (total_volume_kg, total_working_sets, total_reps): (f64, i64, i64) = tx.query_row(
            "SELECT COALESCE(SUM(CASE WHEN ws.set_type != 'warmup' THEN COALESCE(ws.set_volume_kg, 0) ELSE 0 END), 0),
                    COALESCE(SUM(CASE WHEN ws.set_type != 'warmup' THEN 1 ELSE 0 END), 0),
                    COALESCE(SUM(CASE WHEN ws.set_type != 'warmup' THEN COALESCE(ws.reps, 0) ELSE 0 END), 0)
             FROM workout_sets ws
             JOIN workout_exercises we ON ws.workout_exercise_id = we.id
             WHERE we.workout_id = ?1 AND ws.is_completed = 1",
            params![workout_id],
            |r| Ok((round2(r.get(0)?), r.get(1)?, r.get(2)?)),
        )?;

        tx.execute(
            "UPDATE workouts
             SET status = 'completed',
                 notes = COALESCE(?1, notes),
                 ended_at = ?2,
                 duration_seconds = ?3,
                 total_volume_kg = ?4,
                 total_working_sets = ?5,
                 total_reps = ?6,
                 updated_at = ?2
             WHERE id = ?7",
            params![
                notes,
                ended_at_iso,
                duration_seconds,
                total_volume_kg,
                total_working_sets,
                total_reps,
                workout_id
            ],
        )?;

        // Optionally sync workout changes back to its originating routine
        if update_routine {
            if let Some(ref rid) = routine_id {
                tx.execute(
                    "DELETE FROM routine_exercises WHERE routine_id = ?1",
                    params![rid],
                )?;

                let we_items: Vec<(String, String, i64, Option<String>, Option<i64>, Option<String>)> = {
                    let mut stmt = tx.prepare(
                        "SELECT id, exercise_id, sort_order, superset_id, rest_seconds, notes
                         FROM workout_exercises WHERE workout_id = ?1 ORDER BY sort_order ASC",
                    )?;
                    let rows = stmt.query_map(params![workout_id], |r| {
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

                for (we_id, ex_id, sort_order, ss_id, rest_sec, ex_notes) in we_items {
                    let re_id = Uuid::now_v7().to_string();
                    tx.execute(
                        "INSERT INTO routine_exercises (id, routine_id, exercise_id, sort_order, superset_id, rest_seconds, notes)
                         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
                        params![re_id, rid, ex_id, sort_order, ss_id, rest_sec, ex_notes],
                    )?;

                    let ws_items: Vec<(i64, String, Option<f64>, Option<i64>, Option<i64>, Option<f64>, Option<f64>)> = {
                        let mut stmt = tx.prepare(
                            "SELECT set_index, set_type, weight_kg, reps, duration_seconds, distance_meters, rpe
                             FROM workout_sets WHERE workout_exercise_id = ?1 ORDER BY set_index ASC",
                        )?;
                        let rows = stmt.query_map(params![we_id], |r| {
                            Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?, r.get(5)?, r.get(6)?))
                        })?;
                        let mut out = Vec::new();
                        for r in rows {
                            out.push(r?);
                        }
                        out
                    };

                    for (s_idx, s_type, w_kg, reps, dur_s, dist_m, rpe) in ws_items {
                        let rs_id = Uuid::now_v7().to_string();
                        tx.execute(
                            "INSERT INTO routine_sets
                             (id, routine_exercise_id, set_index, set_type, target_weight_kg, target_reps_min, target_reps_max, target_duration_s, target_distance_m, target_rpe)
                             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?6, ?7, ?8, ?9)",
                            params![rs_id, re_id, s_idx, s_type, w_kg, reps, dur_s, dist_m, rpe],
                        )?;
                    }
                }

                tx.execute(
                    "UPDATE routines SET updated_at = ?1 WHERE id = ?2",
                    params![ended_at_iso, rid],
                )?;
            }
        }

        // Collect affected exercises and run retroactive PR engine
        let affected_exercises: HashSet<String> = {
            let mut stmt = tx.prepare(
                "SELECT DISTINCT exercise_id FROM workout_exercises WHERE workout_id = ?1",
            )?;
            let rows = stmt.query_map(params![workout_id], |r| r.get(0))?;
            let mut set = HashSet::new();
            for r in rows {
                set.insert(r?);
            }
            set
        };

        recalculate_prs_for_exercises(&tx, &affected_exercises)?;

        let achieved_prs: Vec<AchievedPrDto> = {
            let mut stmt = tx.prepare(
                "SELECT pr.id, pr.exercise_id, e.name, pr.record_type, pr.value, pr.previous_value
                 FROM personal_records pr
                 JOIN exercises e ON e.id = pr.exercise_id
                 WHERE pr.workout_id = ?1
                 ORDER BY e.name ASC",
            )?;
            let rows = stmt.query_map(params![workout_id], |r| {
                Ok(AchievedPrDto {
                    id: r.get(0)?,
                    exercise_id: r.get(1)?,
                    exercise_name: r.get(2)?,
                    record_type: r.get(3)?,
                    value: r.get(4)?,
                    previous_value: r.get(5)?,
                })
            })?;
            let mut out = Vec::new();
            for r in rows {
                out.push(r?);
            }
            out
        };

        tx.commit()?;

        let workout = load_workout_detail(conn, &workout_id)?;
        Ok(WorkoutFinishSummaryDto {
            workout,
            achieved_prs,
        })
    })?;

    // Trigger automatic SQLite snapshot after finishing a workout so both
    // desktop and mobile (iOS, where apps are suspended instead of closed) stay backed up.
    if let Ok(settings) = settings_store.get() {
        if settings.backup.auto_backup_on_close {
            if let Err(err) = crate::commands::portability::run_sqlite_backup(&app, &db, &settings)
            {
                eprintln!("IronLog post-workout auto-backup failed: {err}");
            }
        }
    }

    Ok(summary)
}

#[tauri::command]
pub fn workout_discard(db: State<'_, Database>, workout_id: String) -> AppResult<()> {
    db.with_conn(|conn| {
        conn.execute(
            "DELETE FROM workouts WHERE id = ?1 AND status = 'in_progress'",
            params![workout_id],
        )?;
        Ok(())
    })
}

#[tauri::command]
pub fn workout_delete(db: State<'_, Database>, workout_id: String) -> AppResult<()> {
    db.with_conn(|conn| {
        let tx = conn.transaction()?;

        let affected: HashSet<String> = {
            let mut stmt = tx.prepare(
                "SELECT DISTINCT exercise_id FROM workout_exercises WHERE workout_id = ?1",
            )?;
            let rows = stmt.query_map(params![workout_id], |r| r.get(0))?;
            let mut set = HashSet::new();
            for r in rows {
                set.insert(r?);
            }
            set
        };

        tx.execute("DELETE FROM workouts WHERE id = ?1", params![workout_id])?;
        crate::commands::sync::record_tombstone(&tx, "workout", &workout_id)?;
        recalculate_prs_for_exercises(&tx, &affected)?;
        tx.commit()?;
        Ok(())
    })
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WorkoutHistoryPageDto {
    pub items: Vec<WorkoutHistoryItemDto>,
    pub total_count: i64,
    pub has_more: bool,
}

#[tauri::command]
pub fn workout_list(
    db: State<'_, Database>,
    query: Option<String>,
    prs_only: Option<bool>,
    limit: Option<i64>,
    offset: Option<i64>,
) -> AppResult<WorkoutHistoryPageDto> {
    let lim = limit.unwrap_or(20).clamp(1, 200);
    let off = offset.unwrap_or(0).max(0);
    let only_prs = if prs_only.unwrap_or(false) { 1_i64 } else { 0_i64 };
    let search_pattern = query
        .map(|q| q.trim().to_lowercase())
        .filter(|q| !q.is_empty())
        .map(|q| format!("%{q}%"));

    db.with_conn(|conn| {
        let total_count: i64 = conn.query_row(
            "SELECT COUNT(*)
             FROM workouts w
             WHERE w.status = 'completed'
               AND (?1 IS NULL
                    OR LOWER(w.title) LIKE ?1
                    OR LOWER(COALESCE(w.notes, '')) LIKE ?1
                    OR EXISTS (
                        SELECT 1
                        FROM workout_exercises we
                        JOIN exercises e ON e.id = we.exercise_id
                        WHERE we.workout_id = w.id AND LOWER(e.name) LIKE ?1
                    ))
               AND (?2 = 0
                    OR EXISTS (SELECT 1 FROM personal_records pr WHERE pr.workout_id = w.id))",
            params![search_pattern, only_prs],
            |r| r.get(0),
        )?;

        let mut stmt = conn.prepare(
            "SELECT w.id, w.title, w.notes, w.started_at, COALESCE(w.duration_seconds, 0),
                    w.total_volume_kg, w.total_working_sets, w.total_reps,
                    (SELECT COUNT(*) FROM personal_records pr WHERE pr.workout_id = w.id)
             FROM workouts w
             WHERE w.status = 'completed'
               AND (?1 IS NULL
                    OR LOWER(w.title) LIKE ?1
                    OR LOWER(COALESCE(w.notes, '')) LIKE ?1
                    OR EXISTS (
                        SELECT 1
                        FROM workout_exercises we
                        JOIN exercises e ON e.id = we.exercise_id
                        WHERE we.workout_id = w.id AND LOWER(e.name) LIKE ?1
                    ))
               AND (?2 = 0
                    OR EXISTS (SELECT 1 FROM personal_records pr WHERE pr.workout_id = w.id))
             ORDER BY w.started_at DESC
             LIMIT ?3 OFFSET ?4",
        )?;

        let rows = stmt.query_map(params![search_pattern, only_prs, lim, off], |r| {
            Ok(WorkoutHistoryItemDto {
                id: r.get(0)?,
                title: r.get(1)?,
                notes: r.get(2)?,
                started_at: r.get(3)?,
                duration_seconds: r.get(4)?,
                total_volume_kg: r.get(5)?,
                total_working_sets: r.get(6)?,
                total_reps: r.get(7)?,
                pr_count: r.get(8)?,
                exercises: Vec::new(),
                best_sets: Vec::new(),
            })
        })?;

        let mut items = Vec::new();
        for row in rows {
            items.push(row?);
        }

        if !items.is_empty() {
            let placeholders = vec!["?"; items.len()].join(", ");
            let sql = format!(
                "SELECT we.workout_id, e.name,
                        (SELECT COUNT(*) FROM workout_sets ws WHERE ws.workout_exercise_id = we.id AND ws.is_completed = 1),
                        (SELECT ws.weight_kg FROM workout_sets ws
                         WHERE ws.workout_exercise_id = we.id AND ws.is_completed = 1 AND ws.set_type != 'warmup'
                         ORDER BY COALESCE(ws.e1rm_kg, 0) DESC, COALESCE(ws.weight_kg, 0) DESC, COALESCE(ws.reps, 0) DESC
                         LIMIT 1),
                        (SELECT ws.reps FROM workout_sets ws
                         WHERE ws.workout_exercise_id = we.id AND ws.is_completed = 1 AND ws.set_type != 'warmup'
                         ORDER BY COALESCE(ws.e1rm_kg, 0) DESC, COALESCE(ws.weight_kg, 0) DESC, COALESCE(ws.reps, 0) DESC
                         LIMIT 1)
                 FROM workout_exercises we
                 JOIN exercises e ON e.id = we.exercise_id
                 WHERE we.workout_id IN ({placeholders})
                 ORDER BY we.sort_order ASC"
            );
            let mut ex_stmt = conn.prepare(&sql)?;
            let ids_iter = items.iter().map(|i| i.id.as_str());
            let mut ex_by_workout: HashMap<String, Vec<String>> = HashMap::new();
            let mut best_by_workout: HashMap<String, Vec<WorkoutHistoryBestSetDto>> =
                HashMap::new();
            let ex_rows = ex_stmt.query_map(rusqlite::params_from_iter(ids_iter), |r| {
                let wk_id: String = r.get(0)?;
                let name: String = r.get(1)?;
                let cnt: i64 = r.get(2)?;
                let best_w: Option<f64> = r.get(3)?;
                let best_r: Option<i64> = r.get(4)?;
                Ok((wk_id, name, cnt, best_w, best_r))
            })?;
            for ex in ex_rows {
                let (wk_id, name, cnt, best_weight_kg, best_reps) = ex?;
                ex_by_workout
                    .entry(wk_id.clone())
                    .or_default()
                    .push(format!("{cnt}× {name}"));
                best_by_workout
                    .entry(wk_id)
                    .or_default()
                    .push(WorkoutHistoryBestSetDto {
                        exercise_name: name,
                        set_count: cnt,
                        best_weight_kg,
                        best_reps,
                    });
            }
            for item in &mut items {
                if let Some(list) = ex_by_workout.remove(&item.id) {
                    item.exercises = list;
                }
                if let Some(bests) = best_by_workout.remove(&item.id) {
                    item.best_sets = bests;
                }
            }
        }

        let has_more = (off + (items.len() as i64)) < total_count;
        Ok(WorkoutHistoryPageDto {
            items,
            total_count,
            has_more,
        })
    })
}

#[tauri::command]
pub fn workout_repeat(
    db: State<'_, Database>,
    source_workout_id: String,
) -> AppResult<WorkoutDetailDto> {
    let now = Utc::now().to_rfc3339();
    db.with_conn(|conn| {
        if let Some(existing_id) = conn
            .query_row(
                "SELECT id FROM workouts WHERE status = 'in_progress' ORDER BY started_at DESC LIMIT 1",
                [],
                |row| row.get::<_, String>(0),
            )
            .optional()?
        {
            return load_workout_detail(conn, &existing_id);
        }

        let tx = conn.transaction()?;
        let (title, routine_id): (String, Option<String>) = tx
            .query_row(
                "SELECT title, routine_id FROM workouts WHERE id = ?1",
                params![source_workout_id],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .map_err(|_| {
                AppError::NotFound(format!("Workout {source_workout_id} not found"))
            })?;

        let new_workout_id = Uuid::now_v7().to_string();
        tx.execute(
            "INSERT INTO workouts
             (id, routine_id, title, notes, status, started_at, ended_at, duration_seconds,
              total_volume_kg, total_working_sets, total_reps, created_at, updated_at)
             VALUES (?1, ?2, ?3, NULL, 'in_progress', ?4, NULL, NULL, 0, 0, 0, ?4, ?4)",
            params![new_workout_id, routine_id, title, now],
        )?;

        let src_exercises: Vec<(String, String, i64, Option<String>, Option<i64>, Option<String>)> = {
            let mut stmt = tx.prepare(
                "SELECT id, exercise_id, sort_order, superset_id, rest_seconds, notes
                 FROM workout_exercises WHERE workout_id = ?1 ORDER BY sort_order ASC",
            )?;
            let rows = stmt.query_map(params![source_workout_id], |r| {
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
        for (src_we_id, ex_id, sort_order, ss_id, rest_sec, ex_notes) in src_exercises {
            let new_ss = ss_id.map(|tok| {
                ss_remap
                    .entry(tok)
                    .or_insert_with(|| Uuid::now_v7().to_string())
                    .clone()
            });
            let new_we_id = Uuid::now_v7().to_string();
            tx.execute(
                "INSERT INTO workout_exercises
                 (id, workout_id, exercise_id, sort_order, superset_id, rest_seconds, notes)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
                params![
                    new_we_id,
                    new_workout_id,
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
                Option<f64>,
                Option<f64>,
            )> = {
                let mut stmt = tx.prepare(
                    "SELECT set_index, set_type, weight_kg, reps, duration_seconds, distance_meters, rpe
                     FROM workout_sets WHERE workout_exercise_id = ?1 ORDER BY set_index ASC",
                )?;
                let rows = stmt.query_map(params![src_we_id], |r| {
                    Ok((
                        r.get(0)?,
                        r.get(1)?,
                        r.get(2)?,
                        r.get(3)?,
                        r.get(4)?,
                        r.get(5)?,
                        r.get(6)?,
                    ))
                })?;
                let mut out = Vec::new();
                for r in rows {
                    out.push(r?);
                }
                out
            };

            for (s_idx, s_type, w, reps, dur, dist, rpe) in src_sets {
                let new_ws_id = Uuid::now_v7().to_string();
                tx.execute(
                    "INSERT INTO workout_sets
                     (id, workout_exercise_id, set_index, set_type, weight_kg, reps, duration_seconds, distance_meters, rpe, is_completed)
                     VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, 0)",
                    params![new_ws_id, new_we_id, s_idx, s_type, w, reps, dur, dist, rpe],
                )?;
            }
        }

        tx.commit()?;
        load_workout_detail(conn, &new_workout_id)
    })
}

#[tauri::command]
pub fn workout_save_as_routine(
    db: State<'_, Database>,
    workout_id: String,
    routine_name: Option<String>,
) -> AppResult<String> {
    let now = Utc::now().to_rfc3339();
    db.with_conn(|conn| {
        let tx = conn.transaction()?;

        let (wk_title, wk_notes): (String, Option<String>) = tx
            .query_row(
                "SELECT title, notes FROM workouts WHERE id = ?1",
                params![workout_id],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .map_err(|_| AppError::NotFound(format!("Workout {workout_id} not found")))?;

        let final_name = routine_name
            .map(|n| n.trim().to_string())
            .filter(|n| !n.is_empty())
            .unwrap_or(wk_title);

        let next_order: i64 = tx.query_row(
            "SELECT COALESCE(MAX(sort_order), -1) + 1 FROM routines",
            [],
            |r| r.get(0),
        )?;

        let routine_id = Uuid::now_v7().to_string();
        tx.execute(
            "INSERT INTO routines (id, folder_id, name, notes, sort_order, is_archived, created_at, updated_at)
             VALUES (?1, NULL, ?2, ?3, ?4, 0, ?5, ?5)",
            params![routine_id, final_name, wk_notes, next_order, now],
        )?;

        let we_items: Vec<(String, String, i64, Option<String>, Option<i64>, Option<String>)> = {
            let mut stmt = tx.prepare(
                "SELECT id, exercise_id, sort_order, superset_id, rest_seconds, notes
                 FROM workout_exercises WHERE workout_id = ?1 ORDER BY sort_order ASC",
            )?;
            let rows = stmt.query_map(params![workout_id], |r| {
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

        for (we_id, ex_id, sort_order, ss_id, rest_sec, ex_notes) in we_items {
            let re_id = Uuid::now_v7().to_string();
            tx.execute(
                "INSERT INTO routine_exercises (id, routine_id, exercise_id, sort_order, superset_id, rest_seconds, notes)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
                params![re_id, routine_id, ex_id, sort_order, ss_id, rest_sec, ex_notes],
            )?;

            let ws_items: Vec<(
                i64,
                String,
                Option<f64>,
                Option<i64>,
                Option<i64>,
                Option<f64>,
                Option<f64>,
            )> = {
                let mut stmt = tx.prepare(
                    "SELECT set_index, set_type, weight_kg, reps, duration_seconds, distance_meters, rpe
                     FROM workout_sets WHERE workout_exercise_id = ?1 ORDER BY set_index ASC",
                )?;
                let rows = stmt.query_map(params![we_id], |r| {
                    Ok((
                        r.get(0)?,
                        r.get(1)?,
                        r.get(2)?,
                        r.get(3)?,
                        r.get(4)?,
                        r.get(5)?,
                        r.get(6)?,
                    ))
                })?;
                let mut out = Vec::new();
                for r in rows {
                    out.push(r?);
                }
                out
            };

            for (s_idx, s_type, w, reps, dur, dist, rpe) in ws_items {
                let rs_id = Uuid::now_v7().to_string();
                tx.execute(
                    "INSERT INTO routine_sets
                     (id, routine_exercise_id, set_index, set_type, target_weight_kg, target_reps_min, target_reps_max, target_duration_s, target_distance_m, target_rpe)
                     VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?6, ?7, ?8, ?9)",
                    params![rs_id, re_id, s_idx, s_type, w, reps, dur, dist, rpe],
                )?;
            }
        }

        tx.commit()?;
        Ok(final_name)
    })
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ExerciseHistorySetDto {
    pub set_index: i64,
    pub set_type: String,
    pub weight_kg: Option<f64>,
    pub reps: Option<i64>,
    pub duration_seconds: Option<i64>,
    pub distance_meters: Option<f64>,
    pub rpe: Option<f64>,
    pub e1rm_kg: Option<f64>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ExerciseSessionHistoryDto {
    pub workout_id: String,
    pub workout_title: String,
    pub started_at: String,
    pub notes: Option<String>,
    pub best_e1rm_kg: Option<f64>,
    pub max_weight_kg: Option<f64>,
    pub session_volume_kg: f64,
    pub total_duration_seconds: i64,
    pub total_distance_meters: f64,
    pub sets: Vec<ExerciseHistorySetDto>,
}

#[tauri::command]
pub fn workout_exercise_history(
    db: State<'_, Database>,
    exercise_id: String,
    limit: Option<i64>,
) -> AppResult<Vec<ExerciseSessionHistoryDto>> {
    let cap = limit.unwrap_or(10).clamp(1, 50);

    db.with_conn(|conn| {
        let mut session_stmt = conn.prepare(
            "SELECT we.id, w.id, w.title, w.started_at, we.notes
             FROM workout_exercises we
             JOIN workouts w ON w.id = we.workout_id
             WHERE we.exercise_id = ?1
               AND w.status = 'completed'
               AND EXISTS (
                 SELECT 1 FROM workout_sets ws
                 WHERE ws.workout_exercise_id = we.id AND ws.is_completed = 1
               )
             ORDER BY w.started_at DESC
             LIMIT ?2",
        )?;

        let session_rows: Vec<(String, String, String, String, Option<String>)> = session_stmt
            .query_map(params![exercise_id, cap], |r| {
                Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?))
            })?
            .collect::<Result<Vec<_>, _>>()?;

        let mut set_stmt = conn.prepare(
            "SELECT set_index, set_type, weight_kg, reps, duration_seconds, distance_meters, rpe, e1rm_kg, set_volume_kg
             FROM workout_sets
             WHERE workout_exercise_id = ?1 AND is_completed = 1
             ORDER BY set_index ASC",
        )?;

        let mut history = Vec::with_capacity(session_rows.len());
        for (we_id, workout_id, workout_title, started_at, notes) in session_rows {
            let mut best_e1rm_kg: Option<f64> = None;
            let mut max_weight_kg: Option<f64> = None;
            let mut session_volume_kg = 0.0_f64;
            let mut total_duration_seconds = 0_i64;
            let mut total_distance_meters = 0.0_f64;

            let rows = set_stmt.query_map(params![we_id], |r| {
                Ok((
                    r.get::<_, i64>(0)?,
                    r.get::<_, String>(1)?,
                    r.get::<_, Option<f64>>(2)?,
                    r.get::<_, Option<i64>>(3)?,
                    r.get::<_, Option<i64>>(4)?,
                    r.get::<_, Option<f64>>(5)?,
                    r.get::<_, Option<f64>>(6)?,
                    r.get::<_, Option<f64>>(7)?,
                    r.get::<_, Option<f64>>(8)?,
                ))
            })?;

            let mut sets = Vec::new();
            for row in rows {
                let (
                    set_index,
                    set_type,
                    weight_kg,
                    reps,
                    duration_seconds,
                    distance_meters,
                    rpe,
                    e1rm_kg,
                    set_volume_kg,
                ) = row?;

                if set_type != "warmup" {
                    if let Some(e1) = e1rm_kg {
                        best_e1rm_kg = Some(best_e1rm_kg.map_or(e1, |prev| prev.max(e1)));
                    }
                    if let Some(w) = weight_kg {
                        max_weight_kg = Some(max_weight_kg.map_or(w, |prev| prev.max(w)));
                    }
                    if let Some(vol) = set_volume_kg {
                        session_volume_kg += vol;
                    }
                }
                if let Some(dur) = duration_seconds {
                    total_duration_seconds += dur.max(0);
                }
                if let Some(dist) = distance_meters {
                    total_distance_meters += dist.max(0.0);
                }

                sets.push(ExerciseHistorySetDto {
                    set_index,
                    set_type,
                    weight_kg,
                    reps,
                    duration_seconds,
                    distance_meters,
                    rpe,
                    e1rm_kg,
                });
            }

            history.push(ExerciseSessionHistoryDto {
                workout_id,
                workout_title,
                started_at,
                notes,
                best_e1rm_kg: best_e1rm_kg.map(round2),
                max_weight_kg: max_weight_kg.map(round2),
                session_volume_kg: round2(session_volume_kg),
                total_duration_seconds,
                total_distance_meters: round2(total_distance_meters),
                sets,
            });
        }

        Ok(history)
    })
}

#[tauri::command]
pub fn workout_overload_advice(
    db: State<'_, Database>,
    settings_store: State<'_, SettingsStore>,
    workout_id: String,
) -> AppResult<Vec<OverloadRecommendationDto>> {
    let settings = settings_store.get()?;
    let sec_factor = settings.analytics.secondary_muscle_factor;
    let now = Utc::now();
    let cutoff_72h = (now - Duration::hours(72)).to_rfc3339();

    db.with_conn(|conn| {
        let routine_id: Option<String> = conn
            .query_row(
                "SELECT routine_id FROM workouts WHERE id = ?1",
                params![workout_id],
                |r| r.get(0),
            )
            .optional()?
            .flatten();

        // Distinct exercises currently in this workout
        let workout_exercises: Vec<(String, String, String)> = {
            let mut stmt = conn.prepare(
                "SELECT DISTINCT we.exercise_id, e.exercise_type, e.equipment
                 FROM workout_exercises we
                 JOIN exercises e ON e.id = we.exercise_id
                 WHERE we.workout_id = ?1",
            )?;
            let rows = stmt.query_map(params![workout_id], |r| {
                Ok((
                    r.get::<_, String>(0)?,
                    r.get::<_, String>(1)?,
                    r.get::<_, String>(2)?,
                ))
            })?;
            let mut out = Vec::new();
            for r in rows {
                out.push(r?);
            }
            out
        };

        if workout_exercises.is_empty() {
            return Ok(Vec::new());
        }

        // 1. Muscle recovery lookup (excluding current in-progress workout)
        let mut last_trained_map: HashMap<String, String> = HashMap::new();
        {
            let mut stmt = conn.prepare(
                "SELECT em.muscle_group_id, MAX(COALESCE(w.ended_at, w.started_at))
                 FROM workout_sets ws
                 JOIN workout_exercises we ON ws.workout_exercise_id = we.id
                 JOIN workouts w ON we.workout_id = w.id
                 JOIN exercise_muscles em ON we.exercise_id = em.exercise_id
                 WHERE w.status = 'completed'
                   AND w.id != ?1
                   AND ws.is_completed = 1
                   AND ws.set_type != 'warmup'
                 GROUP BY em.muscle_group_id",
            )?;
            let rows = stmt.query_map(params![workout_id], |r| {
                Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?))
            })?;
            for r in rows {
                let (mg, ts) = r?;
                last_trained_map.insert(mg, ts);
            }
        }

        let mut sets_72h_map: HashMap<String, f64> = HashMap::new();
        {
            let mut stmt = conn.prepare(
                "SELECT em.muscle_group_id,
                        SUM(CASE WHEN em.role = 'primary' THEN 1.0 ELSE ?1 END)
                 FROM workout_sets ws
                 JOIN workout_exercises we ON ws.workout_exercise_id = we.id
                 JOIN workouts w ON we.workout_id = w.id
                 JOIN exercise_muscles em ON we.exercise_id = em.exercise_id
                 WHERE w.status = 'completed'
                   AND w.id != ?2
                   AND ws.is_completed = 1
                   AND ws.set_type != 'warmup'
                   AND COALESCE(w.ended_at, w.started_at) >= ?3
                 GROUP BY em.muscle_group_id",
            )?;
            let rows = stmt.query_map(params![sec_factor, workout_id, cutoff_72h], |r| {
                Ok((r.get::<_, String>(0)?, r.get::<_, f64>(1)?))
            })?;
            for r in rows {
                let (mg, sets) = r?;
                sets_72h_map.insert(mg, sets);
            }
        }

        // Primary muscles per exercise
        let mut primary_muscles_map: HashMap<String, Vec<(String, String)>> = HashMap::new();
        {
            let mut stmt = conn.prepare(
                "SELECT em.exercise_id, mg.id, mg.name
                 FROM exercise_muscles em
                 JOIN muscle_groups mg ON mg.id = em.muscle_group_id
                 WHERE em.role = 'primary'
                   AND em.exercise_id IN (
                     SELECT DISTINCT exercise_id FROM workout_exercises WHERE workout_id = ?1
                   )",
            )?;
            let rows = stmt.query_map(params![workout_id], |r| {
                Ok((
                    r.get::<_, String>(0)?,
                    r.get::<_, String>(1)?,
                    r.get::<_, String>(2)?,
                ))
            })?;
            for r in rows {
                let (ex_id, mg_id, mg_name) = r?;
                primary_muscles_map
                    .entry(ex_id)
                    .or_default()
                    .push((mg_id, mg_name));
            }
        }

        // Routine rep targets per exercise (first working set range)
        let mut routine_targets: HashMap<String, (Option<i64>, Option<i64>)> = HashMap::new();
        if let Some(ref rid) = routine_id {
            let mut stmt = conn.prepare(
                "SELECT re.exercise_id, rs.target_reps_min, rs.target_reps_max
                 FROM routine_sets rs
                 JOIN routine_exercises re ON re.id = rs.routine_exercise_id
                 WHERE re.routine_id = ?1 AND rs.set_type != 'warmup'
                 ORDER BY re.sort_order ASC, rs.set_index ASC",
            )?;
            let rows = stmt.query_map(params![rid], |r| {
                Ok((
                    r.get::<_, String>(0)?,
                    r.get::<_, Option<i64>>(1)?,
                    r.get::<_, Option<i64>>(2)?,
                ))
            })?;
            for r in rows {
                let (ex_id, rmin, rmax) = r?;
                routine_targets.entry(ex_id).or_insert((rmin, rmax));
            }
        }

        // Last 3 completed sessions per exercise
        let mut session_stmt = conn.prepare(
            "SELECT we.id, COALESCE(w.ended_at, w.started_at)
             FROM workout_exercises we
             JOIN workouts w ON w.id = we.workout_id
             WHERE we.exercise_id = ?1
               AND w.status = 'completed'
               AND w.id != ?2
               AND EXISTS (
                 SELECT 1 FROM workout_sets ws
                 WHERE ws.workout_exercise_id = we.id
                   AND ws.is_completed = 1
                   AND ws.set_type != 'warmup'
               )
             ORDER BY w.started_at DESC
             LIMIT 3",
        )?;

        let mut set_stmt = conn.prepare(
            "SELECT weight_kg, reps, rpe, e1rm_kg
             FROM workout_sets
             WHERE workout_exercise_id = ?1
               AND is_completed = 1
               AND set_type != 'warmup'
             ORDER BY set_index ASC",
        )?;

        let mut advice = Vec::new();

        for (ex_id, ex_type, equipment) in workout_exercises {
            // Compute bottleneck primary muscle recovery %
            let mut worst_recovery_pct = 100_u32;
            let mut worst_muscle_name: Option<String> = None;
            let mut worst_hours_since: Option<f64> = None;

            if let Some(p_muscles) = primary_muscles_map.get(&ex_id) {
                for (mg_id, mg_name) in p_muscles {
                    let sets_72h = sets_72h_map.get(mg_id).copied().unwrap_or(0.0);
                    let hours_since = last_trained_map.get(mg_id).and_then(|ts| {
                        DateTime::parse_from_rfc3339(ts)
                            .ok()
                            .map(|dt| ((now.timestamp() - dt.timestamp()).max(0) as f64) / 3600.0)
                    });
                    let rec_pct: u32 = match hours_since {
                        None => 100,
                        Some(hours) => {
                            let target_hours = (36.0 + sets_72h * 4.5).clamp(36.0, 96.0);
                            ((hours / target_hours) * 100.0).clamp(0.0, 100.0).round() as u32
                        }
                    };
                    if worst_muscle_name.is_none() || rec_pct < worst_recovery_pct {
                        worst_recovery_pct = rec_pct;
                        worst_muscle_name = Some(mg_name.clone());
                        worst_hours_since = hours_since;
                    }
                }
            }

            let session_ids: Vec<(String, String)> = session_stmt
                .query_map(params![ex_id, workout_id], |r| {
                    Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?))
                })?
                .collect::<Result<Vec<_>, _>>()?;

            let mut recent_sessions = Vec::with_capacity(session_ids.len());
            for (we_id, ts) in session_ids {
                let days_ago = DateTime::parse_from_rfc3339(&ts)
                    .ok()
                    .map(|dt| ((now.timestamp() - dt.timestamp()).max(0) as f64) / 86400.0)
                    .unwrap_or(3.0);

                let working_sets: Vec<SessionSetSummary> = set_stmt
                    .query_map(params![we_id], |r| {
                        Ok(SessionSetSummary {
                            weight_kg: r.get(0)?,
                            reps: r.get(1)?,
                            rpe: r.get(2)?,
                            e1rm_kg: r.get(3)?,
                        })
                    })?
                    .collect::<Result<Vec<_>, _>>()?;

                recent_sessions.push(RecentExerciseSession {
                    days_ago,
                    working_sets,
                });
            }

            let (target_reps_min, target_reps_max) =
                routine_targets.get(&ex_id).copied().unwrap_or((None, None));

            let input = OverloadInput {
                exercise_id: ex_id,
                exercise_type: ex_type,
                equipment,
                primary_muscle_name: worst_muscle_name,
                primary_muscle_recovery_pct: worst_recovery_pct,
                primary_muscle_hours_since: worst_hours_since,
                target_reps_min,
                target_reps_max,
                recent_sessions,
            };

            if let Some(rec) = evaluate_overload(&input) {
                advice.push(rec);
            }
        }

        Ok(advice)
    })
}
