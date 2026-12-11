use std::collections::{HashMap, HashSet};

use rusqlite::{Connection, OptionalExtension, params};
use uuid::Uuid;

use crate::error::AppResult;

pub const DEFAULT_FALLBACK_BODYWEIGHT_KG: f64 = 75.0;

pub fn calculate_e1rm(effective_weight_kg: f64, reps: i64, formula: &str) -> Option<f64> {
    if effective_weight_kg <= 0.0 || reps <= 0 {
        return None;
    }
    if reps == 1 {
        return Some(round2(effective_weight_kg));
    }
    let val = match formula {
        "brzycki" => {
            let denom = (37 - reps.min(36)) as f64;
            if denom <= 0.0 {
                effective_weight_kg
            } else {
                effective_weight_kg * (36.0 / denom)
            }
        }
        _ => effective_weight_kg * (1.0 + (reps as f64) / 30.0),
    };
    Some(round2(val))
}

pub fn round2(v: f64) -> f64 {
    (v * 100.0).round() / 100.0
}

pub fn resolve_bodyweight_kg(conn: &Connection, at_iso: &str) -> AppResult<f64> {
    let bw: Option<f64> = conn
        .query_row(
            "SELECT value_canonical
             FROM body_measurements
             WHERE metric_id = 'body_weight' AND recorded_at <= ?1
             ORDER BY recorded_at DESC
             LIMIT 1",
            params![at_iso],
            |row| row.get(0),
        )
        .optional()?;

    Ok(bw.unwrap_or(DEFAULT_FALLBACK_BODYWEIGHT_KG))
}

pub fn resolve_effective_weight_kg(
    exercise_type: &str,
    input_weight_kg: Option<f64>,
    bodyweight_kg: f64,
) -> Option<f64> {
    match exercise_type {
        "weight_reps" => input_weight_kg.filter(|w| *w >= 0.0),
        "bodyweight_reps" => Some(bodyweight_kg),
        "bodyweight_weighted" => Some(bodyweight_kg + input_weight_kg.unwrap_or(0.0).max(0.0)),
        "bodyweight_assisted" => {
            Some((bodyweight_kg - input_weight_kg.unwrap_or(0.0).max(0.0)).max(0.0))
        }
        _ => None,
    }
}

