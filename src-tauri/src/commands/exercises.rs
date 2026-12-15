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
pub struct MuscleGroupDto {
    pub id: String,
    pub name: String,
    pub region: String,
    pub body_side: String,
    pub svg_key: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ExerciseDto {
    pub id: String,
    pub name: String,
    pub equipment: String,
    pub exercise_type: String,
    pub instructions: Option<String>,
    pub default_rest_sec: Option<i64>,
    pub weight_unit_override: Option<String>,
    pub is_custom: bool,
    pub primary_muscles: Vec<String>,
    pub secondary_muscles: Vec<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CreateCustomExercisePayload {
    pub name: String,
    pub equipment: String,
    pub exercise_type: String,
    pub instructions: Option<String>,
    pub default_rest_sec: Option<i64>,
    #[serde(default)]
    pub weight_unit_override: Option<String>,
    pub primary_muscles: Vec<String>,
    pub secondary_muscles: Vec<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateExercisePayload {
    pub id: String,
    pub name: Option<String>,
    pub equipment: Option<String>,
    pub exercise_type: Option<String>,
    pub instructions: Option<String>,
    pub default_rest_sec: Option<i64>,
    pub weight_unit_override: Option<String>,
    pub primary_muscles: Option<Vec<String>>,
    pub secondary_muscles: Option<Vec<String>>,
}

#[tauri::command]
pub fn exercise_list_muscles(db: State<'_, Database>) -> AppResult<Vec<MuscleGroupDto>> {
    db.with_conn(|conn| {
        let mut stmt = conn.prepare(
            "SELECT id, name, region, body_side, svg_key
             FROM muscle_groups
             ORDER BY region, name",
        )?;

        let rows = stmt.query_map([], |row| {
            Ok(MuscleGroupDto {
                id: row.get(0)?,
                name: row.get(1)?,
                region: row.get(2)?,
                body_side: row.get(3)?,
                svg_key: row.get(4)?,
            })
        })?;

        let mut items = Vec::new();
        for row in rows {
            items.push(row?);
        }
        Ok(items)
    })
}

#[tauri::command]
pub fn exercise_search(
    db: State<'_, Database>,
    query: Option<String>,
    muscle_group_id: Option<String>,
    equipment: Option<String>,
) -> AppResult<Vec<ExerciseDto>> {
    let q = query.unwrap_or_default().trim().to_lowercase();
    let muscle_filter = muscle_group_id.filter(|s| !s.trim().is_empty());
    let equip_filter = equipment.filter(|s| !s.trim().is_empty());

    db.with_conn(|conn| {
        // Load muscle mappings in a single pass for fast O(1) attachment
        let mut muscle_map: HashMap<String, (Vec<String>, Vec<String>)> = HashMap::new();
        {
            let mut m_stmt = conn.prepare(
                "SELECT exercise_id, muscle_group_id, role FROM exercise_muscles",
            )?;
            let m_rows = m_stmt.query_map([], |row| {
                Ok((
                    row.get::<_, String>(0)?,
                    row.get::<_, String>(1)?,
                    row.get::<_, String>(2)?,
                ))
            })?;

            for m_row in m_rows {
                let (ex_id, mg_id, role) = m_row?;
                let entry = muscle_map.entry(ex_id).or_default();
                if role == "primary" {
                    entry.0.push(mg_id);
                } else {
                    entry.1.push(mg_id);
                }
            }
        }

        let mut stmt = conn.prepare(
            "SELECT id, name, equipment, exercise_type, instructions,
                    default_rest_sec, weight_unit_override, is_custom
             FROM exercises
             WHERE is_archived = 0
             ORDER BY is_custom DESC, name COLLATE NOCASE ASC",
        )?;

        let rows = stmt.query_map([], |row| {
            Ok((
                row.get::<_, String>(0)?,
                row.get::<_, String>(1)?,
                row.get::<_, String>(2)?,
                row.get::<_, String>(3)?,
                row.get::<_, Option<String>>(4)?,
                row.get::<_, Option<i64>>(5)?,
                row.get::<_, Option<String>>(6)?,
                row.get::<_, i64>(7)? != 0,
            ))
        })?;

        let mut results = Vec::new();
        for row in rows {
            let (
                id,
                name,
                equip,
                ex_type,
                instructions,
                default_rest_sec,
                weight_unit_override,
                is_custom,
            ) = row?;

            if !q.is_empty() && !name.to_lowercase().contains(&q) {
                continue;
            }
            if let Some(ref ef) = equip_filter {
                if &equip != ef {
                    continue;
                }
            }

            let (primary_muscles, secondary_muscles) =
                muscle_map.remove(&id).unwrap_or_default();

            if let Some(ref mf) = muscle_filter {
                if !primary_muscles.contains(mf) && !secondary_muscles.contains(mf) {
                    continue;
                }
            }

            results.push(ExerciseDto {
                id,
                name,
                equipment: equip,
                exercise_type: ex_type,
                instructions,
                default_rest_sec,
                weight_unit_override,
                is_custom,
                primary_muscles,
                secondary_muscles,
            });
        }

        Ok(results)
    })
}

#[tauri::command]
pub fn exercise_create_custom(
    db: State<'_, Database>,
    payload: CreateCustomExercisePayload,
) -> AppResult<ExerciseDto> {
    let name = payload.name.trim().to_string();
    if name.is_empty() || name.chars().count() > 100 {
        return Err(AppError::Validation(
            "Exercise name must be between 1 and 100 characters".to_string(),
        ));
    }
    if !matches!(
        payload.equipment.as_str(),
        "barbell"
            | "dumbbell"
            | "machine"
            | "cable"
            | "bodyweight"
            | "kettlebell"
            | "band"
            | "smith_machine"
            | "ez_bar"
            | "trap_bar"
            | "other"
    ) {
        return Err(AppError::Validation("Invalid equipment type".to_string()));
    }
    if !matches!(
        payload.exercise_type.as_str(),
        "weight_reps"
            | "bodyweight_reps"
            | "bodyweight_weighted"
            | "bodyweight_assisted"
            | "duration"
            | "distance_duration"
    ) {
        return Err(AppError::Validation("Invalid exercise type".to_string()));
    }
    if let Some(rest) = payload.default_rest_sec {
        if !(5..=3600).contains(&rest) {
            return Err(AppError::Validation(
                "Default rest time must be between 5 and 3600 seconds".to_string(),
            ));
        }
    }
    if payload.primary_muscles.is_empty() {
        return Err(AppError::Validation(
            "Select at least one primary muscle group".to_string(),
        ));
    }

    let unit_override = payload
        .weight_unit_override
        .filter(|u| !u.trim().is_empty());
    if let Some(ref u) = unit_override {
        if !matches!(u.as_str(), "kg" | "lb") {
            return Err(AppError::Validation(
                "Weight unit override must be 'kg' or 'lb'".to_string(),
            ));
        }
    }
    let cleaned_instructions = payload.instructions.and_then(|s| {
        let t = s.trim().to_string();
        if t.is_empty() { None } else { Some(t) }
    });
    if let Some(ref instr) = cleaned_instructions {
        if instr.chars().count() > 4000 {
            return Err(AppError::Validation(
                "Exercise instructions cannot exceed 4000 characters".to_string(),
            ));
        }
    }

    let id = Uuid::now_v7().to_string();
    let now = Utc::now().to_rfc3339();

    db.with_conn(|conn| {
        let tx = conn.transaction()?;

        tx.execute(
            "INSERT INTO exercises
             (id, name, equipment, exercise_type, instructions, default_rest_sec,
              weight_unit_override, is_custom, is_archived, created_at, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, 1, 0, ?8, ?8)",
            params![
                id,
                name,
                payload.equipment,
                payload.exercise_type,
                cleaned_instructions,
                payload.default_rest_sec,
                unit_override,
                now
            ],
        )?;

        for mg in &payload.primary_muscles {
            tx.execute(
                "INSERT OR IGNORE INTO exercise_muscles (exercise_id, muscle_group_id, role)
                 VALUES (?1, ?2, 'primary')",
                params![id, mg],
            )?;
        }

        for mg in &payload.secondary_muscles {
            if !payload.primary_muscles.contains(mg) {
                tx.execute(
                    "INSERT OR IGNORE INTO exercise_muscles (exercise_id, muscle_group_id, role)
                     VALUES (?1, ?2, 'secondary')",
                    params![id, mg],
                )?;
            }
        }

        tx.commit()?;
        Ok(())
    })?;

    Ok(ExerciseDto {
        id,
        name,
        equipment: payload.equipment,
        exercise_type: payload.exercise_type,
        instructions: cleaned_instructions,
        default_rest_sec: payload.default_rest_sec,
        weight_unit_override: unit_override,
        is_custom: true,
        primary_muscles: payload.primary_muscles,
        secondary_muscles: payload.secondary_muscles,
    })
}

#[tauri::command]
pub fn exercise_update(
    db: State<'_, Database>,
    payload: UpdateExercisePayload,
) -> AppResult<ExerciseDto> {
    let unit_override = payload
        .weight_unit_override
        .filter(|u| !u.trim().is_empty());
    if let Some(ref u) = unit_override {
        if !matches!(u.as_str(), "kg" | "lb") {
            return Err(AppError::Validation(
                "Weight unit override must be 'kg' or 'lb'".to_string(),
            ));
        }
    }

    let now = Utc::now().to_rfc3339();
    db.with_conn(|conn| {
        let tx = conn.transaction()?;

        let (curr_name, curr_eq, curr_type, curr_instr, is_custom): (
            String,
            String,
            String,
            Option<String>,
            bool,
        ) = tx
            .query_row(
                "SELECT name, equipment, exercise_type, instructions, is_custom
                 FROM exercises WHERE id = ?1",
                params![payload.id],
                |r| {
                    Ok((
                        r.get(0)?,
                        r.get(1)?,
                        r.get(2)?,
                        r.get(3)?,
                        r.get::<_, i64>(4)? != 0,
                    ))
                },
            )
            .map_err(|_| AppError::NotFound(format!("Exercise {} not found", payload.id)))?;

        if is_custom {
            let next_name = payload
                .name
                .map(|n| n.trim().to_string())
                .filter(|n| !n.is_empty())
                .unwrap_or(curr_name);
            let next_eq = payload.equipment.unwrap_or(curr_eq);
            let next_type = payload.exercise_type.unwrap_or(curr_type);
            let next_instr = payload.instructions.and_then(|s| {
                let t = s.trim().to_string();
                if t.is_empty() { None } else { Some(t) }
            });

            tx.execute(
                "UPDATE exercises
                 SET name = ?1,
                     equipment = ?2,
                     exercise_type = ?3,
                     instructions = ?4,
                     default_rest_sec = ?5,
                     weight_unit_override = ?6,
                     updated_at = ?7
                 WHERE id = ?8",
                params![
                    next_name,
                    next_eq,
                    next_type,
                    next_instr,
                    payload.default_rest_sec,
                    unit_override,
                    now,
                    payload.id
                ],
            )?;

            if let Some(ref primaries) = payload.primary_muscles {
                if primaries.is_empty() {
                    return Err(AppError::Validation(
                        "Select at least one primary muscle group".to_string(),
                    ));
                }
                tx.execute(
                    "DELETE FROM exercise_muscles WHERE exercise_id = ?1",
                    params![payload.id],
                )?;
                for mg in primaries {
                    tx.execute(
                        "INSERT OR IGNORE INTO exercise_muscles (exercise_id, muscle_group_id, role)
                         VALUES (?1, ?2, 'primary')",
                        params![payload.id, mg],
                    )?;
                }
                for mg in payload.secondary_muscles.as_deref().unwrap_or(&[]) {
                    if !primaries.contains(mg) {
                        tx.execute(
                            "INSERT OR IGNORE INTO exercise_muscles (exercise_id, muscle_group_id, role)
                             VALUES (?1, ?2, 'secondary')",
                            params![payload.id, mg],
                        )?;
                    }
                }
            }
        } else {
            // Built-in exercises allow customizing rest default & weight unit override
            tx.execute(
                "UPDATE exercises
                 SET default_rest_sec = ?1,
                     weight_unit_override = ?2,
                     updated_at = ?3
                 WHERE id = ?4",
                params![payload.default_rest_sec, unit_override, now, payload.id],
            )?;
            let _ = curr_instr;
        }

        // Reload updated DTO
        let (name, equipment, exercise_type, instructions, default_rest_sec, weight_unit_override): (
            String,
            String,
            String,
            Option<String>,
            Option<i64>,
            Option<String>,
        ) = tx.query_row(
            "SELECT name, equipment, exercise_type, instructions, default_rest_sec, weight_unit_override
             FROM exercises WHERE id = ?1",
            params![payload.id],
            |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?, r.get(5)?)),
        )?;

        let mut primary_muscles = Vec::new();
        let mut secondary_muscles = Vec::new();
        {
            let mut m_stmt = tx.prepare(
                "SELECT muscle_group_id, role FROM exercise_muscles WHERE exercise_id = ?1",
            )?;
            let m_rows = m_stmt.query_map(params![payload.id], |r| {
                Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?))
            })?;
            for m in m_rows {
                let (mg, role) = m?;
                if role == "primary" {
                    primary_muscles.push(mg);
                } else {
                    secondary_muscles.push(mg);
                }
            }
        }

        tx.commit()?;
        Ok(ExerciseDto {
            id: payload.id,
            name,
            equipment,
            exercise_type,
            instructions,
            default_rest_sec,
            weight_unit_override,
            is_custom,
            primary_muscles,
            secondary_muscles,
        })
    })
}

