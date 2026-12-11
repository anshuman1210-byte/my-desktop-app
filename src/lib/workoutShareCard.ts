import { AchievedPr, WorkoutDetail, WorkoutExercise } from "./ipc";
import { formatDistance, formatDuration, formatVolume, formatWeight } from "./units";

export interface ShareWorkoutCardOptions {
  workout: WorkoutDetail;
  achievedPrs?: AchievedPr[];
  weightUnit: "kg" | "lb";
  distanceUnit: "km" | "mi";
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function truncateText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
): string {
  if (ctx.measureText(text).width <= maxWidth) return text;
  let out = text;
  while (out.length > 1 && ctx.measureText(`${out}…`).width > maxWidth) {
    out = out.slice(0, -1);
  }
  return `${out}…`;
}

function summarizeExerciseBestSet(
  ex: WorkoutExercise,
  weightUnit: "kg" | "lb",
  distanceUnit: "km" | "mi",
): string {
  const completed = ex.sets.filter((s) => s.isCompleted);
  if (completed.length === 0) return "0 sets";

  if (ex.exerciseType === "distance_duration") {
    const totalDist = completed.reduce((sum, s) => sum + (s.distanceMeters ?? 0), 0);
    const totalDur = completed.reduce((sum, s) => sum + (s.durationSeconds ?? 0), 0);
    const parts: string[] = [];
    if (totalDist > 0) parts.push(formatDistance(totalDist, distanceUnit));
    if (totalDur > 0) parts.push(formatDuration(totalDur));
    return parts.join(" · ") || `${completed.length} sets`;
  }

  if (ex.exerciseType === "duration") {
    const bestDur = completed.reduce(
      (max, s) => Math.max(max, s.durationSeconds ?? 0),
      0,
    );
    return bestDur > 0 ? `Best ${formatDuration(bestDur)}` : `${completed.length} sets`;
  }

  const working = completed.filter((s) => s.setType !== "warmup");
  const pool = working.length > 0 ? working : completed;
  const exUnit = ex.weightUnitOverride ?? weightUnit;

  if (ex.exerciseType === "bodyweight_reps") {
    const maxReps = pool.reduce((m, s) => Math.max(m, s.reps ?? 0), 0);
    return `${pool.length}× · Best ${maxReps} reps`;
  }

  let bestSet = pool[0];
  let bestScore = -1;
  for (const s of pool) {
    const score = s.e1rmKg ?? (s.weightKg ?? 0) * (1 + (s.reps ?? 0) / 30);
    if (score > bestScore) {
      bestScore = score;
      bestSet = s;
    }
  }
  const w = bestSet.weightKg != null ? formatWeight(bestSet.weightKg, exUnit) : "BW";
  const r = bestSet.reps != null ? `× ${bestSet.reps}` : "";
  return `${pool.length} sets · Top ${w} ${r}`.trim();
}

