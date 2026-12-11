use serde::Serialize;

use crate::domain::pr_engine::round2;

#[derive(Debug, Clone)]
pub struct SessionSetSummary {
    pub weight_kg: Option<f64>,
    pub reps: Option<i64>,
    pub rpe: Option<f64>,
    pub e1rm_kg: Option<f64>,
}

#[derive(Debug, Clone)]
pub struct RecentExerciseSession {
    pub days_ago: f64,
    pub working_sets: Vec<SessionSetSummary>,
}

impl RecentExerciseSession {
    pub fn best_e1rm_kg(&self) -> Option<f64> {
        self.working_sets
            .iter()
            .filter_map(|s| s.e1rm_kg)
            .reduce(f64::max)
    }

    pub fn top_weight_kg(&self) -> Option<f64> {
        self.working_sets
            .iter()
            .filter_map(|s| s.weight_kg)
            .reduce(f64::max)
    }

    /// Representative working reps across top-weight working sets (minimum reps hit at top weight, or overall min reps).
    pub fn min_reps_at_top_weight(&self) -> Option<i64> {
        let top_w = self.top_weight_kg();
        let reps_iter: Vec<i64> = self
            .working_sets
            .iter()
            .filter(|s| match (top_w, s.weight_kg) {
                (Some(tw), Some(w)) => (tw - w).abs() <= 0.5,
                _ => true,
            })
            .filter_map(|s| s.reps)
            .collect();
        if !reps_iter.is_empty() {
            reps_iter.into_iter().min()
        } else {
            self.working_sets.iter().filter_map(|s| s.reps).min()
        }
    }

    pub fn avg_reps(&self) -> Option<f64> {
        let vals: Vec<i64> = self.working_sets.iter().filter_map(|s| s.reps).collect();
        if vals.is_empty() {
            None
        } else {
            Some(vals.iter().sum::<i64>() as f64 / vals.len() as f64)
        }
    }

    pub fn avg_rpe(&self) -> Option<f64> {
        let vals: Vec<f64> = self.working_sets.iter().filter_map(|s| s.rpe).collect();
        if vals.is_empty() {
            None
        } else {
            Some(round2(vals.iter().sum::<f64>() / vals.len() as f64))
        }
    }
}