#[tauri::command]
pub fn exercise_archive(db: State<'_, Database>, exercise_id: String) -> AppResult<()> {
    let now = Utc::now().to_rfc3339();
    db.with_conn(|conn| {
        let is_custom: bool = conn
            .query_row(
                "SELECT is_custom FROM exercises WHERE id = ?1",
                params![exercise_id],
                |r| Ok(r.get::<_, i64>(0)? != 0),
            )
            .map_err(|_| AppError::NotFound(format!("Exercise {exercise_id} not found")))?;

        if !is_custom {
            return Err(AppError::Validation(
                "Built-in exercises cannot be deleted".to_string(),
            ));
        }

        let usage_count: i64 = conn.query_row(
            "SELECT (SELECT COUNT(*) FROM workout_exercises WHERE exercise_id = ?1)
                  + (SELECT COUNT(*) FROM routine_exercises WHERE exercise_id = ?1)",
            params![exercise_id],
            |r| r.get(0),
        )?;

        if usage_count == 0 {
            conn.execute("DELETE FROM exercises WHERE id = ?1", params![exercise_id])?;
            crate::commands::sync::record_tombstone(conn, "exercise", &exercise_id)?;
        } else {
            conn.execute(
                "UPDATE exercises SET is_archived = 1, updated_at = ?1 WHERE id = ?2",
                params![now, exercise_id],
            )?;
        }
        Ok(())
    })
}
