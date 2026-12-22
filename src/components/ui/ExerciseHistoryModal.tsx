import { useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Calculator, Calendar, Download, History, StickyNote, TrendingUp, Trophy, X } from "lucide-react";
import { buildCsv } from "../../lib/csv";
import { ExerciseHistorySet, ExerciseSessionHistory, ExerciseType, ipc } from "../../lib/ipc";
import {
  buildRepMaxTable,
  downloadOrShareTextFile,
  formatDistance,
  formatDuration,
  formatVolume,
  formatWeight,
  kgToLb,
  todayLocalIsoDate,
} from "../../lib/units";
import { toast } from "../../stores/useToastStore";

export interface ExerciseHistoryTarget {
  exerciseId: string;
  exerciseName: string;
  exerciseType: ExerciseType;
  unit: "kg" | "lb";
}

interface ExerciseHistoryModalProps {
  target: ExerciseHistoryTarget;
  distanceUnit: "km" | "mi";
  onLoadPlateCalc?: (weightDisplay: number) => void;
  onClose: () => void;
}

const SET_BADGE: Record<string, { label: string; cls: string }> = {
  warmup: { label: "W", cls: "bg-amber-500/15 text-amber-500" },
  dropset: { label: "D", cls: "bg-violet-500/15 text-violet-400" },
  failure: { label: "F", cls: "bg-rose-500/15 text-rose-400" },
};

function formatSetLabel(
  s: ExerciseHistorySet,
  exType: ExerciseType,
  unit: "kg" | "lb",
  distanceUnit: "km" | "mi",
): string {
  if (exType === "distance_duration") {
    const parts: string[] = [];
    if (s.distanceMeters != null && s.distanceMeters > 0) {
      parts.push(formatDistance(s.distanceMeters, distanceUnit));
    }
    if (s.durationSeconds != null && s.durationSeconds > 0) {
      parts.push(formatDuration(s.durationSeconds));
    }
    return parts.join(" · ") || "—";
  }
  if (exType === "duration") {
    return s.durationSeconds != null ? formatDuration(s.durationSeconds) : "—";
  }
  if (exType === "bodyweight_reps") {
    return s.reps != null ? `${s.reps} reps` : "—";
  }
  const w = s.weightKg != null ? formatWeight(s.weightKg, unit) : "BW";
  const r = s.reps != null ? `× ${s.reps}` : "";
  return `${w} ${r}`.trim();
}

function formatShortDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso.slice(0, 10);
  return d.toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