#[derive(Debug, Clone)]
pub struct OverloadInput {
    pub exercise_id: String,
    pub exercise_type: String,
    pub equipment: String,
    pub primary_muscle_name: Option<String>,
    pub primary_muscle_recovery_pct: u32,
    pub primary_muscle_hours_since: Option<f64>,
    pub target_reps_min: Option<i64>,
    pub target_reps_max: Option<i64>,
    /// Up to 3 most recent completed sessions for this exercise, ordered newest -> oldest.
    pub recent_sessions: Vec<RecentExerciseSession>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OverloadRecommendationDto {
    pub exercise_id: String,
    /// "increase_weight" | "increase_reps" | "hold" | "deload" | "ease_in"
    pub action: String,
    pub readiness_score: u32,
    pub rest_days_exercise: Option<f64>,
    pub primary_muscle_name: Option<String>,
    pub primary_muscle_recovery_pct: u32,
    pub last_weight_kg: Option<f64>,
    pub last_reps: Option<i64>,
    pub last_rpe: Option<f64>,
    pub suggested_weight_kg: Option<f64>,
    pub suggested_reps: Option<i64>,
    pub headline: String,
    pub reason: String,
}

fn round_to_step(val: f64, step: f64) -> f64 {
    if step <= 0.0 {
        return round2(val);
    }
    round2((val / step).round() * step)
}

fn choose_increment_kg(exercise_id: &str, equipment: &str, current_weight_kg: f64) -> f64 {
    let is_heavy_lower = matches!(
        exercise_id,
        "ex-barbell-back-squat"
            | "ex-barbell-front-squat"
            | "ex-conventional-deadlift"
            | "ex-trap-bar-deadlift"
            | "ex-romanian-deadlift-barbell"
            | "ex-leg-press"
            | "ex-hack-squat"
            | "ex-hip-thrust-barbell"
    );
    if is_heavy_lower && current_weight_kg >= 70.0 {
        5.0
    } else if current_weight_kg < 20.0 && matches!(equipment, "dumbbell" | "cable" | "kettlebell") {
        1.25
    } else {
        2.5
    }
}

fn format_days(days: f64) -> String {
    if days < 1.0 {
        format!("{}h", (days * 24.0).round() as i64)
    } else {
        format!("{:.1}d", days)
    }
}

/// Evaluates whether the athlete is ready to progressively overload an exercise based on
/// recent session sets/reps/RPE, rest days since last performing the exercise, and primary muscle recovery.
pub fn evaluate_overload(input: &OverloadInput) -> Option<OverloadRecommendationDto> {
    if matches!(
        input.exercise_type.as_str(),
        "duration" | "distance_duration"
    ) {
        return None;
    }

    let latest = input.recent_sessions.first()?;
    if latest.working_sets.is_empty() {
        return None;
    }

    let rest_days = (latest.days_ago * 10.0).round() / 10.0;
    let last_weight_kg = latest.top_weight_kg().map(round2);
    let last_reps = latest.min_reps_at_top_weight();
    let avg_reps = latest.avg_reps();
    let last_rpe = latest.avg_rpe();
    let recovery = input.primary_muscle_recovery_pct.min(100);
    let muscle_label = input
        .primary_muscle_name
        .as_deref()
        .unwrap_or("Primary muscle");

    // Composite readiness score (0-100):
    // 60% primary muscle recovery + 25% exercise rest interval + 15% RPE headroom
    let rest_component = if rest_days >= 3.0 {
        100.0
    } else if rest_days >= 2.0 {
        85.0
    } else if rest_days >= 1.5 {
        68.0
    } else {
        (rest_days / 1.5 * 50.0).clamp(0.0, 50.0)
    };
    let rpe_component = match last_rpe {
        Some(rpe) if rpe >= 9.5 => 25.0,
        Some(rpe) if rpe >= 9.0 => 55.0,
        Some(rpe) if rpe >= 8.0 => 85.0,
        Some(_) => 100.0,
        None => 85.0,
    };
    let readiness_score = ((recovery as f64) * 0.60 + rest_component * 0.25 + rpe_component * 0.15)
        .round()
        .clamp(0.0, 100.0) as u32;

    let is_bw_only = input.exercise_type == "bodyweight_reps";
    let is_assisted = input.exercise_type == "bodyweight_assisted";

    // 1. Long layoff (>= 14 days): Ease back in safely at 90% load
    if rest_days >= 14.0 {
        let suggested_weight = if is_bw_only {
            None
        } else {
            last_weight_kg.map(|w| {
                if is_assisted {
                    round_to_step(w * 1.10, 2.5)
                } else {
                    round_to_step(w * 0.90, 2.5).max(2.5)
                }
            })
        };
        let suggested_reps = last_reps.map(|r| (r - 1).max(1));
        return Some(OverloadRecommendationDto {
            exercise_id: input.exercise_id.clone(),
            action: "ease_in".to_string(),
            readiness_score,
            rest_days_exercise: Some(rest_days),
            primary_muscle_name: input.primary_muscle_name.clone(),
            primary_muscle_recovery_pct: recovery,
            last_weight_kg,
            last_reps,
            last_rpe,
            suggested_weight_kg: suggested_weight,
            suggested_reps,
            headline: "Ease Back In (−10% Re-entry)".to_string(),
            reason: format!(
                "It's been {} since your last session on this lift — start slightly lighter today to rebuild groove and limit soreness.",
                format_days(rest_days)
            ),
        });
    }

    // 2. 3-session plateau / decline check -> Micro-Deload
    if !is_bw_only && input.recent_sessions.len() >= 3 {
        let e0 = input.recent_sessions[0].best_e1rm_kg();
        let e1 = input.recent_sessions[1].best_e1rm_kg();
        let e2 = input.recent_sessions[2].best_e1rm_kg();
        if let (Some(v0), Some(v1), Some(v2)) = (e0, e1, e2) {
            let stalled_or_declining = v0 <= v1 + 0.05 && v1 <= v2 + 0.05;
            let clear_drop = v0 < v2 * 0.985;
            let high_rpe_stall = last_rpe.unwrap_or(0.0) >= 8.8;
            if stalled_or_declining && (clear_drop || high_rpe_stall) {
                let suggested_weight = last_weight_kg.map(|w| {
                    if is_assisted {
                        round_to_step(w * 1.10, 2.5)
                    } else {
                        round_to_step(w * 0.90, 2.5).max(2.5)
                    }
                });
                return Some(OverloadRecommendationDto {
                    exercise_id: input.exercise_id.clone(),
                    action: "deload".to_string(),
                    readiness_score,
                    rest_days_exercise: Some(rest_days),
                    primary_muscle_name: input.primary_muscle_name.clone(),
                    primary_muscle_recovery_pct: recovery,
                    last_weight_kg,
                    last_reps,
                    last_rpe,
                    suggested_weight_kg: suggested_weight,
                    suggested_reps: last_reps,
                    headline: "Micro-Deload Recommended (−10%)".to_string(),
                    reason: format!(
                        "Performance stalled across your last 3 sessions{}. Reset load ~10% today for crisp reps and momentum.",
                        last_rpe
                            .map(|r| format!(" (last avg RPE {r:.1})"))
                            .unwrap_or_default()
                    ),
                });
            }
        }
    }

    // 3. Under-recovered primary muscle or too little rest (< 36h) -> Hold / Consolidate
    if recovery < 75 || rest_days < 1.5 {
        let muscle_rest_str = input
            .primary_muscle_hours_since
            .map(|h| {
                if h < 24.0 {
                    format!("{}h ago", h.round() as i64)
                } else {
                    format!("{:.1}d ago", h / 24.0)
                }
            })
            .unwrap_or_else(|| format!("{} ago", format_days(rest_days)));

        return Some(OverloadRecommendationDto {
            exercise_id: input.exercise_id.clone(),
            action: "hold".to_string(),
            readiness_score,
            rest_days_exercise: Some(rest_days),
            primary_muscle_name: input.primary_muscle_name.clone(),
            primary_muscle_recovery_pct: recovery,
            last_weight_kg,
            last_reps,
            last_rpe,
            suggested_weight_kg: last_weight_kg,
            suggested_reps: last_reps,
            headline: "Hold Load — Still Recovering".to_string(),
            reason: format!(
                "{muscle_label} is {recovery}% recovered (last trained {muscle_rest_str}). Match last session's load rather than forcing an increase."
            ),
        });
    }

    // 4. Near-failure last session (RPE >= 9.3) -> Consolidate before adding weight
    if let Some(rpe) = last_rpe {
        if rpe >= 9.3 {
            return Some(OverloadRecommendationDto {
                exercise_id: input.exercise_id.clone(),
                action: "hold".to_string(),
                readiness_score,
                rest_days_exercise: Some(rest_days),
                primary_muscle_name: input.primary_muscle_name.clone(),
                primary_muscle_recovery_pct: recovery,
                last_weight_kg,
                last_reps,
                last_rpe,
                suggested_weight_kg: last_weight_kg,
                suggested_reps: last_reps,
                headline: "Consolidate Weight (High Last RPE)".to_string(),
                reason: format!(
                    "Last session averaged RPE {rpe:.1} (near failure). Repeat the same weight with cleaner control before jumping up."
                ),
            });
        }
    }

    // 5. Bodyweight-only exercises -> Progress reps
    if is_bw_only {
        let next_reps = last_reps.map(|r| r + 1);
        return Some(OverloadRecommendationDto {
            exercise_id: input.exercise_id.clone(),
            action: "increase_reps".to_string(),
            readiness_score,
            rest_days_exercise: Some(rest_days),
            primary_muscle_name: input.primary_muscle_name.clone(),
            primary_muscle_recovery_pct: recovery,
            last_weight_kg: None,
            last_reps,
            last_rpe,
            suggested_weight_kg: None,
            suggested_reps: next_reps,
            headline: "Ready to Push +1 Rep".to_string(),
            reason: format!(
                "Rested {} ({muscle_label} {recovery}% recovered). Aim for +1 rep per set over last time.",
                format_days(rest_days)
            ),
        });
    }

    // 6. Weighted exercises: Double progression check (Increase Weight vs Increase Reps)
    if let Some(last_w) = last_weight_kg {
        let reps_hit = last_reps.unwrap_or(0);
        let avg_r = avg_reps.unwrap_or(reps_hit as f64);
        let rpe_headroom = last_rpe.map_or(true, |r| r <= 8.5);
        let easy_rpe = last_rpe.map_or(false, |r| r <= 7.5);

        let hit_rep_ceiling = match input.target_reps_max {
            Some(tmax) if tmax > 0 => reps_hit >= tmax,
            _ => reps_hit >= 10 || avg_r >= 10.5 || (reps_hit >= 5 && easy_rpe),
        };

        if hit_rep_ceiling && rpe_headroom {
            let step = choose_increment_kg(&input.exercise_id, &input.equipment, last_w);
            let next_w = if is_assisted {
                (last_w - step).max(0.0)
            } else {
                round2(last_w + step)
            };
            let next_reps = match input.target_reps_min {
                Some(tmin) if tmin > 0 => Some(tmin),
                _ => {
                    if reps_hit >= 8 {
                        Some((reps_hit - 2).max(6))
                    } else {
                        Some(reps_hit.max(5))
                    }
                }
            };
            let rpe_note = last_rpe
                .map(|r| format!(" @ RPE {r:.1}"))
                .unwrap_or_default();

            return Some(OverloadRecommendationDto {
                exercise_id: input.exercise_id.clone(),
                action: "increase_weight".to_string(),
                readiness_score,
                rest_days_exercise: Some(rest_days),
                primary_muscle_name: input.primary_muscle_name.clone(),
                primary_muscle_recovery_pct: recovery,
                last_weight_kg: Some(last_w),
                last_reps,
                last_rpe,
                suggested_weight_kg: Some(next_w),
                suggested_reps: next_reps,
                headline: if is_assisted {
                    "Ready to Overload (−Assist)".to_string()
                } else {
                    "Ready to Overload (+Weight)".to_string()
                },
                reason: format!(
                    "Rested {} ({muscle_label} {recovery}% recovered) and hit {reps_hit} reps across working sets{rpe_note} last time.",
                    format_days(rest_days)
                ),
            });
        }

        // Not yet at rep ceiling -> Push +1 rep at the same weight
        let target_reps = match (last_reps, input.target_reps_max) {
            (Some(r), Some(tmax)) => Some((r + 1).min(tmax.max(r + 1))),
            (Some(r), None) => Some(r + 1),
            (None, Some(tmax)) => Some(tmax),
            (None, None) => None,
        };
        let ceiling_hint = input
            .target_reps_max
            .map(|m| format!(" toward your {m}-rep ceiling"))
            .unwrap_or_default();

        return Some(OverloadRecommendationDto {
            exercise_id: input.exercise_id.clone(),
            action: "increase_reps".to_string(),
            readiness_score,
            rest_days_exercise: Some(rest_days),
            primary_muscle_name: input.primary_muscle_name.clone(),
            primary_muscle_recovery_pct: recovery,
            last_weight_kg: Some(last_w),
            last_reps,
            last_rpe,
            suggested_weight_kg: Some(last_w),
            suggested_reps: target_reps,
            headline: "Push Reps (+1 Rep Target)".to_string(),
            reason: format!(
                "Rested {} ({muscle_label} {recovery}% recovered). Hold weight and add +1 rep{ceiling_hint} before bumping load.",
                format_days(rest_days)
            ),
        });
    }

    None
}

#[cfg(test)]
mod tests {
    use super::*;

