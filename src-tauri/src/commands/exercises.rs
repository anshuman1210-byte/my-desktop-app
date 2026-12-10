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
    pub primary_muscles: Vec<String>,
    pub secondary_muscles: Vec<String>,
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
    if name.is_empty() {
        return Err(AppError::Validation("Exercise name is required".to_string()));
    }
    if payload.primary_muscles.is_empty() {
        return Err(AppError::Validation(
            "Select at least one primary muscle group".to_string(),
        ));
    }

    let id = Uuid::now_v7().to_string();
    let now = Utc::now().to_rfc3339();

    db.with_conn(|conn| {
        let tx = conn.transaction()?;

        tx.execute(
            "INSERT INTO exercises
             (id, name, equipment, exercise_type, instructions, default_rest_sec,
              weight_unit_override, is_custom, is_archived, created_at, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, NULL, 1, 0, ?7, ?7)",
            params![
                id,
                name,
                payload.equipment,
                payload.exercise_type,
                payload.instructions,
                payload.default_rest_sec,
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
        instructions: payload.instructions,
        default_rest_sec: payload.default_rest_sec,
        weight_unit_override: None,
        is_custom: true,
        primary_muscles: payload.primary_muscles,
        secondary_muscles: payload.secondary_muscles,
    })
}