export function renderWorkoutCardCanvas(opts: ShareWorkoutCardOptions): HTMLCanvasElement {
  const { workout, achievedPrs = [], weightUnit, distanceUnit } = opts;
  const W = 1080;
  const H = 1350;

  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    throw new Error("Could not initialize 2D canvas for workout share card.");
  }

  // Deep studio dark background
  const bg = ctx.createLinearGradient(0, 0, W, H);
  bg.addColorStop(0, "#080B12");
  bg.addColorStop(0.55, "#0D1322");
  bg.addColorStop(1, "#090D16");
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);

  // Subtle ambient glow top-right & bottom-left
  const glow1 = ctx.createRadialGradient(W * 0.85, H * 0.12, 20, W * 0.85, H * 0.12, 520);
  glow1.addColorStop(0, "rgba(59, 130, 246, 0.28)");
  glow1.addColorStop(1, "rgba(59, 130, 246, 0)");
  ctx.fillStyle = glow1;
  ctx.fillRect(0, 0, W, H);

  const glow2 = ctx.createRadialGradient(W * 0.15, H * 0.88, 20, W * 0.15, H * 0.88, 460);
  glow2.addColorStop(0, "rgba(16, 185, 129, 0.18)");
  glow2.addColorStop(1, "rgba(16, 185, 129, 0)");
  ctx.fillStyle = glow2;
  ctx.fillRect(0, 0, W, H);

  // Outer card frame
  const pad = 64;
  drawRoundedRect(ctx, 36, 36, W - 72, H - 72, 40);
  ctx.strokeStyle = "rgba(148, 163, 184, 0.16)";
  ctx.lineWidth = 2;
  ctx.stroke();

  // Brand header pill + date
  drawRoundedRect(ctx, pad + 12, 86, 178, 46, 23);
  ctx.fillStyle = "rgba(37, 99, 235, 0.18)";
  ctx.fill();
  ctx.strokeStyle = "rgba(59, 130, 246, 0.45)";
  ctx.lineWidth = 1.5;
  ctx.stroke();

  ctx.fillStyle = "#60A5FA";
  ctx.font = "700 22px -apple-system, BlinkMacSystemFont, 'SF Pro Display', Inter, sans-serif";
  ctx.fillText("⚡ IRONLOG", pad + 34, 117);

  const dateLabel = new Date(workout.startedAt).toLocaleDateString(undefined, {
    weekday: "short",
    month: "short",
    day: "numeric",
    year: "numeric",
  });
  ctx.fillStyle = "#94A3B8";
  ctx.font = "500 24px -apple-system, BlinkMacSystemFont, Inter, sans-serif";
  ctx.textAlign = "right";
  ctx.fillText(dateLabel, W - pad - 12, 117);
  ctx.textAlign = "left";

  // Workout Title
  ctx.fillStyle = "#F8FAFC";
  ctx.font = "800 58px -apple-system, BlinkMacSystemFont, 'SF Pro Display', Inter, sans-serif";
  const titleText = truncateText(ctx, workout.title || "Workout Complete", W - pad * 2 - 24);
  ctx.fillText(titleText, pad + 12, 222);

  // Subtitle
  const exCount = workout.exercises.length;
  ctx.fillStyle = "#64748B";
  ctx.font = "500 25px -apple-system, BlinkMacSystemFont, Inter, sans-serif";
  ctx.fillText(
    `${exCount} exercise${exCount === 1 ? "" : "s"} logged • Session Summary`,
    pad + 12,
    264,
  );

  // Compute total cardio distance in case this is a cardio workout
  let totalDistanceMeters = 0;
  for (const ex of workout.exercises) {
    for (const s of ex.sets) {
      if (s.isCompleted && s.distanceMeters) {
        totalDistanceMeters += s.distanceMeters;
      }
    }
  }

  // 4 KPI Tiles (2x2 grid)
  const kpiTop = 314;
  const kpiGap = 24;
  const kpiW = (W - (pad + 12) * 2 - kpiGap) / 2;
  const kpiH = 148;

  const isCardioPrimary = workout.totalVolumeKg <= 0 && totalDistanceMeters > 0;
  const kpis = [
    {
      label: "DURATION",
      value: formatDuration(workout.durationSeconds ?? 0),
      accent: "#F8FAFC",
    },
    isCardioPrimary
      ? {
          label: "DISTANCE",
          value: formatDistance(totalDistanceMeters, distanceUnit),
          accent: "#FB7185",
        }
      : {
          label: "TOTAL VOLUME",
          value: formatVolume(workout.totalVolumeKg, weightUnit),
          accent: "#60A5FA",
        },
    {
      label: "WORKING SETS",
      value: String(workout.totalWorkingSets),
      accent: "#34D399",
    },
    achievedPrs.length > 0
      ? {
          label: "PERSONAL RECORDS",
          value: `${achievedPrs.length} New PR${achievedPrs.length === 1 ? "" : "s"}`,
          accent: "#FBBF24",
        }
      : {
          label: "TOTAL REPS",
          value: workout.totalReps > 0 ? String(workout.totalReps) : "—",
          accent: "#E2E8F0",
        },
  ];

  kpis.forEach((k, idx) => {
    const col = idx % 2;
    const row = Math.floor(idx / 2);
    const x = pad + 12 + col * (kpiW + kpiGap);
    const y = kpiTop + row * (kpiH + kpiGap);

    drawRoundedRect(ctx, x, y, kpiW, kpiH, 24);
    ctx.fillStyle = "rgba(15, 23, 42, 0.85)";
    ctx.fill();
    ctx.strokeStyle = "rgba(51, 65, 85, 0.7)";
    ctx.lineWidth = 1.5;
    ctx.stroke();

    ctx.fillStyle = "#64748B";
    ctx.font = "700 18px -apple-system, BlinkMacSystemFont, Inter, sans-serif";
    ctx.fillText(k.label, x + 28, y + 46);

    ctx.fillStyle = k.accent;
    ctx.font = "800 44px ui-monospace, SFMono-Regular, Menlo, monospace";
    ctx.fillText(truncateText(ctx, k.value, kpiW - 56), x + 28, y + 108);
  });

  // PR Highlight Ribbon (if any)
  let nextY = kpiTop + kpiH * 2 + kpiGap + 34;
  if (achievedPrs.length > 0) {
    drawRoundedRect(ctx, pad + 12, nextY, W - (pad + 12) * 2, 74, 20);
    ctx.fillStyle = "rgba(245, 158, 11, 0.14)";
    ctx.fill();
    ctx.strokeStyle = "rgba(245, 158, 11, 0.42)";
    ctx.lineWidth = 1.5;
    ctx.stroke();

    const firstPr = achievedPrs[0];
    const prVal =
      firstPr.recordType === "max_reps"
        ? `${firstPr.value} reps`
        : formatWeight(firstPr.value, weightUnit);
    const extra = achievedPrs.length > 1 ? ` +${achievedPrs.length - 1} more` : "";
    ctx.fillStyle = "#FBBF24";
    ctx.font = "700 24px -apple-system, BlinkMacSystemFont, Inter, sans-serif";
    ctx.fillText(
      truncateText(
        ctx,
        `🏆 PR: ${firstPr.exerciseName} (${prVal})${extra}`,
        W - (pad + 12) * 2 - 48,
      ),
      pad + 36,
      nextY + 46,
    );
    nextY += 102;
  }

  // Exercise Highlights List
  ctx.fillStyle = "#64748B";
  ctx.font = "700 20px -apple-system, BlinkMacSystemFont, Inter, sans-serif";
  ctx.fillText("WORKOUT BREAKDOWN", pad + 12, nextY + 12);
  nextY += 36;

  const maxRows = achievedPrs.length > 0 ? 5 : 6;
  const shownExercises = workout.exercises.slice(0, maxRows);
  const rowH = 74;
  const rowGap = 14;

  shownExercises.forEach((ex, i) => {
    const y = nextY + i * (rowH + rowGap);
    drawRoundedRect(ctx, pad + 12, y, W - (pad + 12) * 2, rowH, 18);
    ctx.fillStyle = "rgba(15, 23, 42, 0.65)";
    ctx.fill();
    ctx.strokeStyle = "rgba(51, 65, 85, 0.48)";
    ctx.lineWidth = 1;
    ctx.stroke();

    ctx.fillStyle = "#E2E8F0";
    ctx.font = "600 25px -apple-system, BlinkMacSystemFont, Inter, sans-serif";
    ctx.fillText(
      truncateText(ctx, ex.exerciseName, 480),
      pad + 36,
      y + 46,
    );

    const summary = summarizeExerciseBestSet(ex, weightUnit, distanceUnit);
    ctx.fillStyle = "#94A3B8";
    ctx.font = "600 22px ui-monospace, SFMono-Regular, Menlo, monospace";
    ctx.textAlign = "right";
    ctx.fillText(truncateText(ctx, summary, 380), W - pad - 36, y + 45);
    ctx.textAlign = "left";
  });

  if (workout.exercises.length > maxRows) {
    const remaining = workout.exercises.length - maxRows;
    ctx.fillStyle = "#64748B";
    ctx.font = "600 22px -apple-system, BlinkMacSystemFont, Inter, sans-serif";
    ctx.fillText(
      `+${remaining} more exercise${remaining === 1 ? "" : "s"}`,
      pad + 36,
      nextY + shownExercises.length * (rowH + rowGap) + 22,
    );
  }

  // Footer
  ctx.strokeStyle = "rgba(51, 65, 85, 0.45)";
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(pad + 12, H - 122);
  ctx.lineTo(W - pad - 12, H - 122);
  ctx.stroke();

  ctx.fillStyle = "#475569";
  ctx.font = "600 22px -apple-system, BlinkMacSystemFont, Inter, sans-serif";
  ctx.fillText("Tracked with IronLog", pad + 12, H - 78);

  ctx.textAlign = "right";
  ctx.fillStyle = "#3B82F6";
  ctx.fillText("CONSISTENCY OVER EVERYTHING", W - pad - 12, H - 78);
  ctx.textAlign = "left";

  return canvas;
}

export async function shareOrDownloadWorkoutCard(
  opts: ShareWorkoutCardOptions,
): Promise<"shared" | "downloaded"> {
  const canvas = renderWorkoutCardCanvas(opts);

  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error("Failed to encode PNG image."))),
      "image/png",
    );
  });

  const safeSlug = (opts.workout.title || "workout")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/(^-|-$)/g, "")
    .slice(0, 36);
  const datePart = opts.workout.startedAt.slice(0, 10);
  const filename = `ironlog-${safeSlug || "workout"}-${datePart}.png`;

  try {
    const file = new File([blob], filename, { type: "image/png" });
    if (
      typeof navigator !== "undefined" &&
      typeof navigator.share === "function" &&
      typeof navigator.canShare === "function" &&
      navigator.canShare({ files: [file] })
    ) {
      await navigator.share({
        files: [file],
        title: `${opts.workout.title} — IronLog`,
      });
      return "shared";
    }
  } catch (err) {
    // If user cancelled the share sheet, treat gracefully without triggering a surprise download
    if (err instanceof DOMException && err.name === "AbortError") {
      return "shared";
    }
  }

  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 5000);
  return "downloaded";
}