/// Retroactively recomputes all Personal Records for the given exercise IDs
/// across all completed workouts, keeping `personal_records` 100% consistent
/// after workout completions, edits, or deletions.
pub fn recalculate_prs_for_exercises(
    tx: &rusqlite::Transaction<'_>,
    exercise_ids: &HashSet<String>,
) -> AppResult<()> {
    for exercise_id in exercise_ids {
        tx.execute(
            "DELETE FROM personal_records WHERE exercise_id = ?1",
            params![exercise_id],
        )?;

        struct SetStreamRow {
            workout_id: String,
            workout_started_at: String,
            set_id: String,
            effective_weight_kg: Option<f64>,
            reps: Option<i64>,
            e1rm_kg: Option<f64>,
            set_volume_kg: Option<f64>,
        }

        let rows: Vec<SetStreamRow> = {
            let mut stmt = tx.prepare(
                "SELECT w.id, w.started_at, ws.id, ws.effective_weight_kg, ws.reps, ws.e1rm_kg, ws.set_volume_kg
                 FROM workout_sets ws
                 JOIN workout_exercises we ON ws.workout_exercise_id = we.id
                 JOIN workouts w ON we.workout_id = w.id
                 WHERE we.exercise_id = ?1
                   AND w.status = 'completed'
                   AND ws.is_completed = 1
                   AND ws.set_type != 'warmup'
                 ORDER BY w.started_at ASC, we.sort_order ASC, ws.set_index ASC",
            )?;

            let mapped = stmt.query_map(params![exercise_id], |row| {
                Ok(SetStreamRow {
                    workout_id: row.get(0)?,
                    workout_started_at: row.get(1)?,
                    set_id: row.get(2)?,
                    effective_weight_kg: row.get(3)?,
                    reps: row.get(4)?,
                    e1rm_kg: row.get(5)?,
                    set_volume_kg: row.get(6)?,
                })
            })?;

            let mut out = Vec::new();
            for item in mapped {
                out.push(item?);
            }
            out
        };

        // Track running maxima for set-level records
        let mut best_weight: Option<(f64, String)> = None;
        let mut best_e1rm: Option<(f64, String)> = None;
        let mut best_set_vol: Option<(f64, String)> = None;
        let mut best_reps: Option<(f64, String)> = None;

        // Track per-workout session volume for max_session_volume
        let mut session_order: Vec<(String, String)> = Vec::new();
        let mut session_volumes: HashMap<String, f64> = HashMap::new();

        for row in &rows {
            if !session_volumes.contains_key(&row.workout_id) {
                session_order.push((row.workout_id.clone(), row.workout_started_at.clone()));
            }
            if let Some(sv) = row.set_volume_kg {
                *session_volumes.entry(row.workout_id.clone()).or_insert(0.0) += sv;
            }

            if let Some(w) = row.effective_weight_kg.filter(|v| *v > 0.0) {
                if best_weight.as_ref().map_or(true, |(prev, _)| w > *prev) {
                    let prev_val = best_weight.as_ref().map(|(p, _)| *p);
                    if let Some((_, ref prev_id)) = best_weight {
                        tx.execute(
                            "UPDATE personal_records SET is_current = 0 WHERE id = ?1",
                            params![prev_id],
                        )?;
                    }
                    let pr_id = Uuid::now_v7().to_string();
                    tx.execute(
                        "INSERT INTO personal_records
                         (id, exercise_id, workout_id, workout_set_id, record_type, value, previous_value, achieved_at, is_current)
                         VALUES (?1, ?2, ?3, ?4, 'max_weight', ?5, ?6, ?7, 1)",
                        params![
                            pr_id,
                            exercise_id,
                            row.workout_id,
                            row.set_id,
                            round2(w),
                            prev_val,
                            row.workout_started_at
                        ],
                    )?;
                    best_weight = Some((round2(w), pr_id));
                }
            }

            // Guardrail: exclude >15 rep endurance sets from max_e1rm PRs
            if let (Some(e1rm), Some(reps)) = (row.e1rm_kg.filter(|v| *v > 0.0), row.reps) {
                if reps <= 15 && best_e1rm.as_ref().map_or(true, |(prev, _)| e1rm > *prev) {
                    let prev_val = best_e1rm.as_ref().map(|(p, _)| *p);
                    if let Some((_, ref prev_id)) = best_e1rm {
                        tx.execute(
                            "UPDATE personal_records SET is_current = 0 WHERE id = ?1",
                            params![prev_id],
                        )?;
                    }
                    let pr_id = Uuid::now_v7().to_string();
                    tx.execute(
                        "INSERT INTO personal_records
                         (id, exercise_id, workout_id, workout_set_id, record_type, value, previous_value, achieved_at, is_current)
                         VALUES (?1, ?2, ?3, ?4, 'max_e1rm', ?5, ?6, ?7, 1)",
                        params![
                            pr_id,
                            exercise_id,
                            row.workout_id,
                            row.set_id,
                            round2(e1rm),
                            prev_val,
                            row.workout_started_at
                        ],
                    )?;
                    best_e1rm = Some((round2(e1rm), pr_id));
                }
            }

            if let Some(sv) = row.set_volume_kg.filter(|v| *v > 0.0) {
                if best_set_vol.as_ref().map_or(true, |(prev, _)| sv > *prev) {
                    let prev_val = best_set_vol.as_ref().map(|(p, _)| *p);
                    if let Some((_, ref prev_id)) = best_set_vol {
                        tx.execute(
                            "UPDATE personal_records SET is_current = 0 WHERE id = ?1",
                            params![prev_id],
                        )?;
                    }
                    let pr_id = Uuid::now_v7().to_string();
                    tx.execute(
                        "INSERT INTO personal_records
                         (id, exercise_id, workout_id, workout_set_id, record_type, value, previous_value, achieved_at, is_current)
                         VALUES (?1, ?2, ?3, ?4, 'max_set_volume', ?5, ?6, ?7, 1)",
                        params![
                            pr_id,
                            exercise_id,
                            row.workout_id,
                            row.set_id,
                            round2(sv),
                            prev_val,
                            row.workout_started_at
                        ],
                    )?;
                    best_set_vol = Some((round2(sv), pr_id));
                }
            }

            if let Some(reps) = row.reps.filter(|r| *r > 0) {
                let reps_f = reps as f64;
                if best_reps.as_ref().map_or(true, |(prev, _)| reps_f > *prev) {
                    let prev_val = best_reps.as_ref().map(|(p, _)| *p);
                    if let Some((_, ref prev_id)) = best_reps {
                        tx.execute(
                            "UPDATE personal_records SET is_current = 0 WHERE id = ?1",
                            params![prev_id],
                        )?;
                    }
                    let pr_id = Uuid::now_v7().to_string();
                    tx.execute(
                        "INSERT INTO personal_records
                         (id, exercise_id, workout_id, workout_set_id, record_type, value, previous_value, achieved_at, is_current)
                         VALUES (?1, ?2, ?3, ?4, 'max_reps', ?5, ?6, ?7, 1)",
                        params![
                            pr_id,
                            exercise_id,
                            row.workout_id,
                            row.set_id,
                            reps_f,
                            prev_val,
                            row.workout_started_at
                        ],
                    )?;
                    best_reps = Some((reps_f, pr_id));
                }
            }
        }

        // Session volume PRs
        let mut best_session_vol: Option<(f64, String)> = None;
        for (workout_id, started_at) in session_order {
            let vol = round2(*session_volumes.get(&workout_id).unwrap_or(&0.0));
            if vol > 0.0 && best_session_vol.as_ref().map_or(true, |(prev, _)| vol > *prev) {
                let prev_val = best_session_vol.as_ref().map(|(p, _)| *p);
                if let Some((_, ref prev_id)) = best_session_vol {
                    tx.execute(
                        "UPDATE personal_records SET is_current = 0 WHERE id = ?1",
                        params![prev_id],
                    )?;
                }
                let pr_id = Uuid::now_v7().to_string();
                tx.execute(
                    "INSERT INTO personal_records
                     (id, exercise_id, workout_id, workout_set_id, record_type, value, previous_value, achieved_at, is_current)
                     VALUES (?1, ?2, ?3, NULL, 'max_session_volume', ?4, ?5, ?6, 1)",
                    params![pr_id, exercise_id, workout_id, vol, prev_val, started_at],
                )?;
                best_session_vol = Some((vol, pr_id));
            }
        }
    }

    Ok(())
}