    fn mk_session(days_ago: f64, weight: f64, reps: i64, rpe: Option<f64>) -> RecentExerciseSession {
        let e1rm = round2(weight * (1.0 + (reps as f64) / 30.0));
        RecentExerciseSession {
            days_ago,
            working_sets: vec![
                SessionSetSummary {
                    weight_kg: Some(weight),
                    reps: Some(reps),
                    rpe,
                    e1rm_kg: Some(e1rm),
                };
                3
            ],
        }
    }

    #[test]
    fn recommends_weight_increase_when_recovered_and_hit_rep_ceiling() {
        let input = OverloadInput {
            exercise_id: "ex-barbell-bench-press".to_string(),
            exercise_type: "weight_reps".to_string(),
            equipment: "barbell".to_string(),
            primary_muscle_name: Some("Chest".to_string()),
            primary_muscle_recovery_pct: 100,
            primary_muscle_hours_since: Some(96.0),
            target_reps_min: Some(8),
            target_reps_max: Some(10),
            recent_sessions: vec![mk_session(4.0, 80.0, 10, Some(8.0))],
        };
        let rec = evaluate_overload(&input).expect("recommendation");
        assert_eq!(rec.action, "increase_weight");
        assert_eq!(rec.suggested_weight_kg, Some(82.5));
        assert_eq!(rec.suggested_reps, Some(8));
        assert!(rec.readiness_score >= 90);
    }

