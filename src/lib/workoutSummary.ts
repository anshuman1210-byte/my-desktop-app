import type { AchievedPr, WorkoutDetail } from "./ipc";
import { formatDistance, formatDuration, formatVolume, formatWeight } from "./units.ts";

/**
 * Formats a completed workout (with optional achieved PRs) into a crisp
 * Markdown/plain-text training log for notes, Discord, or sharing with a coach.
 */
export function buildWorkoutTextSummary(
  workout: WorkoutDetail,
  weightUnit: "kg" | "lb",
  distanceUnit: "km" | "mi",
  achievedPrs: AchievedPr[] = [],
): string {
  const dateStr = new Date(workout.startedAt).toLocaleDateString(undefined, {
    weekday: "short",
    month: "short",
    day: "numeric",
    year: "numeric",
  });
  const lines: string[] = [
    `**${workout.title}** — ${dateStr}`,
    `Duration: ${formatDuration(workout.durationSeconds ?? 0)} | Volume: ${formatVolume(workout.totalVolumeKg, weightUnit)} | Working Sets: ${workout.totalWorkingSets}`,
  ];
  if (workout.notes?.trim()) {
    lines.push(`Notes: ${workout.notes.trim()}`);
  }
  if (achievedPrs.length > 0) {
    lines.push("");
    lines.push(`🏆 Personal Records (${achievedPrs.length}):`);
    for (const pr of achievedPrs) {
      const val =
        pr.recordType === "max_reps"
          ? `${pr.value} reps`
          : formatWeight(pr.value, weightUnit);
      lines.push(`  • ${pr.exerciseName} — ${pr.recordType.replace(/_/g, " ")}: ${val}`);
    }
  }
  lines.push("");

  for (const ex of workout.exercises) {
    lines.push(`• ${ex.exerciseName}`);
    const completed = ex.sets.filter((s) => s.isCompleted);
    const setsToShow = completed.length > 0 ? completed : ex.sets;
    for (const [idx, s] of setsToShow.entries()) {
      const tag =
        s.setType === "warmup"
          ? " [W]"
          : s.setType === "dropset"
            ? " [D]"
            : s.setType === "failure"
              ? " [F]"
              : "";
      let desc = "";
      if (ex.exerciseType === "distance_duration") {
        const parts: string[] = [];
        if (s.distanceMeters) parts.push(formatDistance(s.distanceMeters, distanceUnit));
        if (s.durationSeconds) parts.push(formatDuration(s.durationSeconds));
        desc = parts.join(" · ") || "—";
      } else if (ex.exerciseType === "duration") {
        desc = s.durationSeconds ? formatDuration(s.durationSeconds) : "—";
      } else if (ex.exerciseType === "bodyweight_reps") {
        desc = s.reps != null ? `${s.reps} reps` : "—";
      } else {
        const w = s.weightKg != null ? formatWeight(s.weightKg, weightUnit) : "BW";
        const r = s.reps != null ? `× ${s.reps}` : "";
        desc = `${w} ${r}`.trim();
      }
      const rpe = s.rpe != null ? ` @ RPE ${s.rpe}` : "";
      lines.push(`  ${idx + 1}. ${desc}${tag}${rpe}`);
    }
  }
  return lines.join("\n").trim();
}