/// Recomputes `e1rm_kg` for every workout set using the given formula,
/// then recalculates all Personal Records across every exercise that has
/// completed workouts.
pub fn recalculate_all_e1rms_and_prs(conn: &mut Connection, formula: &str) -> AppResult<()> {
    let tx = conn.transaction()?;

    let sets: Vec<(String, String, Option<f64>, Option<i64>)> = {
        let mut stmt = tx.prepare(
            "SELECT id, set_type, effective_weight_kg, reps FROM workout_sets",
        )?;
        let rows = stmt.query_map([], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)))?;
        let mut out = Vec::new();
        for r in rows {
            out.push(r?);
        }
        out
    };

    {
        let mut upd = tx.prepare("UPDATE workout_sets SET e1rm_kg = ?1 WHERE id = ?2")?;
        for (set_id, set_type, eff_w, reps) in sets {
            let new_e1rm = match (eff_w, reps) {
                (Some(w), Some(r)) if set_type != "warmup" => calculate_e1rm(w, r, formula),
                _ => None,
            };
            upd.execute(params![new_e1rm, set_id])?;
        }
    }

    let exercise_ids: HashSet<String> = {
        let mut stmt = tx.prepare(
            "SELECT DISTINCT we.exercise_id
             FROM workout_exercises we
             JOIN workouts w ON w.id = we.workout_id
             WHERE w.status = 'completed'",
        )?;
        let rows = stmt.query_map([], |r| r.get(0))?;
        let mut set = HashSet::new();
        for r in rows {
            set.insert(r?);
        }
        set
    };

    recalculate_prs_for_exercises(&tx, &exercise_ids)?;
    tx.commit()?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::Database;

    #[test]
    fn e1rm_formulas_match_expected() {
        assert_eq!(calculate_e1rm(100.0, 1, "epley"), Some(100.0));
        assert_eq!(calculate_e1rm(100.0, 10, "epley"), Some(133.33));
        assert_eq!(calculate_e1rm(100.0, 10, "brzycki"), Some(133.33));
        assert_eq!(calculate_e1rm(0.0, 10, "epley"), None);
    }

    #[test]
    fn recalculates_historical_e1rm_and_prs_on_formula_switch() {
        let db = Database::open_in_memory().expect("db init");
        db.with_conn(|conn| {
            let now = "2026-12-01T10:00:00Z";
            conn.execute(
                "INSERT INTO workouts (id, title, status, started_at, ended_at, duration_seconds, total_volume_kg, total_working_sets, total_reps, created_at, updated_at)
                 VALUES ('w1', 'Push', 'completed', ?1, ?1, 3600, 1200, 1, 12, ?1, ?1)",
                params![now],
            )?;
            conn.execute(
                "INSERT INTO workout_exercises (id, workout_id, exercise_id, sort_order)
                 VALUES ('we1', 'w1', 'ex-barbell-bench-press', 0)",
                [],
            )?;
            // 100kg x 12: Epley = 140.0, Brzycki = 144.0
            let epley = calculate_e1rm(100.0, 12, "epley");
            conn.execute(
                "INSERT INTO workout_sets (id, workout_exercise_id, set_index, set_type, weight_kg, reps, effective_weight_kg, e1rm_kg, set_volume_kg, is_completed)
                 VALUES ('ws1', 'we1', 0, 'normal', 100.0, 12, 100.0, ?1, 1200.0, 1)",
                params![epley],
            )?;

            recalculate_all_e1rms_and_prs(conn, "brzycki")?;

            let stored_e1rm: f64 = conn.query_row(
                "SELECT e1rm_kg FROM workout_sets WHERE id = 'ws1'",
                [],
                |r| r.get(0),
            )?;
            let pr_e1rm: f64 = conn.query_row(
                "SELECT value FROM personal_records WHERE exercise_id = 'ex-barbell-bench-press' AND record_type = 'max_e1rm' AND is_current = 1",
                [],
                |r| r.get(0),
            )?;
            assert_eq!(stored_e1rm, 144.0);
            assert_eq!(pr_e1rm, 144.0);
            Ok(())
        })
        .expect("recalc should succeed");
    }
}
