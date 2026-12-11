use std::collections::{BTreeMap, HashMap, HashSet};

use chrono::{DateTime, Datelike, Duration, Local, NaiveDate, Utc};
use rusqlite::{OptionalExtension, params};
use serde::Serialize;
use tauri::State;

use crate::db::Database;
use crate::domain::pr_engine::round2;
use crate::error::AppResult;
use crate::io::settings::SettingsStore;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WeeklyVolumePoint {
    pub week_start: String,
    pub volume_kg: f64,
    pub working_sets: i64,
    pub workouts: i64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ConsistencyDayPoint {
    pub date: String,
    pub workouts: i64,
    pub volume_kg: f64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AnalyticsOverviewDto {
    pub total_workouts: i64,
    pub total_volume_kg: f64,
    pub total_working_sets: i64,
    pub total_duration_seconds: i64,
    pub avg_duration_seconds: i64,
    pub current_streak_weeks: i64,
    pub weekly_volume: Vec<WeeklyVolumePoint>,
    pub consistency_days: Vec<ConsistencyDayPoint>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MuscleVolumeDto {
    pub muscle_id: String,
    pub muscle_name: String,
    pub region: String,
    pub body_side: String,
    pub effective_sets: f64,
    pub primary_sets: i64,
    pub secondary_sets: i64,
    pub total_volume_kg: f64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ExerciseProgressPoint {
    pub date: String,
    pub workout_id: String,
    pub workout_title: String,
    pub best_e1rm_kg: f64,
    pub max_weight_kg: f64,
    pub best_set_volume_kg: f64,
    pub session_volume_kg: f64,
    pub total_reps: i64,
    pub best_duration_seconds: i64,
    pub total_duration_seconds: i64,
    pub total_distance_meters: f64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ExerciseProgressDto {
    pub exercise_id: String,
    pub exercise_type: String,
    pub total_sessions: i64,
    pub all_time_best_e1rm_kg: f64,
    pub all_time_max_weight_kg: f64,
    pub all_time_best_duration_seconds: i64,
    pub all_time_best_distance_meters: f64,
    pub latest_bodyweight_kg: Option<f64>,
    pub points: Vec<ExerciseProgressPoint>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PrLedgerItemDto {
    pub id: String,
    pub exercise_id: String,
    pub exercise_name: String,
    pub workout_id: String,
    pub workout_title: String,
    pub record_type: String,
    pub value: f64,
    pub previous_value: Option<f64>,
    pub achieved_at: String,
    pub is_current: bool,
}

fn cutoff_iso(days: Option<i64>) -> Option<String> {
    match days {
        Some(d) if d > 0 => Some((Utc::now() - Duration::days(d)).to_rfc3339()),
        _ => None,
    }
}

fn week_start_for(date: NaiveDate, week_starts_on: &str) -> NaiveDate {
    let offset = if week_starts_on == "sunday" {
        date.weekday().num_days_from_sunday() as i64
    } else {
        date.weekday().num_days_from_monday() as i64
    };
    date - Duration::days(offset)
}

#[tauri::command]
pub fn analytics_overview(
    db: State<'_, Database>,
    settings_store: State<'_, SettingsStore>,
    days: Option<i64>,
) -> AppResult<AnalyticsOverviewDto> {
    let settings = settings_store.get()?;
    let week_starts_on = settings.analytics.week_starts_on;
    let cutoff = cutoff_iso(days);

    db.with_conn(|conn| {
        let mut stmt = conn.prepare(
            "SELECT started_at, COALESCE(duration_seconds, 0), total_volume_kg, total_working_sets
             FROM workouts
             WHERE status = 'completed'
             ORDER BY started_at ASC",
        )?;

        let rows = stmt.query_map([], |r| {
            Ok((
                r.get::<_, String>(0)?,
                r.get::<_, i64>(1)?,
                r.get::<_, f64>(2)?,
                r.get::<_, i64>(3)?,
            ))
        })?;

        let mut total_workouts = 0_i64;
        let mut total_volume_kg = 0.0_f64;
        let mut total_working_sets = 0_i64;
        let mut total_duration_seconds = 0_i64;

        let mut weekly_map: BTreeMap<String, (f64, i64, i64)> = BTreeMap::new();
        let mut day_map: BTreeMap<String, (i64, f64)> = BTreeMap::new();
        let mut active_weeks: HashSet<NaiveDate> = HashSet::new();

        for r in rows {
            let (started_at, dur, vol, sets) = r?;
            if let Ok(dt) = DateTime::parse_from_rfc3339(&started_at) {
                let d = dt.with_timezone(&Local).date_naive();
                let wk = week_start_for(d, &week_starts_on);
                active_weeks.insert(wk);

                // Consistency map covers all days in local timezone regardless of chart range
                let day_key = d.format("%Y-%m-%d").to_string();
                let d_entry = day_map.entry(day_key).or_insert((0, 0.0));
                d_entry.0 += 1;
                d_entry.1 = round2(d_entry.1 + vol);

                if let Some(ref cut) = cutoff {
                    if &started_at < cut {
                        continue;
                    }
                }

                total_workouts += 1;
                total_volume_kg += vol;
                total_working_sets += sets;
                total_duration_seconds += dur;

                let wk_key = wk.format("%Y-%m-%d").to_string();
                let w_entry = weekly_map.entry(wk_key).or_insert((0.0, 0, 0));
                w_entry.0 = round2(w_entry.0 + vol);
                w_entry.1 += sets;
                w_entry.2 += 1;
            }
        }

        // Compute current weekly training streak (consecutive weeks with >=1 workout)
        let today = Local::now().date_naive();
        let mut cursor_week = week_start_for(today, &week_starts_on);
        if !active_weeks.contains(&cursor_week) {
            cursor_week -= Duration::days(7);
        }
        let mut current_streak_weeks = 0_i64;
        while active_weeks.contains(&cursor_week) {
            current_streak_weeks += 1;
            cursor_week -= Duration::days(7);
        }

        let avg_duration_seconds = if total_workouts > 0 {
            total_duration_seconds / total_workouts
        } else {
            0
        };

        let weekly_volume = weekly_map
            .into_iter()
            .map(|(week_start, (volume_kg, working_sets, workouts))| WeeklyVolumePoint {
                week_start,
                volume_kg,
                working_sets,
                workouts,
            })
            .collect();

        let consistency_days = day_map
            .into_iter()
            .map(|(date, (workouts, volume_kg))| ConsistencyDayPoint {
                date,
                workouts,
                volume_kg,
            })
            .collect();

        Ok(AnalyticsOverviewDto {
            total_workouts,
            total_volume_kg: round2(total_volume_kg),
            total_working_sets,
            total_duration_seconds,
            avg_duration_seconds,
            current_streak_weeks,
            weekly_volume,
            consistency_days,
        })
    })
}

#[tauri::command]
pub fn analytics_muscle_volume(
    db: State<'_, Database>,
    settings_store: State<'_, SettingsStore>,
    days: Option<i64>,
) -> AppResult<Vec<MuscleVolumeDto>> {
    let settings = settings_store.get()?;
    let secondary_factor = settings.analytics.secondary_muscle_factor.clamp(0.0, 1.0);
    let cutoff = cutoff_iso(days);

    db.with_conn(|conn| {
        let mut muscles: HashMap<String, MuscleVolumeDto> = HashMap::new();
        {
            let mut stmt =
                conn.prepare("SELECT id, name, region, body_side FROM muscle_groups")?;
            let rows = stmt.query_map([], |r| {
                Ok(MuscleVolumeDto {
                    muscle_id: r.get(0)?,
                    muscle_name: r.get(1)?,
                    region: r.get(2)?,
                    body_side: r.get(3)?,
                    effective_sets: 0.0,
                    primary_sets: 0,
                    secondary_sets: 0,
                    total_volume_kg: 0.0,
                })
            })?;
            for row in rows {
                let m = row?;
                muscles.insert(m.muscle_id.clone(), m);
            }
        }

        let sql = if cutoff.is_some() {
            "SELECT em.muscle_group_id, em.role, COALESCE(ws.set_volume_kg, 0)
             FROM workout_sets ws
             JOIN workout_exercises we ON ws.workout_exercise_id = we.id
             JOIN workouts w ON we.workout_id = w.id
             JOIN exercise_muscles em ON em.exercise_id = we.exercise_id
             WHERE w.status = 'completed'
               AND ws.is_completed = 1
               AND ws.set_type != 'warmup'
               AND w.started_at >= ?1"
        } else {
            "SELECT em.muscle_group_id, em.role, COALESCE(ws.set_volume_kg, 0)
             FROM workout_sets ws
             JOIN workout_exercises we ON ws.workout_exercise_id = we.id
             JOIN workouts w ON we.workout_id = w.id
             JOIN exercise_muscles em ON em.exercise_id = we.exercise_id
             WHERE w.status = 'completed'
               AND ws.is_completed = 1
               AND ws.set_type != 'warmup'"
        };

        let mut stmt = conn.prepare(sql)?;
        let mut accumulate = |mg_id: String, role: String, vol: f64| {
            if let Some(entry) = muscles.get_mut(&mg_id) {
                if role == "primary" {
                    entry.primary_sets += 1;
                    entry.effective_sets += 1.0;
                    entry.total_volume_kg += vol;
                } else {
                    entry.secondary_sets += 1;
                    entry.effective_sets += secondary_factor;
                    entry.total_volume_kg += vol * secondary_factor;
                }
            }
        };

        if let Some(ref cut) = cutoff {
            let rows = stmt.query_map(params![cut], |r| {
                Ok((
                    r.get::<_, String>(0)?,
                    r.get::<_, String>(1)?,
                    r.get::<_, f64>(2)?,
                ))
            })?;
            for r in rows {
                let (mg_id, role, vol) = r?;
                accumulate(mg_id, role, vol);
            }
        } else {
            let rows = stmt.query_map([], |r| {
                Ok((
                    r.get::<_, String>(0)?,
                    r.get::<_, String>(1)?,
                    r.get::<_, f64>(2)?,
                ))
            })?;
            for r in rows {
                let (mg_id, role, vol) = r?;
                accumulate(mg_id, role, vol);
            }
        }

        let mut out: Vec<MuscleVolumeDto> = muscles
            .into_values()
            .map(|mut m| {
                m.effective_sets = round2(m.effective_sets);
                m.total_volume_kg = round2(m.total_volume_kg);
                m
            })
            .collect();

        out.sort_by(|a, b| {
            b.effective_sets
                .partial_cmp(&a.effective_sets)
                .unwrap_or(std::cmp::Ordering::Equal)
                .then_with(|| a.muscle_name.cmp(&b.muscle_name))
        });

        Ok(out)
    })
}

#[tauri::command]
pub fn analytics_exercise_progress(
    db: State<'_, Database>,
    exercise_id: String,
    days: Option<i64>,
) -> AppResult<ExerciseProgressDto> {
    let cutoff = cutoff_iso(days);

    db.with_conn(|conn| {
        let exercise_type: String = conn
            .query_row(
                "SELECT exercise_type FROM exercises WHERE id = ?1",
                params![exercise_id],
                |r| r.get(0),
            )
            .unwrap_or_else(|_| "weight_reps".to_string());

        let mut stmt = conn.prepare(
            "SELECT w.id, w.title, w.started_at,
                    COALESCE(MAX(CASE WHEN COALESCE(ws.reps, 0) <= 15 THEN COALESCE(ws.e1rm_kg, 0) ELSE 0 END), 0),
                    COALESCE(MAX(COALESCE(ws.effective_weight_kg, 0)), 0),
                    COALESCE(MAX(COALESCE(ws.set_volume_kg, 0)), 0),
                    COALESCE(SUM(COALESCE(ws.set_volume_kg, 0)), 0),
                    COALESCE(SUM(COALESCE(ws.reps, 0)), 0),
                    COALESCE(MAX(COALESCE(ws.duration_seconds, 0)), 0),
                    COALESCE(SUM(COALESCE(ws.duration_seconds, 0)), 0),
                    COALESCE(SUM(COALESCE(ws.distance_meters, 0)), 0)
             FROM workout_sets ws
             JOIN workout_exercises we ON ws.workout_exercise_id = we.id
             JOIN workouts w ON we.workout_id = w.id
             WHERE we.exercise_id = ?1
               AND w.status = 'completed'
               AND ws.is_completed = 1
               AND ws.set_type != 'warmup'
             GROUP BY w.id
             ORDER BY w.started_at ASC",
        )?;

        let rows = stmt.query_map(params![exercise_id], |r| {
            Ok((
                r.get::<_, String>(0)?,
                r.get::<_, String>(1)?,
                r.get::<_, String>(2)?,
                round2(r.get::<_, f64>(3)?),
                round2(r.get::<_, f64>(4)?),
                round2(r.get::<_, f64>(5)?),
                round2(r.get::<_, f64>(6)?),
                r.get::<_, i64>(7)?,
                r.get::<_, i64>(8)?,
                r.get::<_, i64>(9)?,
                round2(r.get::<_, f64>(10)?),
            ))
        })?;

        let mut all_time_best_e1rm_kg = 0.0_f64;
        let mut all_time_max_weight_kg = 0.0_f64;
        let mut all_time_best_duration_seconds = 0_i64;
        let mut all_time_best_distance_meters = 0.0_f64;
        let mut total_sessions = 0_i64;
        let mut points = Vec::new();

        for row in rows {
            let (
                w_id,
                w_title,
                started_at,
                best_e1rm,
                max_w,
                best_sv,
                sess_vol,
                reps,
                best_dur,
                tot_dur,
                tot_dist,
            ) = row?;
            total_sessions += 1;
            if best_e1rm > all_time_best_e1rm_kg {
                all_time_best_e1rm_kg = best_e1rm;
            }
            if max_w > all_time_max_weight_kg {
                all_time_max_weight_kg = max_w;
            }
            if best_dur > all_time_best_duration_seconds {
                all_time_best_duration_seconds = best_dur;
            }
            if tot_dist > all_time_best_distance_meters {
                all_time_best_distance_meters = tot_dist;
            }

            if let Some(ref cut) = cutoff {
                if &started_at < cut {
                    continue;
                }
            }

            let date = DateTime::parse_from_rfc3339(&started_at)
                .map(|dt| dt.with_timezone(&Local).format("%Y-%m-%d").to_string())
                .unwrap_or(started_at);

            points.push(ExerciseProgressPoint {
                date,
                workout_id: w_id,
                workout_title: w_title,
                best_e1rm_kg: best_e1rm,
                max_weight_kg: max_w,
                best_set_volume_kg: best_sv,
                session_volume_kg: sess_vol,
                total_reps: reps,
                best_duration_seconds: best_dur,
                total_duration_seconds: tot_dur,
                total_distance_meters: tot_dist,
            });
        }

        let latest_bodyweight_kg: Option<f64> = conn
            .query_row(
                "SELECT value_canonical
                 FROM body_measurements
                 WHERE metric_id = 'body_weight'
                 ORDER BY recorded_at DESC
                 LIMIT 1",
                [],
                |r| r.get(0),
            )
            .optional()?;

        Ok(ExerciseProgressDto {
            exercise_id,
            exercise_type,
            total_sessions,
            all_time_best_e1rm_kg,
            all_time_max_weight_kg,
            all_time_best_duration_seconds,
            all_time_best_distance_meters,
            latest_bodyweight_kg,
            points,
        })
    })
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LoggedExerciseSummaryDto {
    pub exercise_id: String,
    pub exercise_name: String,
    pub session_count: i64,
}

#[tauri::command]
pub fn analytics_logged_exercises(
    db: State<'_, Database>,
) -> AppResult<Vec<LoggedExerciseSummaryDto>> {
    db.with_conn(|conn| {
        let mut stmt = conn.prepare(
            "SELECT e.id, e.name, COUNT(DISTINCT w.id) AS sess_count
             FROM workout_exercises we
             JOIN workouts w ON w.id = we.workout_id
             JOIN exercises e ON e.id = we.exercise_id
             WHERE w.status = 'completed'
             GROUP BY e.id, e.name
             ORDER BY sess_count DESC, e.name COLLATE NOCASE ASC",
        )?;
        let rows = stmt.query_map([], |r| {
            Ok(LoggedExerciseSummaryDto {
                exercise_id: r.get(0)?,
                exercise_name: r.get(1)?,
                session_count: r.get(2)?,
            })
        })?;
        let mut items = Vec::new();
        for r in rows {
            items.push(r?);
        }
        Ok(items)
    })
}

#[tauri::command]
pub fn analytics_pr_ledger(
    db: State<'_, Database>,
    exercise_id: Option<String>,
    current_only: Option<bool>,
    limit: Option<i64>,
) -> AppResult<Vec<PrLedgerItemDto>> {
    let lim = limit.unwrap_or(100).clamp(1, 500);
    let only_curr = current_only.unwrap_or(true);
    let ex_filter = exercise_id.filter(|s| !s.trim().is_empty());

    db.with_conn(|conn| {
        let mut stmt = conn.prepare(
            "SELECT pr.id, pr.exercise_id, e.name, pr.workout_id, w.title,
                    pr.record_type, pr.value, pr.previous_value, pr.achieved_at, pr.is_current
             FROM personal_records pr
             JOIN exercises e ON e.id = pr.exercise_id
             JOIN workouts w ON w.id = pr.workout_id
             WHERE (?1 IS NULL OR pr.exercise_id = ?1)
               AND (?2 = 0 OR pr.is_current = 1)
             ORDER BY pr.achieved_at DESC
             LIMIT ?3",
        )?;

        let rows = stmt.query_map(
            params![ex_filter, if only_curr { 1 } else { 0 }, lim],
            |r| {
                Ok(PrLedgerItemDto {
                    id: r.get(0)?,
                    exercise_id: r.get(1)?,
                    exercise_name: r.get(2)?,
                    workout_id: r.get(3)?,
                    workout_title: r.get(4)?,
                    record_type: r.get(5)?,
                    value: r.get(6)?,
                    previous_value: r.get(7)?,
                    achieved_at: r.get(8)?,
                    is_current: r.get::<_, i64>(9)? != 0,
                })
            },
        )?;

        let mut items = Vec::new();
        for r in rows {
            items.push(r?);
        }
        Ok(items)
    })
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MuscleRecoveryDto {
    pub muscle_id: String,
    pub muscle_name: String,
    pub region: String,
    pub last_trained_at: Option<String>,
    pub hours_since_trained: Option<f64>,
    pub recent_sets_72h: f64,
    pub recovery_pct: u32,
    pub status: String, // "fresh" | "recovering" | "fatigued"
}

#[tauri::command]
pub fn analytics_muscle_recovery(
    db: State<'_, Database>,
    settings_store: State<'_, SettingsStore>,
) -> AppResult<Vec<MuscleRecoveryDto>> {
    let settings = settings_store.get()?;
    let sec_factor = settings.analytics.secondary_muscle_factor;
    let now = Utc::now();
    let cutoff_72h = (now - Duration::hours(72)).to_rfc3339();

    db.with_conn(|conn| {
        let mut muscles: Vec<(String, String, String)> = Vec::new();
        {
            let mut stmt = conn.prepare(
                "SELECT id, name, region FROM muscle_groups
                 WHERE region != 'cardio'
                 ORDER BY region ASC, name ASC",
            )?;
            let rows = stmt.query_map([], |r| {
                Ok((
                    r.get::<_, String>(0)?,
                    r.get::<_, String>(1)?,
                    r.get::<_, String>(2)?,
                ))
            })?;
            for r in rows {
                muscles.push(r?);
            }
        }

        // Last trained timestamp per muscle group
        let mut last_trained_map: HashMap<String, String> = HashMap::new();
        {
            let mut stmt = conn.prepare(
                "SELECT em.muscle_group_id, MAX(COALESCE(w.ended_at, w.started_at))
                 FROM workout_sets ws
                 JOIN workout_exercises we ON ws.workout_exercise_id = we.id
                 JOIN workouts w ON we.workout_id = w.id
                 JOIN exercise_muscles em ON we.exercise_id = em.exercise_id
                 WHERE w.status = 'completed'
                   AND ws.is_completed = 1
                   AND ws.set_type != 'warmup'
                 GROUP BY em.muscle_group_id",
            )?;
            let rows = stmt.query_map([], |r| {
                Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?))
            })?;
            for r in rows {
                let (mg_id, ts) = r?;
                last_trained_map.insert(mg_id, ts);
            }
        }

        // Fractional effective sets over the last 72 hours per muscle group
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
                   AND ws.is_completed = 1
                   AND ws.set_type != 'warmup'
                   AND COALESCE(w.ended_at, w.started_at) >= ?2
                 GROUP BY em.muscle_group_id",
            )?;
            let rows = stmt.query_map(params![sec_factor, cutoff_72h], |r| {
                Ok((r.get::<_, String>(0)?, r.get::<_, f64>(1)?))
            })?;
            for r in rows {
                let (mg_id, sets) = r?;
                sets_72h_map.insert(mg_id, sets);
            }
        }

        let mut results: Vec<MuscleRecoveryDto> = Vec::with_capacity(muscles.len());
        for (muscle_id, muscle_name, region) in muscles {
            let last_trained_at = last_trained_map.get(&muscle_id).cloned();
            let recent_sets_72h = round2(sets_72h_map.get(&muscle_id).copied().unwrap_or(0.0));
            let hours_since_trained = last_trained_at.as_deref().and_then(|ts| {
                DateTime::parse_from_rfc3339(ts)
                    .ok()
                    .map(|dt| ((now.timestamp() - dt.timestamp()).max(0) as f64) / 3600.0)
                    .map(|h| (h * 10.0).round() / 10.0)
            });

            let recovery_pct: u32 = match hours_since_trained {
                None => 100,
                Some(hours) => {
                    let target_hours = (36.0 + recent_sets_72h * 4.5).clamp(36.0, 96.0);
                    ((hours / target_hours) * 100.0).clamp(0.0, 100.0).round() as u32
                }
            };

            let status = if recovery_pct >= 85 {
                "fresh"
            } else if recovery_pct >= 45 {
                "recovering"
            } else {
                "fatigued"
            }
            .to_string();

            results.push(MuscleRecoveryDto {
                muscle_id,
                muscle_name,
                region,
                last_trained_at,
                hours_since_trained,
                recent_sets_72h,
                recovery_pct,
                status,
            });
        }

        // Show most fatigued first so the athlete immediately sees recovery bottlenecks
        results.sort_by(|a, b| {
            a.recovery_pct
                .cmp(&b.recovery_pct)
                .then_with(|| a.muscle_name.cmp(&b.muscle_name))
        });

        Ok(results)
    })
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CardioWeeklyPointDto {
    pub week_start: String,
    pub sessions: i64,
    pub duration_seconds: i64,
    pub distance_meters: f64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CardioSessionItemDto {
    pub workout_id: String,
    pub title: String,
    pub date: String,
    pub exercise_name: String,
    pub duration_seconds: i64,
    pub distance_meters: f64,
    pub notes: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CardioAnalyticsDto {
    pub total_sessions: i64,
    pub total_duration_seconds: i64,
    pub total_distance_meters: f64,
    pub avg_pace_sec_per_km: Option<f64>,
    pub lifting_sessions: i64,
    pub cardio_sessions: i64,
    pub weekly: Vec<CardioWeeklyPointDto>,
    pub recent_sessions: Vec<CardioSessionItemDto>,
}

#[tauri::command]
pub fn analytics_cardio_summary(
    db: State<'_, Database>,
    settings_store: State<'_, SettingsStore>,
    days: Option<i64>,
) -> AppResult<CardioAnalyticsDto> {
    let settings = settings_store.get()?;
    let week_starts_on = settings.analytics.week_starts_on;
    let cutoff = cutoff_iso(days);

    db.with_conn(|conn| {
        // Query all completed sets in range and classify as cardio vs lifting
        let mut stmt = conn.prepare(
            "SELECT w.id, w.title, w.started_at, w.notes, w.duration_seconds,
                    e.name, e.exercise_type,
                    ws.duration_seconds, ws.distance_meters,
                    CASE
                      WHEN e.exercise_type IN ('distance_duration', 'duration')
                        OR EXISTS (
                          SELECT 1 FROM exercise_muscles em
                          JOIN muscle_groups mg ON mg.id = em.muscle_group_id
                          WHERE em.exercise_id = e.id AND mg.region = 'cardio'
                        )
                      THEN 1 ELSE 0
                    END AS is_cardio
             FROM workout_sets ws
             JOIN workout_exercises we ON we.id = ws.workout_exercise_id
             JOIN workouts w ON w.id = we.workout_id
             JOIN exercises e ON e.id = we.exercise_id
             WHERE w.status = 'completed'
               AND ws.is_completed = 1
               AND (?1 IS NULL OR w.started_at >= ?1)
             ORDER BY w.started_at DESC, we.sort_order ASC, ws.set_index ASC",
        )?;

        let rows = stmt.query_map(params![cutoff], |r| {
            Ok((
                r.get::<_, String>(0)?,
                r.get::<_, String>(1)?,
                r.get::<_, String>(2)?,
                r.get::<_, Option<String>>(3)?,
                r.get::<_, Option<i64>>(4)?,
                r.get::<_, String>(5)?,
                r.get::<_, String>(6)?,
                r.get::<_, Option<i64>>(7)?,
                r.get::<_, Option<f64>>(8)?,
                r.get::<_, i64>(9)? != 0,
            ))
        })?;

        let mut lifting_workout_ids: HashSet<String> = HashSet::new();
        let mut cardio_workout_ids: HashSet<String> = HashSet::new();

        // Per-workout cardio aggregation (preserving newest-first order via Vec + HashMap index)
        struct CardioAgg {
            workout_id: String,
            title: String,
            started_at: String,
            notes: Option<String>,
            workout_dur: i64,
            primary_exercise: String,
            set_duration_seconds: i64,
            distance_meters: f64,
        }
        let mut cardio_order: Vec<String> = Vec::new();
        let mut cardio_map: HashMap<String, CardioAgg> = HashMap::new();

        let mut pace_distance_m = 0.0_f64;
        let mut pace_duration_s = 0.0_f64;

        for row in rows {
            let (
                w_id,
                w_title,
                started_at,
                w_notes,
                w_dur,
                ex_name,
                _ex_type,
                set_dur,
                set_dist,
                is_cardio,
            ) = row?;

            if !is_cardio {
                lifting_workout_ids.insert(w_id);
                continue;
            }

            cardio_workout_ids.insert(w_id.clone());
            let d_s = set_dur.unwrap_or(0).max(0);
            let dist_m = set_dist.unwrap_or(0.0).max(0.0);

            if dist_m >= 100.0 && d_s > 0 {
                pace_distance_m += dist_m;
                pace_duration_s += d_s as f64;
            }

            if let Some(agg) = cardio_map.get_mut(&w_id) {
                agg.set_duration_seconds += d_s;
                agg.distance_meters += dist_m;
            } else {
                cardio_order.push(w_id.clone());
                cardio_map.insert(
                    w_id.clone(),
                    CardioAgg {
                        workout_id: w_id,
                        title: w_title,
                        started_at,
                        notes: w_notes,
                        workout_dur: w_dur.unwrap_or(0).max(0),
                        primary_exercise: ex_name,
                        set_duration_seconds: d_s,
                        distance_meters: dist_m,
                    },
                );
            }
        }

        let mut total_duration_seconds = 0_i64;
        let mut total_distance_meters = 0.0_f64;
        let mut weekly_map: BTreeMap<String, (i64, i64, f64)> = BTreeMap::new();
        let mut recent_sessions: Vec<CardioSessionItemDto> = Vec::new();

        for w_id in cardio_order {
            if let Some(agg) = cardio_map.remove(&w_id) {
                let eff_dur = if agg.set_duration_seconds > 0 {
                    agg.set_duration_seconds
                } else {
                    agg.workout_dur
                };
                total_duration_seconds += eff_dur;
                total_distance_meters += agg.distance_meters;

                if let Ok(dt) = DateTime::parse_from_rfc3339(&agg.started_at) {
                    let local_date = dt.with_timezone(&Local).date_naive();
                    let wk = week_start_for(local_date, &week_starts_on)
                        .format("%Y-%m-%d")
                        .to_string();
                    let entry = weekly_map.entry(wk).or_insert((0, 0, 0.0));
                    entry.0 += 1;
                    entry.1 += eff_dur;
                    entry.2 += agg.distance_meters;
                }

                if recent_sessions.len() < 10 {
                    recent_sessions.push(CardioSessionItemDto {
                        workout_id: agg.workout_id,
                        title: agg.title,
                        date: agg.started_at,
                        exercise_name: agg.primary_exercise,
                        duration_seconds: eff_dur,
                        distance_meters: round2(agg.distance_meters),
                        notes: agg.notes,
                    });
                }
            }
        }

        let weekly = weekly_map
            .into_iter()
            .map(|(week_start, (sessions, duration_seconds, distance_meters))| {
                CardioWeeklyPointDto {
                    week_start,
                    sessions,
                    duration_seconds,
                    distance_meters: round2(distance_meters),
                }
            })
            .collect();

        let avg_pace_sec_per_km = if pace_distance_m >= 100.0 && pace_duration_s > 0.0 {
            Some(round2(pace_duration_s / (pace_distance_m / 1000.0)))
        } else {
            None
        };

        let cardio_sessions = cardio_workout_ids.len() as i64;
        let lifting_sessions = lifting_workout_ids.len() as i64;

        Ok(CardioAnalyticsDto {
            total_sessions: cardio_sessions,
            total_duration_seconds,
            total_distance_meters: round2(total_distance_meters),
            avg_pace_sec_per_km,
            lifting_sessions,
            cardio_sessions,
            weekly,
            recent_sessions,
        })
    })
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PeriodMetricsDto {
    pub workouts: i64,
    pub volume_kg: f64,
    pub working_sets: i64,
    pub duration_seconds: i64,
    pub pr_count: i64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RadarMusclePointDto {
    pub axis: String,
    pub current_sets: f64,
    pub previous_sets: f64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PeriodComparisonDto {
    pub period_days: i64,
    pub current: PeriodMetricsDto,
    pub previous: PeriodMetricsDto,
    pub radar: Vec<RadarMusclePointDto>,
}

fn radar_axis_for_muscle(muscle_id: &str) -> Option<&'static str> {
    match muscle_id {
        "chest" => Some("Chest"),
        "lats" | "upper_back" | "traps" | "lower_back" => Some("Back"),
        "front_delts" | "side_delts" | "rear_delts" => Some("Shoulders"),
        "biceps" | "triceps" | "forearms" => Some("Arms"),
        "quads" | "hamstrings" | "glutes" | "adductors" | "calves" => Some("Legs"),
        "abs" | "obliques" => Some("Core"),
        _ => None,
    }
}

#[tauri::command]
pub fn analytics_period_comparison(
    db: State<'_, Database>,
    settings_store: State<'_, SettingsStore>,
    days: Option<i64>,
) -> AppResult<PeriodComparisonDto> {
    let settings = settings_store.get()?;
    let sec_factor = settings.analytics.secondary_muscle_factor;
    let period_days = days.unwrap_or(30).clamp(7, 365);

    let now = Utc::now();
    let curr_start = (now - Duration::days(period_days)).to_rfc3339();
    let prev_start = (now - Duration::days(period_days * 2)).to_rfc3339();

    db.with_conn(|conn| {
        let query_metrics = |start: &str, end: Option<&str>| -> AppResult<PeriodMetricsDto> {
            let (workouts, volume_kg, working_sets, duration_seconds): (i64, f64, i64, i64) =
                match end {
                    Some(end_ts) => conn.query_row(
                        "SELECT COUNT(*),
                                COALESCE(SUM(total_volume_kg), 0.0),
                                COALESCE(SUM(total_working_sets), 0),
                                COALESCE(SUM(COALESCE(duration_seconds, 0)), 0)
                         FROM workouts
                         WHERE status = 'completed' AND started_at >= ?1 AND started_at < ?2",
                        params![start, end_ts],
                        |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)),
                    )?,
                    None => conn.query_row(
                        "SELECT COUNT(*),
                                COALESCE(SUM(total_volume_kg), 0.0),
                                COALESCE(SUM(total_working_sets), 0),
                                COALESCE(SUM(COALESCE(duration_seconds, 0)), 0)
                         FROM workouts
                         WHERE status = 'completed' AND started_at >= ?1",
                        params![start],
                        |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)),
                    )?,
                };

            let pr_count: i64 = match end {
                Some(end_ts) => conn.query_row(
                    "SELECT COUNT(*) FROM personal_records
                     WHERE achieved_at >= ?1 AND achieved_at < ?2",
                    params![start, end_ts],
                    |r| r.get(0),
                )?,
                None => conn.query_row(
                    "SELECT COUNT(*) FROM personal_records
                     WHERE achieved_at >= ?1",
                    params![start],
                    |r| r.get(0),
                )?,
            };

            Ok(PeriodMetricsDto {
                workouts,
                volume_kg: round2(volume_kg),
                working_sets,
                duration_seconds,
                pr_count,
            })
        };

        let current = query_metrics(&curr_start, None)?;
        let previous = query_metrics(&prev_start, Some(&curr_start))?;

        let query_axes =
            |start: &str, end: Option<&str>| -> AppResult<HashMap<&'static str, f64>> {
                let mut map: HashMap<&'static str, f64> = HashMap::new();
                let sql = if end.is_some() {
                    "SELECT em.muscle_group_id,
                            SUM(CASE WHEN em.role = 'primary' THEN 1.0 ELSE ?1 END)
                     FROM workout_sets ws
                     JOIN workout_exercises we ON ws.workout_exercise_id = we.id
                     JOIN workouts w ON we.workout_id = w.id
                     JOIN exercise_muscles em ON we.exercise_id = em.exercise_id
                     WHERE w.status = 'completed'
                       AND ws.is_completed = 1
                       AND ws.set_type != 'warmup'
                       AND w.started_at >= ?2 AND w.started_at < ?3
                     GROUP BY em.muscle_group_id"
                } else {
                    "SELECT em.muscle_group_id,
                            SUM(CASE WHEN em.role = 'primary' THEN 1.0 ELSE ?1 END)
                     FROM workout_sets ws
                     JOIN workout_exercises we ON ws.workout_exercise_id = we.id
                     JOIN workouts w ON we.workout_id = w.id
                     JOIN exercise_muscles em ON we.exercise_id = em.exercise_id
                     WHERE w.status = 'completed'
                       AND ws.is_completed = 1
                       AND ws.set_type != 'warmup'
                       AND w.started_at >= ?2
                     GROUP BY em.muscle_group_id"
                };

                let mut stmt = conn.prepare(sql)?;
                let mut collect = |mg_id: String, sets: f64| {
                    if let Some(axis) = radar_axis_for_muscle(&mg_id) {
                        *map.entry(axis).or_insert(0.0) += sets;
                    }
                };
                if let Some(end_ts) = end {
                    let rows = stmt.query_map(params![sec_factor, start, end_ts], |r| {
                        Ok((r.get::<_, String>(0)?, r.get::<_, f64>(1)?))
                    })?;
                    for r in rows {
                        let (mg_id, sets) = r?;
                        collect(mg_id, sets);
                    }
                } else {
                    let rows = stmt.query_map(params![sec_factor, start], |r| {
                        Ok((r.get::<_, String>(0)?, r.get::<_, f64>(1)?))
                    })?;
                    for r in rows {
                        let (mg_id, sets) = r?;
                        collect(mg_id, sets);
                    }
                }
                Ok(map)
            };

        let curr_axes = query_axes(&curr_start, None)?;
        let prev_axes = query_axes(&prev_start, Some(&curr_start))?;

        let axes = ["Chest", "Back", "Shoulders", "Arms", "Legs", "Core"];
        let radar = axes
            .into_iter()
            .map(|axis| RadarMusclePointDto {
                axis: axis.to_string(),
                current_sets: round2(curr_axes.get(axis).copied().unwrap_or(0.0)),
                previous_sets: round2(prev_axes.get(axis).copied().unwrap_or(0.0)),
            })
            .collect();

        Ok(PeriodComparisonDto {
            period_days,
            current,
            previous,
            radar,
        })
    })
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StrengthLiftRatingDto {
    pub exercise_id: String,
    pub exercise_name: String,
    pub category: String,
    pub best_e1rm_kg: Option<f64>,
    pub bw_ratio: Option<f64>,
    pub tier: String,
    pub next_tier: Option<String>,
    pub next_tier_kg: Option<f64>,
    pub tier_progress_pct: u32,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LiftSymmetryRatioDto {
    pub label: String,
    pub actual_ratio: f64,
    pub ideal_min: f64,
    pub ideal_max: f64,
    pub status: String, // "balanced" | "low" | "high"
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StrengthStandardsDto {
    pub bodyweight_kg: Option<f64>,
    pub overall_score: u32,
    pub overall_tier: String,
    pub lifts: Vec<StrengthLiftRatingDto>,
    pub ratios: Vec<LiftSymmetryRatioDto>,
}

/// Evaluates a bodyweight-relative ratio against [novice, intermediate, advanced, elite] cutoffs.
/// Returns (tier_name, next_tier_name, next_tier_ratio, progress_pct_in_tier, score_0_to_100).
fn evaluate_strength_tier(
    ratio: f64,
    cutoffs: [f64; 4],
) -> (&'static str, Option<&'static str>, Option<f64>, u32, f64) {
    let [nov, int, adv, eli] = cutoffs;
    if ratio < nov {
        let pct = ((ratio / nov).clamp(0.0, 1.0) * 100.0).round() as u32;
        let score = (ratio / nov).clamp(0.0, 1.0) * 25.0;
        ("untrained", Some("novice"), Some(nov), pct, score)
    } else if ratio < int {
        let pct = (((ratio - nov) / (int - nov)).clamp(0.0, 1.0) * 100.0).round() as u32;
        let score = 25.0 + ((ratio - nov) / (int - nov)).clamp(0.0, 1.0) * 25.0;
        ("novice", Some("intermediate"), Some(int), pct, score)
    } else if ratio < adv {
        let pct = (((ratio - int) / (adv - int)).clamp(0.0, 1.0) * 100.0).round() as u32;
        let score = 50.0 + ((ratio - int) / (adv - int)).clamp(0.0, 1.0) * 25.0;
        ("intermediate", Some("advanced"), Some(adv), pct, score)
    } else if ratio < eli {
        let pct = (((ratio - adv) / (eli - adv)).clamp(0.0, 1.0) * 100.0).round() as u32;
        let score = 75.0 + ((ratio - adv) / (eli - adv)).clamp(0.0, 1.0) * 25.0;
        ("advanced", Some("elite"), Some(eli), pct, score)
    } else {
        ("elite", None, None, 100, 100.0)
    }
}

#[tauri::command]
pub fn analytics_strength_standards(
    db: State<'_, Database>,
) -> AppResult<StrengthStandardsDto> {
    db.with_conn(|conn| {
        let bodyweight_kg: Option<f64> = conn
            .query_row(
                "SELECT value_canonical FROM body_measurements
                 WHERE metric_id = 'body_weight'
                 ORDER BY recorded_at DESC
                 LIMIT 1",
                [],
                |r| r.get(0),
            )
            .optional()?;

        // Canonical big-6 compound lifts: (id, fallback_name, category, [novice, intermediate, advanced, elite] BW multipliers)
        let benchmarks: [(&str, &str, &str, [f64; 4]); 6] = [
            ("ex-barbell-bench-press", "Bench Press (Barbell)", "push", [0.75, 1.10, 1.45, 1.85]),
            ("ex-barbell-back-squat", "Back Squat (Barbell)", "squat", [1.00, 1.40, 1.85, 2.35]),
            ("ex-conventional-deadlift", "Deadlift (Conventional)", "hinge", [1.25, 1.75, 2.25, 2.80]),
            ("ex-overhead-press-barbell", "Overhead Press (Barbell)", "push", [0.50, 0.70, 0.95, 1.20]),
            ("ex-barbell-bent-over-row", "Bent-Over Row (Barbell)", "pull", [0.65, 0.95, 1.25, 1.55]),
            ("ex-pull-up", "Pull-Up", "pull", [1.00, 1.20, 1.45, 1.75]),
        ];

        let mut best_map: HashMap<String, f64> = HashMap::new();
        {
            let mut stmt = conn.prepare(
                "SELECT we.exercise_id,
                        MAX(CASE WHEN COALESCE(ws.reps, 0) <= 15 THEN ws.e1rm_kg ELSE ws.effective_weight_kg END)
                 FROM workout_sets ws
                 JOIN workout_exercises we ON ws.workout_exercise_id = we.id
                 JOIN workouts w ON we.workout_id = w.id
                 WHERE w.status = 'completed'
                   AND ws.is_completed = 1
                   AND ws.set_type != 'warmup'
                   AND we.exercise_id IN (
                     'ex-barbell-bench-press',
                     'ex-barbell-back-squat',
                     'ex-conventional-deadlift',
                     'ex-overhead-press-barbell',
                     'ex-barbell-bent-over-row',
                     'ex-pull-up'
                   )
                 GROUP BY we.exercise_id",
            )?;
            let rows = stmt.query_map([], |r| {
                Ok((r.get::<_, String>(0)?, r.get::<_, Option<f64>>(1)?))
            })?;
            for r in rows {
                let (ex_id, val) = r?;
                if let Some(v) = val {
                    if v > 0.0 {
                        best_map.insert(ex_id, round2(v));
                    }
                }
            }
        }

        let mut lifts = Vec::with_capacity(benchmarks.len());
        let mut score_sum = 0.0_f64;
        let mut score_count = 0_u32;

        for (ex_id, fallback_name, category, cutoffs) in benchmarks {
            let best_e1rm_kg = best_map.get(ex_id).copied();
            let (bw_ratio, tier, next_tier, next_tier_kg, tier_progress_pct) =
                match (best_e1rm_kg, bodyweight_kg.filter(|&bw| bw > 20.0)) {
                    (Some(e1rm), Some(bw)) => {
                        let ratio = round2(e1rm / bw);
                        let (t, nt, nt_ratio, pct, sc) = evaluate_strength_tier(ratio, cutoffs);
                        score_sum += sc;
                        score_count += 1;
                        (
                            Some(ratio),
                            t.to_string(),
                            nt.map(String::from),
                            nt_ratio.map(|r| round2(r * bw)),
                            pct,
                        )
                    }
                    _ => (None, "unrated".to_string(), None, None, 0),
                };

            lifts.push(StrengthLiftRatingDto {
                exercise_id: ex_id.to_string(),
                exercise_name: fallback_name.to_string(),
                category: category.to_string(),
                best_e1rm_kg,
                bw_ratio,
                tier,
                next_tier,
                next_tier_kg,
                tier_progress_pct,
            });
        }

        let overall_score = if score_count > 0 {
            (score_sum / (score_count as f64)).round().clamp(0.0, 100.0) as u32
        } else {
            0
        };
        let overall_tier = if score_count == 0 {
            "unrated"
        } else if overall_score >= 95 {
            "elite"
        } else if overall_score >= 75 {
            "advanced"
        } else if overall_score >= 50 {
            "intermediate"
        } else if overall_score >= 25 {
            "novice"
        } else {
            "untrained"
        }
        .to_string();

        // Lift symmetry ratios (when both lifts are logged)
        let mut ratios = Vec::new();
        let ratio_specs: [(&str, &str, &str, f64, f64); 4] = [
            ("Bench : Squat", "ex-barbell-bench-press", "ex-barbell-back-squat", 0.65, 0.85),
            ("Squat : Deadlift", "ex-barbell-back-squat", "ex-conventional-deadlift", 0.72, 0.92),
            ("OHP : Bench", "ex-overhead-press-barbell", "ex-barbell-bench-press", 0.55, 0.72),
            ("Row : Bench", "ex-barbell-bent-over-row", "ex-barbell-bench-press", 0.75, 1.00),
        ];
        for (label, num_id, den_id, ideal_min, ideal_max) in ratio_specs {
            if let (Some(&num), Some(&den)) = (best_map.get(num_id), best_map.get(den_id)) {
                if den > 0.0 {
                    let actual = round2(num / den);
                    let status = if actual < ideal_min {
                        "low"
                    } else if actual > ideal_max {
                        "high"
                    } else {
                        "balanced"
                    }
                    .to_string();
                    ratios.push(LiftSymmetryRatioDto {
                        label: label.to_string(),
                        actual_ratio: actual,
                        ideal_min,
                        ideal_max,
                        status,
                    });
                }
            }
        }

        Ok(StrengthStandardsDto {
            bodyweight_kg: bodyweight_kg.map(round2),
            overall_score,
            overall_tier,
            lifts,
            ratios,
        })
    })
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FatigueCheckDto {
    pub consecutive_training_weeks: i64,
    pub avg_recent_rpe: Option<f64>,
    pub recent_rpe_sets: i64,
    pub recent_weekly_sets: i64,
    pub needs_deload: bool,
    pub level: String, // "fresh" | "building" | "deload_recommended"
    pub reason: String,
}

#[tauri::command]
pub fn analytics_fatigue_check(
    db: State<'_, Database>,
    settings_store: State<'_, SettingsStore>,
) -> AppResult<FatigueCheckDto> {
    let settings = settings_store.get()?;
    let week_starts_on = settings.analytics.week_starts_on;
    let now = Utc::now();
    let cutoff_14d = (now - Duration::days(14)).to_rfc3339();
    let cutoff_7d = (now - Duration::days(7)).to_rfc3339();

    db.with_conn(|conn| {
        // 1. Consecutive training weeks (including current week or ending last week)
        let mut active_weeks: HashSet<NaiveDate> = HashSet::new();
        {
            let mut stmt = conn.prepare(
                "SELECT started_at FROM workouts
                 WHERE status = 'completed' AND total_working_sets > 0",
            )?;
            let rows = stmt.query_map([], |r| r.get::<_, String>(0))?;
            for r in rows {
                if let Ok(dt) = DateTime::parse_from_rfc3339(&r?) {
                    let d = dt.with_timezone(&Local).date_naive();
                    active_weeks.insert(week_start_for(d, &week_starts_on));
                }
            }
        }

        let today_local = Local::now().date_naive();
        let mut cursor_week = week_start_for(today_local, &week_starts_on);
        if !active_weeks.contains(&cursor_week) {
            cursor_week -= Duration::days(7);
        }
        let mut consecutive_training_weeks = 0_i64;
        while active_weeks.contains(&cursor_week) {
            consecutive_training_weeks += 1;
            cursor_week -= Duration::days(7);
        }

        // 2. Average RPE over the past 14 days
        let (avg_recent_rpe, recent_rpe_sets): (Option<f64>, i64) = conn.query_row(
            "SELECT AVG(ws.rpe), COUNT(ws.rpe)
             FROM workout_sets ws
             JOIN workout_exercises we ON ws.workout_exercise_id = we.id
             JOIN workouts w ON we.workout_id = w.id
             WHERE w.status = 'completed'
               AND ws.is_completed = 1
               AND ws.set_type != 'warmup'
               AND ws.rpe IS NOT NULL
               AND w.started_at >= ?1",
            params![cutoff_14d],
            |r| Ok((r.get::<_, Option<f64>>(0)?.map(round2), r.get(1)?)),
        )?;

        // 3. Working sets logged over the past 7 days
        let recent_weekly_sets: i64 = conn.query_row(
            "SELECT COALESCE(SUM(total_working_sets), 0)
             FROM workouts
             WHERE status = 'completed' AND started_at >= ?1",
            params![cutoff_7d],
            |r| r.get(0),
        )?;

        let high_rpe_fatigue = recent_rpe_sets >= 6 && avg_recent_rpe.unwrap_or(0.0) >= 9.0;
        let long_block_fatigue = consecutive_training_weeks >= 6
            || (consecutive_training_weeks >= 4
                && (avg_recent_rpe.unwrap_or(0.0) >= 8.5 || recent_weekly_sets >= 60));

        let (needs_deload, level, reason) = if high_rpe_fatigue {
            (
                true,
                "deload_recommended".to_string(),
                format!(
                    "Your 14-day average RPE is {:.1} across {} sets. A 1-week deload (−25% weight, −1 set) can clear fatigue and spark new PRs.",
                    avg_recent_rpe.unwrap_or(9.0),
                    recent_rpe_sets
                ),
            )
        } else if long_block_fatigue {
            (
                true,
                "deload_recommended".to_string(),
                format!(
                    "You've trained {} consecutive weeks ({} sets in the last 7d). Consider a light deload week to resensitize muscles and joints.",
                    consecutive_training_weeks, recent_weekly_sets
                ),
            )
        } else if consecutive_training_weeks >= 3 || avg_recent_rpe.unwrap_or(0.0) >= 8.2 {
            (
                false,
                "building".to_string(),
                format!(
                    "Solid productive block ({}w streak, {} sets this week). Keep pushing — plan a deload around week 5–6.",
                    consecutive_training_weeks, recent_weekly_sets
                ),
            )
        } else {
            (
                false,
                "fresh".to_string(),
                "Recovery looks fresh — full throttle for progressive overload.".to_string(),
            )
        };

        Ok(FatigueCheckDto {
            consecutive_training_weeks,
            avg_recent_rpe,
            recent_rpe_sets,
            recent_weekly_sets,
            needs_deload,
            level,
            reason,
        })
    })
}