    #[test]
    fn recommends_adding_reps_when_below_ceiling_and_recovered() {
        let input = OverloadInput {
            exercise_id: "ex-barbell-bench-press".to_string(),
            exercise_type: "weight_reps".to_string(),
            equipment: "barbell".to_string(),
            primary_muscle_name: Some("Chest".to_string()),
            primary_muscle_recovery_pct: 95,
            primary_muscle_hours_since: Some(72.0),
            target_reps_min: Some(8),
            target_reps_max: Some(12),
            recent_sessions: vec![mk_session(3.0, 80.0, 9, Some(8.0))],
        };
        let rec = evaluate_overload(&input).expect("recommendation");
        assert_eq!(rec.action, "increase_reps");
        assert_eq!(rec.suggested_weight_kg, Some(80.0));
        assert_eq!(rec.suggested_reps, Some(10));
    }

    #[test]
    fn recommends_hold_when_muscle_under_recovered() {
        let input = OverloadInput {
            exercise_id: "ex-barbell-bench-press".to_string(),
            exercise_type: "weight_reps".to_string(),
            equipment: "barbell".to_string(),
            primary_muscle_name: Some("Chest".to_string()),
            primary_muscle_recovery_pct: 52,
            primary_muscle_hours_since: Some(24.0),
            target_reps_min: Some(8),
            target_reps_max: Some(10),
            recent_sessions: vec![mk_session(3.0, 80.0, 10, Some(8.0))],
        };
        let rec = evaluate_overload(&input).expect("recommendation");
        assert_eq!(rec.action, "hold");
        assert_eq!(rec.suggested_weight_kg, Some(80.0));
    }