export function ExerciseHistoryModal({
  target,
  distanceUnit,
  onLoadPlateCalc,
  onClose,
}: ExerciseHistoryModalProps) {
  const [activeTab, setActiveTab] = useState<"history" | "repmax">("history");
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const query = useQuery({
    queryKey: ["exerciseHistory", target.exerciseId],
    queryFn: () => ipc.getExerciseHistory(target.exerciseId, 12),
  });

  const sessions = query.data ?? [];

  const isCardio =
    target.exerciseType === "distance_duration" || target.exerciseType === "duration";
  const isBwOnly = target.exerciseType === "bodyweight_reps";

  const stats = useMemo(() => {
    let bestE1rm: number | null = null;
    let bestWeight: number | null = null;
    let bestReps: number | null = null;
    let bestDistance = 0;
    let bestDuration = 0;

    for (const s of sessions) {
      if (s.bestE1rmKg != null) {
        bestE1rm = bestE1rm == null ? s.bestE1rmKg : Math.max(bestE1rm, s.bestE1rmKg);
      }
      if (s.maxWeightKg != null) {
        bestWeight =
          bestWeight == null ? s.maxWeightKg : Math.max(bestWeight, s.maxWeightKg);
      }
      if (s.totalDistanceMeters > bestDistance) {
        bestDistance = s.totalDistanceMeters;
      }
      if (s.totalDurationSeconds > bestDuration) {
        bestDuration = s.totalDurationSeconds;
      }
      for (const set of s.sets) {
        if (set.setType !== "warmup" && set.reps != null) {
          bestReps = bestReps == null ? set.reps : Math.max(bestReps, set.reps);
        }
      }
    }

    return { bestE1rm, bestWeight, bestReps, bestDistance, bestDuration };
  }, [sessions]);

  // Chronological (oldest -> newest) data points for inline SVG sparkline
  const trendPoints = useMemo(() => {
    const chrono = [...sessions].reverse();
    return chrono
      .map((s) => {
        let val: number | null = null;
        if (target.exerciseType === "distance_duration") {
          val = s.totalDistanceMeters > 0 ? s.totalDistanceMeters : s.totalDurationSeconds;
        } else if (target.exerciseType === "duration") {
          val = s.totalDurationSeconds > 0 ? s.totalDurationSeconds : null;
        } else if (isBwOnly) {
          const maxR = s.sets
            .filter((x) => x.setType !== "warmup" && x.reps != null)
            .reduce((m, x) => Math.max(m, x.reps ?? 0), 0);
          val = maxR > 0 ? maxR : null;
        } else {
          val = s.bestE1rmKg ?? s.maxWeightKg;
        }
        return val != null && val > 0
          ? {
              workoutId: s.workoutId,
              dateLabel: formatShortDate(s.startedAt),
              value: val,
            }
          : null;
      })
      .filter((p): p is { workoutId: string; dateLabel: string; value: number } => p !== null);
  }, [sessions, target.exerciseType, isBwOnly]);

  const trendMetricLabel =
    target.exerciseType === "distance_duration"
      ? "Session Distance Trend"
      : target.exerciseType === "duration"
        ? "Session Duration Trend"
        : isBwOnly
          ? "Best Reps Trend"
          : "Estimated 1RM Trend";

  const formatTrendValue = (val: number): string => {
    if (target.exerciseType === "distance_duration") {
      return formatDistance(val, distanceUnit);
    }
    if (target.exerciseType === "duration") {
      return formatDuration(Math.round(val));
    }
    if (isBwOnly) {
      return `${Math.round(val)} reps`;
    }
    return formatWeight(val, target.unit);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/65 p-0 backdrop-blur-xs sm:items-center sm:p-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={`${target.exerciseName} History`}
        className="safe-bottom-sheet flex max-h-[88dvh] w-full max-w-xl flex-col overflow-hidden rounded-t-2xl border border-slate-200 bg-white shadow-2xl sm:rounded-2xl dark:border-slate-800 dark:bg-[#151923]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-2 border-b border-slate-200 px-5 py-4 dark:border-slate-800">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <History className="h-4 w-4 shrink-0 text-blue-500" />
              <h2 className="truncate text-base font-bold text-slate-900 dark:text-slate-100">
                {target.exerciseName}
              </h2>
            </div>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              Recent session history &amp; progression
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            {sessions.length > 0 && (
              <button
                type="button"
                onClick={async () => {
                  const headers = [
                    "Date",
                    "Workout",
                    "Set #",
                    "Type",
                    `Weight (${target.unit})`,
                    "Reps",
                    "RPE",
                    `Est. 1RM (${target.unit})`,
                  ];
                  const rows: (string | number | null)[][] = [];
                  for (const s of sessions) {
                    for (const [idx, set] of s.sets.entries()) {
                      rows.push([
                        s.startedAt.slice(0, 10),
                        s.workoutTitle,
                        idx + 1,
                        set.setType,
                        set.weightKg != null
                          ? target.unit === "lb"
                            ? kgToLb(set.weightKg)
                            : Math.round(set.weightKg * 10) / 10
                          : "",
                        set.reps ?? "",
                        set.rpe ?? "",
                        set.e1rmKg != null
                          ? target.unit === "lb"
                            ? kgToLb(set.e1rmKg)
                            : Math.round(set.e1rmKg * 10) / 10
                          : "",
                      ]);
                    }
                  }
                  const slug = target.exerciseName
                    .toLowerCase()
                    .replace(/[^a-z0-9]+/g, "-")
                    .replace(/(^-|-$)/g, "");
                  await downloadOrShareTextFile(
                    buildCsv(headers, rows),
                    `ironlog-${slug || "exercise"}-history-${todayLocalIsoDate()}.csv`,
                    "text/csv",
                  );
                  toast.success(`Exported ${rows.length} sets for ${target.exerciseName}`);
                }}
                title="Export set-by-set history to CSV"
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-600 transition hover:border-blue-500/60 hover:text-blue-500 dark:border-slate-700 dark:text-slate-300"
              >
                <Download className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">CSV</span>
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close exercise history"
              className="rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-600 dark:hover:bg-slate-800 dark:hover:text-slate-200"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 space-y-4 overflow-y-auto p-5">
          {query.isLoading ? (
            <div className="py-12 text-center text-sm text-slate-400">
              Loading exercise history…
            </div>
          ) : sessions.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-200 px-6 py-12 text-center dark:border-slate-800">
              <History className="mx-auto mb-2.5 h-8 w-8 text-slate-300 dark:text-slate-700" />
              <p className="text-sm font-medium text-slate-700 dark:text-slate-300">
                No completed sessions yet
              </p>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                Finish a workout with {target.exerciseName} to unlock your history and
                progression trend here.
              </p>
            </div>
          ) : (
            <>
              {/* Summary KPI strip */}
              {!isCardio && !isBwOnly && stats.bestE1rm != null && stats.bestE1rm > 0 && (
                <div className="flex rounded-lg border border-slate-200 bg-slate-50 p-1 text-xs dark:border-slate-800 dark:bg-[#0B0E14]">
                  <button
                    type="button"
                    onClick={() => setActiveTab("history")}
                    className={`flex-1 rounded-md py-1.5 font-semibold transition ${
                      activeTab === "history"
                        ? "bg-blue-600 text-white"
                        : "text-slate-500 hover:text-slate-900 dark:hover:text-slate-200"
                    }`}
                  >
                    Session History ({sessions.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveTab("repmax")}
                    className={`flex-1 rounded-md py-1.5 font-semibold transition ${
                      activeTab === "repmax"
                        ? "bg-blue-600 text-white"
                        : "text-slate-500 hover:text-slate-900 dark:hover:text-slate-200"
                    }`}
                  >
                    %1RM &amp; Rep Maxes
                  </button>
                </div>
              )}

              {activeTab === "repmax" && stats.bestE1rm != null && stats.bestE1rm > 0 ? (
                (() => {
                  const table = buildRepMaxTable(stats.bestE1rm);
                  const toDisplay = (kg: number) =>
                    target.unit === "lb" ? kgToLb(kg) : Math.round(kg * 10) / 10;
                  return (
                    <div className="space-y-4">
                      <div>
                        <div className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                          Estimated Rep Maxes (from {formatWeight(stats.bestE1rm, target.unit)} e1RM)
                        </div>
                        <div className="grid grid-cols-3 gap-2">
                          {table.repMaxes.map((row) => (
                            <div
                              key={row.reps}
                              className="rounded-xl border border-slate-200 bg-slate-50 p-2.5 text-center dark:border-slate-800 dark:bg-[#0B0E14]"
                            >
                              <div className="text-[10px] font-semibold text-slate-500">
                                {row.reps}RM ({row.pct}%)
                              </div>
                              <div className="mt-0.5 font-mono text-sm font-bold text-slate-900 dark:text-slate-100">
                                {formatWeight(row.weightKg, target.unit)}
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>

                      <div>
                        <div className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                          Training %1RM Working Weights
                        </div>
                        <div className="divide-y divide-slate-100 rounded-xl border border-slate-200 bg-slate-50 dark:divide-slate-800 dark:border-slate-800 dark:bg-[#0B0E14]">
                          {table.percentages.map((row) => (
                            <div
                              key={row.pct}
                              className="flex items-center justify-between px-3 py-2 text-xs"
                            >
                              <div className="flex items-center gap-2.5">
                                <span className="w-10 font-mono font-bold text-blue-500">
                                  {row.pct}%
                                </span>
                                <span className="font-mono font-semibold text-slate-900 dark:text-slate-100">
                                  {formatWeight(row.weightKg, target.unit)}
                                </span>
                                <span className="text-[11px] text-slate-400">
                                  ~{row.estReps} reps
                                </span>
                              </div>
                              {onLoadPlateCalc && (
                                <button
                                  type="button"
                                  onClick={() => onLoadPlateCalc(toDisplay(row.weightKg))}
                                  className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-1 text-[10px] font-semibold text-slate-600 hover:border-blue-500 hover:text-blue-500 dark:border-slate-700 dark:bg-[#131822] dark:text-slate-300"
                                >
                                  <Calculator className="h-3 w-3" />
                                  Plates
                                </button>
                              )}
                            </div>
                          ))}
                        </div>
                      </div>
                    </div>
                  );
                })()
              ) : (
              <>
              <div className="grid grid-cols-3 gap-2.5">
                <div className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 dark:border-slate-800 dark:bg-[#0B0E14]">
                  <p className="text-[10px] font-semibold tracking-wider text-slate-500 uppercase">
                    Sessions
                  </p>
                  <p className="mt-1 font-mono text-base font-bold text-slate-900 dark:text-slate-100">
                    {sessions.length}
                  </p>
                </div>

                {!isCardio && !isBwOnly && (
                  <>
                    <div className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 dark:border-slate-800 dark:bg-[#0B0E14]">
                      <p className="text-[10px] font-semibold tracking-wider text-slate-500 uppercase">
                        Heaviest
                      </p>
                      <p className="mt-1 font-mono text-base font-bold text-slate-900 dark:text-slate-100">
                        {stats.bestWeight != null
                          ? formatWeight(stats.bestWeight, target.unit)
                          : "—"}
                      </p>
                    </div>
                    <div className="rounded-xl border border-amber-500/25 bg-amber-500/5 px-3 py-2.5">
                      <p className="flex items-center gap-1 text-[10px] font-semibold tracking-wider text-amber-500 uppercase">
                        <Trophy className="h-3 w-3" />
                        Best e1RM
                      </p>
                      <p className="mt-1 font-mono text-base font-bold text-amber-500">
                        {stats.bestE1rm != null
                          ? formatWeight(stats.bestE1rm, target.unit)
                          : "—"}
                      </p>
                    </div>
                  </>
                )}

                {isBwOnly && (
                  <>
                    <div className="rounded-xl border border-amber-500/25 bg-amber-500/5 px-3 py-2.5">
                      <p className="flex items-center gap-1 text-[10px] font-semibold tracking-wider text-amber-500 uppercase">
                        <Trophy className="h-3 w-3" />
                        Best Set
                      </p>
                      <p className="mt-1 font-mono text-base font-bold text-amber-500">
                        {stats.bestReps != null ? `${stats.bestReps} reps` : "—"}
                      </p>
                    </div>
                    <div className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 dark:border-slate-800 dark:bg-[#0B0E14]">
                      <p className="text-[10px] font-semibold tracking-wider text-slate-500 uppercase">
                        Last Session
                      </p>
                      <p className="mt-1 font-mono text-sm font-bold text-slate-900 dark:text-slate-100">
                        {formatShortDate(sessions[0].startedAt)}
                      </p>
                    </div>
                  </>
                )}

                {isCardio && (
                  <>
                    <div className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 dark:border-slate-800 dark:bg-[#0B0E14]">
                      <p className="text-[10px] font-semibold tracking-wider text-slate-500 uppercase">
                        Longest Time
                      </p>
                      <p className="mt-1 font-mono text-base font-bold text-slate-900 dark:text-slate-100">
                        {stats.bestDuration > 0 ? formatDuration(stats.bestDuration) : "—"}
                      </p>
                    </div>
                    <div className="rounded-xl border border-blue-500/25 bg-blue-500/5 px-3 py-2.5">
                      <p className="text-[10px] font-semibold tracking-wider text-blue-500 uppercase">
                        Best Distance
                      </p>
                      <p className="mt-1 font-mono text-base font-bold text-blue-500">
                        {stats.bestDistance > 0
                          ? formatDistance(stats.bestDistance, distanceUnit)
                          : "—"}
                      </p>
                    </div>
                  </>
                )}
              </div>

              {/* Sparkline Trend */}
              {trendPoints.length >= 2 && (
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 dark:border-slate-800 dark:bg-[#0B0E14]">
                  <div className="mb-2 flex items-center justify-between">
                    <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold tracking-wider text-slate-500 uppercase">
                      <TrendingUp className="h-3.5 w-3.5 text-blue-500" />
                      {trendMetricLabel}
                    </span>
                    <span className="font-mono text-xs font-semibold text-blue-500">
                      Latest: {formatTrendValue(trendPoints[trendPoints.length - 1].value)}
                    </span>
                  </div>
                  <TrendSparkline points={trendPoints} />
                </div>
              )}

              {/* Session List */}
              <div className="space-y-2.5">
                {sessions.map((session: ExerciseSessionHistory) => (
                  <div
                    key={`${session.workoutId}-${session.startedAt}`}
                    className="rounded-xl border border-slate-200 bg-white p-3.5 dark:border-slate-800 dark:bg-[#0F131C]"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="min-w-0">
                        <p className="truncate text-sm font-semibold text-slate-900 dark:text-slate-100">
                          {session.workoutTitle}
                        </p>
                        <p className="mt-0.5 inline-flex items-center gap-1 text-[11px] text-slate-500 dark:text-slate-400">
                          <Calendar className="h-3 w-3" />
                          {new Date(session.startedAt).toLocaleDateString(undefined, {
                            weekday: "short",
                            month: "short",
                            day: "numeric",
                            year: "numeric",
                          })}
                        </p>
                      </div>
                      <div className="flex items-center gap-2 text-right font-mono text-[11px]">
                        {!isCardio && session.bestE1rmKg != null && (
                          <span className="rounded-md bg-blue-500/10 px-2 py-0.5 font-semibold text-blue-500">
                            e1RM {formatWeight(session.bestE1rmKg, target.unit)}
                          </span>
                        )}
                        {!isCardio && session.sessionVolumeKg > 0 && (
                          <span className="text-slate-400">
                            {formatVolume(session.sessionVolumeKg, target.unit)}
                          </span>
                        )}
                      </div>
                    </div>

                    {session.notes && (
                      <div className="mt-2 flex items-start gap-1.5 rounded-lg bg-slate-50 px-2.5 py-1.5 text-xs text-slate-600 dark:bg-[#0B0E14] dark:text-slate-300">
                        <StickyNote className="mt-0.5 h-3 w-3 shrink-0 text-blue-400" />
                        <span>{session.notes}</span>
                      </div>
                    )}

                    <div className="mt-2.5 flex flex-wrap gap-1.5">
                      {session.sets.map((s, idx) => {
                        const badge = SET_BADGE[s.setType];
                        return (
                          <div
                            key={`${session.workoutId}-s-${s.setIndex}-${idx}`}
                            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 font-mono text-xs text-slate-800 dark:border-slate-800 dark:bg-[#151923] dark:text-slate-200"
                          >
                            {badge ? (
                              <span
                                className={`rounded px-1 text-[10px] font-bold ${badge.cls}`}
                              >
                                {badge.label}
                              </span>
                            ) : (
                              <span className="text-[10px] text-slate-400">
                                #{idx + 1}
                              </span>
                            )}
                            <span>
                              {formatSetLabel(
                                s,
                                target.exerciseType,
                                target.unit,
                                distanceUnit,
                              )}
                            </span>
                            {s.rpe != null && (
                              <span className="text-[10px] text-slate-400">
                                @{s.rpe}
                              </span>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>
              </>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}

function TrendSparkline({
  points,
}: {
  points: { workoutId: string; dateLabel: string; value: number }[];
}) {
  const width = 460;
  const height = 84;
  const padX = 14;
  const padY = 12;

  const vals = points.map((p) => p.value);
  const minVal = Math.min(...vals);
  const maxVal = Math.max(...vals);
  const span = Math.max(maxVal - minVal, maxVal * 0.1, 1);

  const coords = points.map((p, i) => {
    const x =
      points.length === 1
        ? width / 2
        : padX + (i / (points.length - 1)) * (width - padX * 2);
    const norm = (p.value - minVal) / span;
    const y = height - padY - norm * (height - padY * 2);
    return { x, y, ...p };
  });

  const linePath = coords
    .map((c, i) => `${i === 0 ? "M" : "L"}${c.x.toFixed(1)},${c.y.toFixed(1)}`)
    .join(" ");
  const areaPath = `${linePath} L${coords[coords.length - 1].x.toFixed(1)},${height - padY} L${coords[0].x.toFixed(1)},${height - padY} Z`;

  return (
    <div>
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="h-20 w-full overflow-visible"
        role="img"
        aria-label="Exercise progression trend"
      >
        <defs>
          <linearGradient id="ironlogHistoryGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#3B82F6" stopOpacity="0.32" />
            <stop offset="100%" stopColor="#3B82F6" stopOpacity="0.02" />
          </linearGradient>
        </defs>
        <path d={areaPath} fill="url(#ironlogHistoryGrad)" />
        <path
          d={linePath}
          fill="none"
          stroke="#3B82F6"
          strokeWidth="2.4"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        {coords.map((c, idx) => (
          <circle
            key={`${c.workoutId}-${idx}`}
            cx={c.x}
            cy={c.y}
            r={idx === coords.length - 1 ? 4.2 : 3}
            fill={idx === coords.length - 1 ? "#3B82F6" : "#60A5FA"}
            stroke="#0B0E14"
            strokeWidth="1.5"
          />
        ))}
      </svg>
      <div className="mt-1 flex items-center justify-between text-[10px] text-slate-400">
        <span>{points[0].dateLabel}</span>
        <span>{points[points.length - 1].dateLabel}</span>
      </div>
    </div>
  );
}