    #[test]
    fn recommends_micro_deload_after_three_session_stall_at_high_rpe() {
        let input = OverloadInput {
            exercise_id: "ex-barbell-back-squat".to_string(),
            exercise_type: "weight_reps".to_string(),
            equipment: "barbell".to_string(),
            primary_muscle_name: Some("Quads".to_string()),
            primary_muscle_recovery_pct: 100,
            primary_muscle_hours_since: Some(96.0),
            target_reps_min: Some(5),
            target_reps_max: Some(8),
            recent_sessions: vec![
                mk_session(4.0, 100.0, 6, Some(9.2)),
                mk_session(8.0, 100.0, 6, Some(9.0)),
                mk_session(12.0, 100.0, 7, Some(8.5)),
            ],
        };
        let rec = evaluate_overload(&input).expect("recommendation");
        assert_eq!(rec.action, "deload");
        assert_eq!(rec.suggested_weight_kg, Some(90.0));
    }

    #[test]
    fn recommends_ease_in_after_two_week_layoff() {
        let input = OverloadInput {
            exercise_id: "ex-conventional-deadlift".to_string(),
            exercise_type: "weight_reps".to_string(),
            equipment: "barbell".to_string(),
            primary_muscle_name: Some("Hamstrings".to_string()),
            primary_muscle_recovery_pct: 100,
            primary_muscle_hours_since: Some(400.0),
            target_reps_min: Some(5),
            target_reps_max: Some(5),
            recent_sessions: vec![mk_session(18.0, 140.0, 5, Some(8.0))],
        };
        let rec = evaluate_overload(&input).expect("recommendation");
        assert_eq!(rec.action, "ease_in");
        assert_eq!(rec.suggested_weight_kg, Some(125.0));
    }
}
