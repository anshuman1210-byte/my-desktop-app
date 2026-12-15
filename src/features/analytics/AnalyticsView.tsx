import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  PolarAngleAxis,
  PolarGrid,
  PolarRadiusAxis,
  Radar,
  RadarChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  Activity,
  Award,
  Download,
  Flame,
  HeartPulse,
  Search,
  Target,
  TrendingUp,
  Trophy,
  Watch,
} from "lucide-react";
import { ipc } from "../../lib/ipc";
import {
  buildRepMaxTable,
  downloadOrShareTextFile,
  formatDistance,
  formatDuration,
  formatVolume,
  formatWeight,
  kgToLb,
} from "../../lib/units";
import { useSettingsStore } from "../../stores/useSettingsStore";
import { toast } from "../../stores/useToastStore";
import { buildCsv } from "../../lib/csv";
import { READINESS_TAGS, tagChipClasses } from "../../lib/readinessTags";
import { MuscleHeatmapSvg } from "./MuscleHeatmapSvg";

type AnalyticsTab = "overview" | "muscles" | "progress" | "cardio" | "prs";

const ANALYTICS_TABS: { key: AnalyticsTab; label: string }[] = [
  { key: "overview", label: "Overview" },
  { key: "muscles", label: "Muscles & Recovery" },
  { key: "progress", label: "Exercise Progress" },
  { key: "cardio", label: "Cardio & Readiness" },
  { key: "prs", label: "PR Ledger" },
];

const RANGES: { label: string; days: number | null }[] = [
  { label: "7D", days: 7 },
  { label: "30D", days: 30 },
  { label: "90D", days: 90 },
  { label: "1Y", days: 365 },
  { label: "ALL", days: null },
];

type ProgressMetric =
  | "bestE1rmKg"
  | "maxWeightKg"
  | "sessionVolumeKg"
  | "bestSetVolumeKg"
  | "totalReps"
  | "bestDurationSeconds"
  | "totalDurationSeconds"
  | "totalDistanceMeters";

export function AnalyticsView() {
  const settings = useSettingsStore((s) => s.settings);
  const unit = settings?.units.weight ?? "kg";
  const distanceUnit = settings?.units.distance ?? "km";
  const secondaryFactor = settings?.analytics.secondaryMuscleFactor ?? 0.5;
  const [days, setDays] = useState<number | null>(90);
  const [activeTab, setActiveTab] = useState<AnalyticsTab>("overview");
  const [selectedExerciseId, setSelectedExerciseId] = useState<string>(
    "ex-barbell-bench-press",
  );
  const [hasAutoPicked, setHasAutoPicked] = useState(false);
  const [exerciseSearch, setExerciseSearch] = useState("");
  const [metric, setMetric] = useState<ProgressMetric>("bestE1rmKg");
  const [prCurrentOnly, setPrCurrentOnly] = useState(true);
  const [prSearch, setPrSearch] = useState("");
  const [prTypeFilter, setPrTypeFilter] = useState<string>("all");
  const [cardioMetric, setCardioMetric] = useState<"minutes" | "distance">("minutes");
  const [volumeZonePreset, setVolumeZonePreset] = useState<
    "maintenance" | "hypertrophy" | "high"
  >("hypertrophy");
  const [exportNotice, setExportNotice] = useState<string | null>(null);

  const overviewQuery = useQuery({
    queryKey: ["analyticsOverview", days],
    queryFn: () => ipc.getAnalyticsOverview(days),
  });

  const muscleQuery = useQuery({
    queryKey: ["analyticsMuscles", days],
    queryFn: () => ipc.getMuscleVolume(days),
  });

  const weeklyMuscleQuery = useQuery({
    queryKey: ["analyticsMuscles", 7],
    queryFn: () => ipc.getMuscleVolume(7),
  });

  const recoveryQuery = useQuery({
    queryKey: ["analyticsRecovery"],
    queryFn: ipc.getMuscleRecovery,
  });

  const cardioQuery = useQuery({
    queryKey: ["analyticsCardio", days],
    queryFn: () => ipc.getCardioSummary(days),
  });

  const comparisonQuery = useQuery({
    queryKey: ["analyticsPeriodComparison", days],
    queryFn: () => ipc.getPeriodComparison(days),
  });

  const strengthQuery = useQuery({
    queryKey: ["analyticsStrengthStandards"],
    queryFn: ipc.getStrengthStandards,
  });

  const fatigueQuery = useQuery({
    queryKey: ["analyticsFatigue"],
    queryFn: ipc.getFatigueCheck,
  });

  const taggedWorkoutsQuery = useQuery({
    queryKey: ["workoutHistory", "", false, 200],
    queryFn: () => ipc.listWorkouts({ limit: 200, offset: 0 }),
  });

  const exercisesQuery = useQuery({
    queryKey: ["exercises", "", "", ""],
    queryFn: () => ipc.searchExercises({}),
  });

  const loggedExercisesQuery = useQuery({
    queryKey: ["analyticsLoggedExercises"],
    queryFn: ipc.getLoggedExercises,
  });

  useEffect(() => {
    const logged = loggedExercisesQuery.data;
    if (!hasAutoPicked && logged && logged.length > 0) {
      const hasDefault = logged.some((e) => e.exerciseId === selectedExerciseId);
      if (!hasDefault) {
        setSelectedExerciseId(logged[0].exerciseId);
      }
      setHasAutoPicked(true);
    }
  }, [loggedExercisesQuery.data, hasAutoPicked, selectedExerciseId]);

  const exportCsvMut = useMutation({
    mutationFn: ipc.exportWorkoutsCsv,
    onSuccess: async (res) => {
      const filename = `ironlog-workouts-${new Date().toISOString().slice(0, 10)}.csv`;
      await downloadOrShareTextFile(
        res.csvContent,
        filename,
        "text/csv;charset=utf-8",
      );
      setExportNotice(
        `Exported ${res.workoutCount} workouts (${res.rowCount} sets) to CSV (saved to ${res.savedPath}).`,
      );
      toast.success(
        "Exported workouts CSV",
        `${res.workoutCount} workouts · ${res.rowCount} sets`,
      );
      window.setTimeout(() => setExportNotice(null), 4500);
    },
  });

  const progressQuery = useQuery({
    queryKey: ["analyticsExerciseProgress", selectedExerciseId, days],
    queryFn: () => ipc.getExerciseProgress(selectedExerciseId, days),
    enabled: !!selectedExerciseId,
  });

  const prQuery = useQuery({
    queryKey: ["analyticsPrLedger", prCurrentOnly],
    queryFn: () => ipc.getPrLedger({ currentOnly: prCurrentOnly, limit: 100 }),
  });

  const overview = overviewQuery.data;
  const muscles = muscleQuery.data ?? [];
  const cardio = cardioQuery.data;

  const cardioWeeklyData = useMemo(
    () =>
      (cardio?.weekly ?? []).map((w) => ({
        week: w.weekStart.slice(5),
        minutes: Math.round((w.durationSeconds / 60) * 10) / 10,
        distance:
          distanceUnit === "mi"
            ? Math.round((w.distanceMeters / 1609.344) * 100) / 100
            : Math.round((w.distanceMeters / 1000) * 100) / 100,
        sessions: w.sessions,
      })),
    [cardio, distanceUnit],
  );

  const avgPaceLabel = useMemo(() => {
    const secPerKm = cardio?.avgPaceSecPerKm;
    if (!secPerKm || secPerKm <= 0) return "—";
    const secPerUnit = distanceUnit === "mi" ? secPerKm * 1.609344 : secPerKm;
    const mins = Math.floor(secPerUnit / 60);
    const secs = Math.round(secPerUnit % 60);
    return `${mins}:${String(secs).padStart(2, "0")} /${distanceUnit}`;
  }, [cardio, distanceUnit]);

  const convertVal = (kg: number) => (unit === "lb" ? kgToLb(kg) : Math.round(kg * 10) / 10);

  const weeklyChartData = useMemo(
    () =>
      (overview?.weeklyVolume ?? []).map((w) => ({
        week: w.weekStart.slice(5),
        volume: Math.round(convertVal(w.volumeKg)),
        sets: w.workingSets,
        workouts: w.workouts,
      })),
    [overview, unit],
  );

  const selectedExType = progressQuery.data?.exerciseType ?? "weight_reps";

  useEffect(() => {
    if (selectedExType === "duration") {
      if (metric !== "bestDurationSeconds" && metric !== "totalDurationSeconds") {
        setMetric("bestDurationSeconds");
      }
    } else if (selectedExType === "distance_duration") {
      if (
        metric !== "totalDistanceMeters" &&
        metric !== "totalDurationSeconds" &&
        metric !== "bestDurationSeconds"
      ) {
        setMetric("totalDistanceMeters");
      }
    } else if (selectedExType === "bodyweight_reps") {
      if (
        metric === "bestDurationSeconds" ||
        metric === "totalDurationSeconds" ||
        metric === "totalDistanceMeters"
      ) {
        setMetric("totalReps");
      }
    } else if (
      metric === "bestDurationSeconds" ||
      metric === "totalDurationSeconds" ||
      metric === "totalDistanceMeters"
    ) {
      setMetric("bestE1rmKg");
    }
  }, [selectedExType, metric]);

  const metricUnitLabel =
    metric === "totalReps"
      ? "reps"
      : metric === "bestDurationSeconds" || metric === "totalDurationSeconds"
        ? "sec"
        : metric === "totalDistanceMeters"
          ? distanceUnit
          : unit;

  const exerciseChartData = useMemo(
    () =>
      (progressQuery.data?.points ?? []).map((p) => {
        let value: number;
        if (metric === "totalReps" || metric === "bestDurationSeconds" || metric === "totalDurationSeconds") {
          value = p[metric];
        } else if (metric === "totalDistanceMeters") {
          const divisor = distanceUnit === "mi" ? 1609.344 : 1000;
          value = Math.round((p.totalDistanceMeters / divisor) * 100) / 100;
        } else {
          value = convertVal(p[metric]);
        }
        return {
          date: p.date.slice(5),
          value,
          title: p.workoutTitle,
        };
      }),
    [progressQuery.data, metric, unit, distanceUnit],
  );

  // Build last 112 days (16 weeks) grid for consistency heatmap in local timezone
  const calendarDays = useMemo(() => {
    const map = new Map<string, number>();
    for (const d of overview?.consistencyDays ?? []) {
      map.set(d.date, d.workouts);
    }
    const today = new Date();
    const cells: { date: string; count: number }[] = [];
    for (let i = 111; i >= 0; i--) {
      const dt = new Date(today.getFullYear(), today.getMonth(), today.getDate() - i);
      const yyyy = dt.getFullYear();
      const mm = String(dt.getMonth() + 1).padStart(2, "0");
      const dd = String(dt.getDate()).padStart(2, "0");
      const iso = `${yyyy}-${mm}-${dd}`;
      cells.push({ date: iso, count: map.get(iso) ?? 0 });
    }
    return cells;
  }, [overview]);

  const activeMuscles = muscles.filter((m) => m.effectiveSets > 0);
  const maxMuscleSets = Math.max(1, ...activeMuscles.map((m) => m.effectiveSets));

  const splitBalance = useMemo(() => {
    const buckets = {
      upper_push: 0,
      upper_pull: 0,
      legs: 0,
      core_cardio: 0,
    };
    for (const m of muscles) {
      if (m.region === "upper_push") buckets.upper_push += m.effectiveSets;
      else if (m.region === "upper_pull") buckets.upper_pull += m.effectiveSets;
      else if (m.region === "legs") buckets.legs += m.effectiveSets;
      else buckets.core_cardio += m.effectiveSets;
    }
    const total =
      buckets.upper_push + buckets.upper_pull + buckets.legs + buckets.core_cardio;
    const pushPullRatio =
      buckets.upper_pull > 0
        ? Math.round((buckets.upper_push / buckets.upper_pull) * 100) / 100
        : null;
    return {
      total,
      pushPullRatio,
      segments: [
        { key: "push", label: "Upper Push", sets: Math.round(buckets.upper_push * 10) / 10, color: "bg-blue-500" },
        { key: "pull", label: "Upper Pull", sets: Math.round(buckets.upper_pull * 10) / 10, color: "bg-emerald-500" },
        { key: "legs", label: "Legs", sets: Math.round(buckets.legs * 10) / 10, color: "bg-amber-500" },
        { key: "core", label: "Core & Cardio", sets: Math.round(buckets.core_cardio * 10) / 10, color: "bg-violet-500" },
      ],
    };
  }, [muscles]);

  const { filteredLoggedExercises, filteredOtherExercises } = useMemo(() => {
    const logged = loggedExercisesQuery.data ?? [];
    const loggedIds = new Set(logged.map((l) => l.exerciseId));
    const q = exerciseSearch.trim().toLowerCase();
    const fLogged = q
      ? logged.filter((e) => e.exerciseName.toLowerCase().includes(q))
      : logged;
    const fOthers = (exercisesQuery.data ?? []).filter(
      (e) => !loggedIds.has(e.id) && (!q || e.name.toLowerCase().includes(q)),
    );
    return { filteredLoggedExercises: fLogged, filteredOtherExercises: fOthers };
  }, [loggedExercisesQuery.data, exercisesQuery.data, exerciseSearch]);

  return (
    <div className="mx-auto max-w-6xl space-y-6 pb-10">
      {/* Header + Timeframe Selector */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900 dark:text-slate-100">
            Analytics & Progress
          </h1>
          <p className="mt-0.5 text-sm text-slate-500 dark:text-slate-400">
            Real-time SQLite aggregations for strength curves, fractional muscle volume, and PRs.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={exportCsvMut.isPending}
            onClick={() => exportCsvMut.mutate()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 transition hover:border-blue-500/50 hover:text-blue-600 dark:border-slate-800 dark:bg-[#131822] dark:text-slate-200"
          >
            <Download className="h-3.5 w-3.5" />
            {exportCsvMut.isPending ? "Exporting..." : "Export CSV"}
          </button>

          <div className="flex rounded-lg border border-slate-200 bg-white p-1 dark:border-slate-800 dark:bg-[#131822]">
            {RANGES.map((r) => (
              <button
                key={r.label}
                onClick={() => setDays(r.days)}
                className={`rounded-md px-3 py-1 text-xs font-semibold transition ${
                  days === r.days
                    ? "bg-blue-600 text-white"
                    : "text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200"
                }`}
              >
                {r.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Sticky Segmented Analytics Sub-Tabs */}
      <div className="sticky top-0 z-20 -mx-3.5 border-b border-slate-200/80 bg-slate-50/90 px-3.5 py-2 backdrop-blur-md sm:-mx-5 sm:px-5 md:-mx-6 md:px-6 dark:border-slate-800/80 dark:bg-[#0B0E14]/90">
        <div className="flex gap-1.5 overflow-x-auto pb-0.5">
          {ANALYTICS_TABS.map((tab) => {
            const isActive = activeTab === tab.key;
            const prBadge =
              tab.key === "prs" && (prQuery.data?.length ?? 0) > 0
                ? prQuery.data!.length
                : null;
            return (
              <button
                key={tab.key}
                type="button"
                onClick={() => setActiveTab(tab.key)}
                className={`inline-flex shrink-0 items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                  isActive
                    ? "bg-blue-600 text-white shadow-sm"
                    : "border border-slate-200 bg-white text-slate-600 hover:border-blue-500/40 hover:text-slate-900 dark:border-slate-800 dark:bg-[#131822] dark:text-slate-300 dark:hover:text-white"
                }`}
              >
                <span>{tab.label}</span>
                {prBadge !== null && (
                  <span
                    className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold ${
                      isActive
                        ? "bg-white/20 text-white"
                        : "bg-amber-500/15 text-amber-500"
                    }`}
                  >
                    {prBadge}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>

      {exportNotice && (
        <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-2.5 text-xs font-medium text-emerald-500">
          {exportNotice}
        </div>
      )}

      {activeTab === "overview" && (
        <>
      {/* Smart Deload & Fatigue Readiness Banner */}
      {fatigueQuery.data && fatigueQuery.data.consecutiveTrainingWeeks > 0 && (
        <div
          className={`flex flex-wrap items-center justify-between gap-3 rounded-xl border px-4 py-3 text-xs ${
            fatigueQuery.data.needsDeload
              ? "border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300"
              : fatigueQuery.data.level === "building"
                ? "border-blue-500/30 bg-blue-500/5 text-slate-700 dark:text-slate-200"
                : "border-emerald-500/30 bg-emerald-500/5 text-slate-700 dark:text-slate-200"
          }`}
        >
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-bold uppercase tracking-wider">
                {fatigueQuery.data.needsDeload
                  ? "🌿 Deload Recommended"
                  : fatigueQuery.data.level === "building"
                    ? "⚡ Productive Training Block"
                    : "✅ Readiness: Fresh"}
              </span>
              <span className="rounded-full bg-black/10 px-2 py-0.5 font-mono text-[10px] font-semibold dark:bg-white/10">
                {fatigueQuery.data.consecutiveTrainingWeeks}w block
              </span>
              {fatigueQuery.data.avgRecentRpe != null && (
                <span className="rounded-full bg-black/10 px-2 py-0.5 font-mono text-[10px] font-semibold dark:bg-white/10">
                  14d avg RPE {fatigueQuery.data.avgRecentRpe}
                </span>
              )}
            </div>
            <p className="mt-1 text-xs opacity-90">{fatigueQuery.data.reason}</p>
          </div>
        </div>
      )}

      {/* KPI Row */}
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-5">
        <KpiCard label="Workouts" value={String(overview?.totalWorkouts ?? 0)} />
        <KpiCard
          label="Total Volume"
          value={formatVolume(overview?.totalVolumeKg ?? 0, unit)}
        />
        <KpiCard label="Working Sets" value={String(overview?.totalWorkingSets ?? 0)} />
        <KpiCard
          label="Avg Duration"
          value={formatDuration(overview?.avgDurationSeconds ?? 0)}
        />
        <KpiCard
          label="Weekly Streak"
          value={`${overview?.currentStreakWeeks ?? 0} wk`}
          accent
        />
      </div>

      {/* Muscle Distribution Radar + Period Recap Report Card */}
      {comparisonQuery.data && (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
          <section className="rounded-xl border border-slate-200 bg-white p-5 lg:col-span-6 dark:border-slate-800/80 dark:bg-[#131822]">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Muscle Distribution Radar
                </h2>
                <p className="text-xs text-slate-500">
                  Last {comparisonQuery.data.periodDays}d vs. previous{" "}
                  {comparisonQuery.data.periodDays}d (fractional effective sets).
                </p>
              </div>
            </div>
            <div className="mt-3 h-64">
              {comparisonQuery.data.radar.every(
                (p) => p.currentSets === 0 && p.previousSets === 0,
              ) ? (
                <EmptyChartState message="Complete workouts to compare your muscle distribution radar." />
              ) : (
                <ResponsiveContainer width="100%" height="100%">
                  <RadarChart
                    cx="50%"
                    cy="50%"
                    outerRadius="72%"
                    data={comparisonQuery.data.radar}
                  >
                    <PolarGrid stroke="#334155" strokeOpacity={0.45} />
                    <PolarAngleAxis
                      dataKey="axis"
                      tick={{ fontSize: 11, fill: "#94A3B8" }}
                    />
                    <PolarRadiusAxis
                      tick={{ fontSize: 9, fill: "#64748B" }}
                      axisLine={false}
                    />
                    <Radar
                      name={`Previous ${comparisonQuery.data.periodDays}d`}
                      dataKey="previousSets"
                      stroke="#64748B"
                      fill="#64748B"
                      fillOpacity={0.18}
                      strokeDasharray="4 3"
                    />
                    <Radar
                      name={`Last ${comparisonQuery.data.periodDays}d`}
                      dataKey="currentSets"
                      stroke="#3B82F6"
                      fill="#3B82F6"
                      fillOpacity={0.34}
                      strokeWidth={2}
                    />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: "#0F172A",
                        borderColor: "#1E293B",
                        borderRadius: "0.5rem",
                        fontSize: "12px",
                      }}
                    />
                    <Legend wrapperStyle={{ fontSize: "11px" }} />
                  </RadarChart>
                </ResponsiveContainer>
              )}
            </div>
          </section>

          <section className="rounded-xl border border-slate-200 bg-white p-5 lg:col-span-6 dark:border-slate-800/80 dark:bg-[#131822]">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  {comparisonQuery.data.periodDays === 30
                    ? "Monthly Report Card"
                    : `${comparisonQuery.data.periodDays}-Day Report Card`}
                </h2>
                <p className="text-xs text-slate-500">
                  Side-by-side comparison against your prior{" "}
                  {comparisonQuery.data.periodDays} days.
                </p>
              </div>
              <span className="rounded-full bg-blue-500/10 px-2.5 py-0.5 text-[11px] font-semibold text-blue-500">
                vs. Prior {comparisonQuery.data.periodDays}d
              </span>
            </div>

            <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3">
              <PeriodDeltaTile
                label="Workouts"
                value={String(comparisonQuery.data.current.workouts)}
                current={comparisonQuery.data.current.workouts}
                previous={comparisonQuery.data.previous.workouts}
              />
              <PeriodDeltaTile
                label="Volume"
                value={formatVolume(comparisonQuery.data.current.volumeKg, unit)}
                current={comparisonQuery.data.current.volumeKg}
                previous={comparisonQuery.data.previous.volumeKg}
              />
              <PeriodDeltaTile
                label="Working Sets"
                value={String(comparisonQuery.data.current.workingSets)}
                current={comparisonQuery.data.current.workingSets}
                previous={comparisonQuery.data.previous.workingSets}
              />
              <PeriodDeltaTile
                label="Total Time"
                value={formatDuration(comparisonQuery.data.current.durationSeconds)}
                current={comparisonQuery.data.current.durationSeconds}
                previous={comparisonQuery.data.previous.durationSeconds}
              />
              <PeriodDeltaTile
                label="New PRs"
                value={String(comparisonQuery.data.current.prCount)}
                current={comparisonQuery.data.current.prCount}
                previous={comparisonQuery.data.previous.prCount}
              />
              <div className="rounded-xl border border-slate-200/80 bg-slate-50 p-3 dark:border-slate-800 dark:bg-[#0B0E14]">
                <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                  Top Focus
                </div>
                <div className="mt-1 truncate text-base font-bold text-blue-500">
                  {(() => {
                    const top = [...comparisonQuery.data.radar].sort(
                      (a, b) => b.currentSets - a.currentSets,
                    )[0];
                    return top && top.currentSets > 0 ? top.axis : "—";
                  })()}
                </div>
                <div className="mt-1 text-[10px] text-slate-400">
                  {(() => {
                    const top = [...comparisonQuery.data.radar].sort(
                      (a, b) => b.currentSets - a.currentSets,
                    )[0];
                    return top && top.currentSets > 0
                      ? `${top.currentSets} eff. sets`
                      : "No sets yet";
                  })()}
                </div>
              </div>
            </div>
          </section>
        </div>
      )}

      {/* Weekly Volume + Consistency Heatmap */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        <section className="rounded-xl border border-slate-200 bg-white p-5 lg:col-span-7 dark:border-slate-800/80 dark:bg-[#131822]">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Weekly Training Volume ({unit})
          </h2>
          <div className="mt-4 h-56">
            {weeklyChartData.length === 0 ? (
              <EmptyChartState message="Complete a workout to populate weekly volume." />
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={weeklyChartData}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#1E293B" vertical={false} />
                  <XAxis dataKey="week" stroke="#64748B" fontSize={11} />
                  <YAxis stroke="#64748B" fontSize={11} />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: "#0F172A",
                      borderColor: "#1E293B",
                      borderRadius: "0.5rem",
                      fontSize: "12px",
                    }}
                  />
                  <Bar dataKey="volume" name={`Volume (${unit})`} fill="#2563EB" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            )}
          </div>
        </section>

        <section className="rounded-xl border border-slate-200 bg-white p-5 lg:col-span-5 dark:border-slate-800/80 dark:bg-[#131822]">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              16-Week Consistency
            </h2>
            <span className="inline-flex items-center gap-1 text-xs font-medium text-amber-500">
              <Flame className="h-3.5 w-3.5" />
              {overview?.currentStreakWeeks ?? 0}w streak
            </span>
          </div>
          <div className="mt-4 grid grid-flow-col grid-rows-7 gap-1.5">
            {calendarDays.map((cell) => (
              <div
                key={cell.date}
                title={`${cell.date}: ${cell.count} workout${cell.count === 1 ? "" : "s"}`}
                className={`h-4 w-full rounded-[3px] transition ${
                  cell.count === 0
                    ? "bg-slate-100 dark:bg-slate-800/80"
                    : cell.count === 1
                      ? "bg-emerald-500/80"
                      : "bg-emerald-400"
                }`}
              />
            ))}
          </div>
          <p className="mt-3 text-[11px] text-slate-500">
            Each square represents one day over the past 16 weeks.
          </p>

          {/* Weekday Training Cadence */}
          {(() => {
            const labels = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
            const counts = [0, 0, 0, 0, 0, 0, 0];
            for (const cell of calendarDays) {
              if (cell.count <= 0) continue;
              const [y, m, d] = cell.date.split("-").map(Number);
              if (!y || !m || !d) continue;
              const dow = new Date(y, m - 1, d).getDay(); // 0=Sun..6=Sat
              const monIdx = (dow + 6) % 7;
              counts[monIdx] += cell.count;
            }
            const maxCount = Math.max(...counts, 0);
            const topIdx = maxCount > 0 ? counts.indexOf(maxCount) : -1;
            return (
              <div className="mt-4 border-t border-slate-100 pt-3.5 dark:border-slate-800/80">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="font-semibold text-slate-600 dark:text-slate-300">
                    Training Cadence (16w)
                  </span>
                  {topIdx >= 0 && (
                    <span className="rounded-full bg-blue-500/10 px-2 py-0.5 font-semibold text-blue-500">
                      Top day: {labels[topIdx]} ({maxCount})
                    </span>
                  )}
                </div>
                <div className="mt-2.5 grid grid-cols-7 gap-1.5">
                  {labels.map((lbl, idx) => {
                    const c = counts[idx];
                    const hPct = maxCount > 0 ? Math.max(10, Math.round((c / maxCount) * 100)) : 0;
                    const isTop = idx === topIdx && maxCount > 0;
                    return (
                      <div
                        key={lbl}
                        title={`${lbl}: ${c} session${c === 1 ? "" : "s"}`}
                        className="flex flex-col items-center gap-1"
                      >
                        <div className="flex h-10 w-full items-end justify-center rounded bg-slate-100/80 p-0.5 dark:bg-slate-800/60">
                          {c > 0 && (
                            <div
                              className={`w-full rounded-xs transition-all ${
                                isTop ? "bg-blue-500" : "bg-emerald-500/75"
                              }`}
                              style={{ height: `${hPct}%` }}
                            />
                          )}
                        </div>
                        <span className="text-[10px] font-medium text-slate-500">
                          {lbl}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })()}
        </section>
      </div>
        </>
      )}

      {/* Muscle Recovery & Readiness */}
      {activeTab === "muscles" && (
      <section className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800/80 dark:bg-[#131822]">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-slate-100">
              <Activity className="h-4 w-4 text-emerald-500" />
              Muscle Recovery &amp; Readiness
            </h2>
            <p className="text-xs text-slate-500">
              Estimated recovery based on hours since last trained and your 72-hour effective set load.
            </p>
          </div>
          <div className="flex items-center gap-3 text-[11px] text-slate-500">
            <span className="inline-flex items-center gap-1">
              <span className="h-2 w-2 rounded-full bg-emerald-500" /> Fresh (85%+)
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="h-2 w-2 rounded-full bg-amber-500" /> Recovering
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="h-2 w-2 rounded-full bg-rose-500" /> Fatigued
            </span>
          </div>
        </div>

        {(recoveryQuery.data ?? []).every((m) => m.lastTrainedAt === null) ? (
          <div className="mt-4">
            <EmptyChartState message="Complete a workout to track muscle recovery and readiness." />
          </div>
        ) : (
          <div className="mt-4 grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
            {(recoveryQuery.data ?? [])
              .filter((m) => m.lastTrainedAt !== null || m.recentSets72h > 0)
              .map((m) => {
                const barCls =
                  m.status === "fresh"
                    ? "bg-emerald-500"
                    : m.status === "recovering"
                      ? "bg-amber-500"
                      : "bg-rose-500";
                const badgeCls =
                  m.status === "fresh"
                    ? "bg-emerald-500/15 text-emerald-500"
                    : m.status === "recovering"
                      ? "bg-amber-500/15 text-amber-500"
                      : "bg-rose-500/15 text-rose-500";
                const agoLabel =
                  m.hoursSinceTrained === null
                    ? "Not logged"
                    : m.hoursSinceTrained < 24
                      ? `${Math.round(m.hoursSinceTrained)}h ago`
                      : `${(m.hoursSinceTrained / 24).toFixed(1)}d ago`;

                return (
                  <div
                    key={m.muscleId}
                    className="rounded-lg border border-slate-200/80 bg-slate-50 p-3 dark:border-slate-800 dark:bg-[#0B0E14]"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate text-xs font-semibold text-slate-800 dark:text-slate-100">
                        {m.muscleName}
                      </span>
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10px] font-semibold capitalize ${badgeCls}`}
                      >
                        {m.recoveryPct}% · {m.status}
                      </span>
                    </div>
                    <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
                      <div
                        className={`h-full rounded-full ${barCls}`}
                        style={{ width: `${m.recoveryPct}%` }}
                      />
                    </div>
                    <div className="mt-1.5 flex items-center justify-between text-[11px] text-slate-500">
                      <span>Last hit: {agoLabel}</span>
                      <span>{m.recentSets72h} sets / 72h</span>
                    </div>
                  </div>
                );
              })}
          </div>
        )}
      </section>
      )}

      {/* Push / Pull / Legs / Core Movement Pattern Balance */}
      {activeTab === "muscles" && (() => {
        const list = muscleQuery.data ?? [];
        const groups = [
          { key: "upper_push", label: "Push", color: "bg-blue-500", dot: "bg-blue-500" },
          { key: "upper_pull", label: "Pull", color: "bg-emerald-500", dot: "bg-emerald-500" },
          { key: "legs", label: "Legs", color: "bg-violet-500", dot: "bg-violet-500" },
          { key: "core", label: "Core", color: "bg-amber-500", dot: "bg-amber-500" },
        ].map((g) => {
          const sets =
            Math.round(
              list
                .filter((m) => m.region === g.key)
                .reduce((sum, m) => sum + m.effectiveSets, 0) * 10,
            ) / 10;
          return { ...g, sets };
        });

        const totalSets = groups.reduce((s, g) => s + g.sets, 0);
        if (totalSets <= 0) return null;

        const pushSets = groups[0].sets;
        const pullSets = groups[1].sets;
        const ratio = pullSets > 0 ? Math.round((pushSets / pullSets) * 100) / 100 : null;
        const ratioStatus =
          ratio === null
            ? null
            : ratio > 1.25
              ? { label: `Push:Pull ${ratio}:1 · Push-Heavy`, cls: "bg-amber-500/15 text-amber-500" }
              : ratio < 0.8
                ? { label: `Push:Pull ${ratio}:1 · Pull-Heavy`, cls: "bg-blue-500/15 text-blue-500" }
                : { label: `Push:Pull ${ratio}:1 · Balanced`, cls: "bg-emerald-500/15 text-emerald-500" };

        return (
          <section className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800/80 dark:bg-[#131822]">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Push / Pull / Legs / Core Balance
                </h2>
                <p className="text-xs text-slate-500">
                  Effective set distribution across movement patterns over the selected range.
                </p>
              </div>
              {ratioStatus && (
                <span className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${ratioStatus.cls}`}>
                  {ratioStatus.label}
                </span>
              )}
            </div>

            <div className="mt-4 flex h-3.5 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
              {groups.map((g) => {
                const pct = (g.sets / totalSets) * 100;
                if (pct <= 0) return null;
                return (
                  <div
                    key={g.key}
                    style={{ width: `${pct}%` }}
                    title={`${g.label}: ${g.sets} eff. sets (${Math.round(pct)}%)`}
                    className={`${g.color} transition-all`}
                  />
                );
              })}
            </div>

            <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
              {groups.map((g) => {
                const pct = Math.round((g.sets / totalSets) * 100);
                return (
                  <div
                    key={g.key}
                    className="flex items-center justify-between rounded-lg bg-slate-50 px-3 py-2 text-xs dark:bg-[#0B0E14]"
                  >
                    <span className="inline-flex items-center gap-1.5 font-medium text-slate-700 dark:text-slate-300">
                      <span className={`h-2.5 w-2.5 rounded-full ${g.dot}`} />
                      {g.label}
                    </span>
                    <span className="font-mono font-semibold text-slate-900 dark:text-slate-100">
                      {pct}% <span className="text-[10px] font-normal text-slate-500">({g.sets})</span>
                    </span>
                  </div>
                );
              })}
            </div>
          </section>
        );
      })()}

      {/* Cardio & Apple Watch Conditioning */}
      {activeTab === "cardio" && (
      <section className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800/80 dark:bg-[#131822]">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-slate-100">
              <HeartPulse className="h-4 w-4 text-rose-500" />
              Cardio &amp; Conditioning
              <span className="inline-flex items-center gap-1 rounded-full bg-rose-500/10 px-2 py-0.5 text-[10px] font-medium text-rose-500">
                <Watch className="h-2.5 w-2.5" />
                Apple Watch &amp; Cardio
              </span>
            </h2>
            <p className="text-xs text-slate-500">
              Weekly cardio volume, pace, and lifting-vs-conditioning balance across logged and Apple Watch workouts.
            </p>
          </div>
          {cardio && cardio.totalSessions > 0 && (
            <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5 text-xs dark:border-slate-800 dark:bg-[#0B0E14]">
              <button
                type="button"
                onClick={() => setCardioMetric("minutes")}
                className={`rounded-md px-2.5 py-1 font-medium transition ${
                  cardioMetric === "minutes"
                    ? "bg-rose-500 text-white"
                    : "text-slate-500 hover:text-slate-900 dark:hover:text-slate-200"
                }`}
              >
                Minutes
              </button>
              <button
                type="button"
                onClick={() => setCardioMetric("distance")}
                className={`rounded-md px-2.5 py-1 font-medium transition ${
                  cardioMetric === "distance"
                    ? "bg-rose-500 text-white"
                    : "text-slate-500 hover:text-slate-900 dark:hover:text-slate-200"
                }`}
              >
                Distance ({distanceUnit})
              </button>
            </div>
          )}
        </div>

        {/* Lifting vs Cardio Mix Bar */}
        {cardio && cardio.liftingSessions + cardio.cardioSessions > 0 && (
          <div className="mt-4 rounded-xl border border-slate-200/80 bg-slate-50 p-3 dark:border-slate-800 dark:bg-[#0B0E14]">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="font-semibold text-slate-700 dark:text-slate-200">
                Lifting vs. Cardio Session Mix
              </span>
              <span className="text-[11px] text-slate-500">
                <strong className="text-blue-500">{cardio.liftingSessions}</strong> lifting ·{" "}
                <strong className="text-rose-500">{cardio.cardioSessions}</strong> cardio
              </span>
            </div>
            <div className="mt-2 flex h-2 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
              {cardio.liftingSessions > 0 && (
                <div
                  className="bg-blue-500"
                  style={{
                    width: `${(cardio.liftingSessions / (cardio.liftingSessions + cardio.cardioSessions)) * 100}%`,
                  }}
                />
              )}
              {cardio.cardioSessions > 0 && (
                <div
                  className="bg-rose-500"
                  style={{
                    width: `${(cardio.cardioSessions / (cardio.liftingSessions + cardio.cardioSessions)) * 100}%`,
                  }}
                />
              )}
            </div>
          </div>
        )}

        {!cardio || cardio.totalSessions === 0 ? (
          <div className="mt-4">
            <EmptyChartState message="No cardio sessions in this range yet. Log a run/cycle/row or connect Apple Watch Sync in Settings." />
          </div>
        ) : (
          <>
            <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
              <div className="rounded-lg border border-slate-200/80 bg-slate-50 p-3 dark:border-slate-800 dark:bg-[#0B0E14]">
                <div className="text-[10px] font-semibold tracking-wider text-slate-500 uppercase">
                  Cardio Sessions
                </div>
                <div className="mt-1 font-mono text-lg font-bold text-slate-900 dark:text-slate-100">
                  {cardio.totalSessions}
                </div>
              </div>
              <div className="rounded-lg border border-slate-200/80 bg-slate-50 p-3 dark:border-slate-800 dark:bg-[#0B0E14]">
                <div className="text-[10px] font-semibold tracking-wider text-slate-500 uppercase">
                  Cardio Time
                </div>
                <div className="mt-1 font-mono text-lg font-bold text-slate-900 dark:text-slate-100">
                  {formatDuration(cardio.totalDurationSeconds)}
                </div>
              </div>
              <div className="rounded-lg border border-slate-200/80 bg-slate-50 p-3 dark:border-slate-800 dark:bg-[#0B0E14]">
                <div className="text-[10px] font-semibold tracking-wider text-slate-500 uppercase">
                  Total Distance
                </div>
                <div className="mt-1 font-mono text-lg font-bold text-rose-500">
                  {cardio.totalDistanceMeters > 0
                    ? formatDistance(cardio.totalDistanceMeters, distanceUnit)
                    : "—"}
                </div>
              </div>
              <div className="rounded-lg border border-slate-200/80 bg-slate-50 p-3 dark:border-slate-800 dark:bg-[#0B0E14]">
                <div className="text-[10px] font-semibold tracking-wider text-slate-500 uppercase">
                  Avg Pace
                </div>
                <div className="mt-1 font-mono text-lg font-bold text-slate-900 dark:text-slate-100">
                  {avgPaceLabel}
                </div>
              </div>
            </div>

            <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-12">
              <div className="h-56 lg:col-span-7">
                {cardioWeeklyData.length === 0 ? (
                  <EmptyChartState message="Log cardio sessions to view weekly trends." />
                ) : (
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={cardioWeeklyData}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#1E293B" opacity={0.3} />
                      <XAxis dataKey="week" tick={{ fontSize: 11, fill: "#64748B" }} />
                      <YAxis tick={{ fontSize: 11, fill: "#64748B" }} width={44} />
                      <Tooltip
                        contentStyle={{
                          backgroundColor: "#0F172A",
                          borderColor: "#1E293B",
                          borderRadius: "0.5rem",
                          fontSize: "12px",
                        }}
                      />
                      <Bar
                        dataKey={cardioMetric}
                        name={
                          cardioMetric === "minutes"
                            ? "Duration (min)"
                            : `Distance (${distanceUnit})`
                        }
                        fill="#F43F5E"
                        radius={[4, 4, 0, 0]}
                      />
                    </BarChart>
                  </ResponsiveContainer>
                )}
              </div>

              <div className="space-y-2 lg:col-span-5">
                <div className="text-[11px] font-semibold tracking-wider text-slate-500 uppercase">
                  Recent Cardio Sessions
                </div>
                <div className="max-h-52 space-y-2 overflow-y-auto pr-1">
                  {cardio.recentSessions.map((s) => {
                    const paceStr =
                      s.distanceMeters >= 100 && s.durationSeconds > 0
                        ? (() => {
                            const secPerKm = s.durationSeconds / (s.distanceMeters / 1000);
                            const secPerU =
                              distanceUnit === "mi" ? secPerKm * 1.609344 : secPerKm;
                            return `${Math.floor(secPerU / 60)}:${String(Math.round(secPerU % 60)).padStart(2, "0")}/${distanceUnit}`;
                          })()
                        : null;
                    return (
                      <div
                        key={s.workoutId}
                        className="rounded-lg border border-slate-200/80 bg-slate-50 px-3 py-2 dark:border-slate-800 dark:bg-[#0B0E14]"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="truncate text-xs font-semibold text-slate-800 dark:text-slate-100">
                            {s.title}
                          </span>
                          <span className="shrink-0 text-[10px] text-slate-400">
                            {new Date(s.date).toLocaleDateString(undefined, {
                              month: "short",
                              day: "numeric",
                            })}
                          </span>
                        </div>
                        <div className="mt-1 flex flex-wrap items-center gap-2 font-mono text-[11px] text-slate-500 dark:text-slate-400">
                          <span>{formatDuration(s.durationSeconds)}</span>
                          {s.distanceMeters > 0 && (
                            <span className="text-rose-500">
                              {formatDistance(s.distanceMeters, distanceUnit)}
                            </span>
                          )}
                          {paceStr && <span>{paceStr}</span>}
                        </div>
                        {s.notes && (
                          <p className="mt-1 truncate text-[10px] text-slate-400">
                            {s.notes}
                          </p>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          </>
        )}
      </section>
      )}

      {activeTab === "muscles" && (
        <>
      {/* Muscle Distribution Heatmap + Breakdown */}
      <section className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800/80 dark:bg-[#131822]">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Muscle Group Volume (Fractional Effective Sets)
            </h2>
            <p className="text-xs text-slate-500">
              Primary muscles count as 1.0 set; secondary synergists count as{" "}
              {secondaryFactor} set (warm-ups excluded).
            </p>
          </div>
        </div>

        {splitBalance.total > 0 && (
          <div className="mt-4 rounded-xl border border-slate-200/80 bg-slate-50 p-3.5 dark:border-slate-800 dark:bg-[#0B0E14]">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="font-semibold text-slate-700 dark:text-slate-200">
                Training Split Balance
              </span>
              {splitBalance.pushPullRatio !== null && (
                <span className="text-[11px] text-slate-500">
                  Push : Pull Ratio ={" "}
                  <strong className="text-slate-900 dark:text-slate-100">
                    {splitBalance.pushPullRatio} : 1
                  </strong>
                </span>
              )}
            </div>
            <div className="mt-2 flex h-2.5 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
              {splitBalance.segments.map((seg) =>
                seg.sets > 0 ? (
                  <div
                    key={seg.key}
                    title={`${seg.label}: ${seg.sets} sets`}
                    className={seg.color}
                    style={{ width: `${(seg.sets / splitBalance.total) * 100}%` }}
                  />
                ) : null,
              )}
            </div>
            <div className="mt-2 flex flex-wrap gap-4 text-[11px] text-slate-500">
              {splitBalance.segments.map((seg) => (
                <span key={seg.key} className="inline-flex items-center gap-1.5">
                  <span className={`h-2 w-2 rounded-full ${seg.color}`} />
                  <span>{seg.label}:</span>
                  <strong className="text-slate-800 dark:text-slate-200">
                    {seg.sets}
                  </strong>
                  <span>
                    ({Math.round((seg.sets / splitBalance.total) * 100)}%)
                  </span>
                </span>
              ))}
            </div>
          </div>
        )}

        <div className="mt-5 grid grid-cols-1 gap-6 lg:grid-cols-12">
          <div className="lg:col-span-5">
            <MuscleHeatmapSvg muscles={muscles} />
          </div>

          <div className="space-y-2.5 lg:col-span-7">
            {activeMuscles.length === 0 ? (
              <EmptyChartState message="Log completed working sets to see muscle group distribution." />
            ) : (
              activeMuscles.slice(0, 12).map((m) => (
                <div key={m.muscleId} className="space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium text-slate-800 dark:text-slate-200">
                      {m.muscleName}
                    </span>
                    <span className="text-slate-500">
                      <strong className="text-slate-900 dark:text-slate-100">
                        {m.effectiveSets}
                      </strong>{" "}
                      sets · {formatVolume(m.totalVolumeKg, unit)}
                    </span>
                  </div>
                  <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                    <div
                      className="h-full rounded-full bg-blue-600 transition-all"
                      style={{ width: `${(m.effectiveSets / maxMuscleSets) * 100}%` }}
                    />
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      </section>

      {/* Weekly Sets-Per-Muscle Hypertrophy Targets */}
      <section className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800/80 dark:bg-[#131822]">
        {(() => {
          const bands = {
            maintenance: { label: "Maintenance (6–10)", min: 6, max: 10, scaleMax: 18 },
            hypertrophy: { label: "Hypertrophy (10–20)", min: 10, max: 20, scaleMax: 26 },
            high: { label: "High Volume (15–25)", min: 15, max: 25, scaleMax: 30 },
          };
          const band = bands[volumeZonePreset];
          const weeklyMuscles = (weeklyMuscleQuery.data ?? [])
            .filter((m) => m.region !== "cardio")
            .sort((a, b) => b.effectiveSets - a.effectiveSets);

          const optimalCount = weeklyMuscles.filter(
            (m) => m.effectiveSets >= band.min && m.effectiveSets <= band.max,
          ).length;
          const underCount = weeklyMuscles.filter(
            (m) => m.effectiveSets > 0 && m.effectiveSets < band.min,
          ).length;
          const overCount = weeklyMuscles.filter(
            (m) => m.effectiveSets > band.max,
          ).length;

          return (
            <>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-slate-100">
                    <Target className="h-4 w-4 text-emerald-500" />
                    Weekly Volume Targets (Last 7 Days)
                  </h2>
                  <p className="text-xs text-slate-500">
                    Compare weekly effective sets per muscle against hypertrophy target bands.
                  </p>
                </div>

                <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5 text-[11px] dark:border-slate-800 dark:bg-[#0B0E14]">
                  {(
                    [
                      ["maintenance", "6–10"],
                      ["hypertrophy", "10–20"],
                      ["high", "15–25"],
                    ] as const
                  ).map(([key, shortLabel]) => (
                    <button
                      key={key}
                      type="button"
                      onClick={() => setVolumeZonePreset(key)}
                      className={`rounded-md px-2.5 py-1 font-semibold transition ${
                        volumeZonePreset === key
                          ? "bg-emerald-600 text-white"
                          : "text-slate-500 hover:text-slate-900 dark:hover:text-slate-200"
                      }`}
                    >
                      {shortLabel} sets/wk
                    </button>
                  ))}
                </div>
              </div>

              <div className="mt-3 flex flex-wrap items-center gap-3 text-[11px] text-slate-500">
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2 w-2 rounded-full bg-emerald-500" />
                  Optimal ({band.min}–{band.max}):{" "}
                  <strong className="text-slate-800 dark:text-slate-200">
                    {optimalCount}
                  </strong>
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2 w-2 rounded-full bg-amber-500" />
                  Below target:{" "}
                  <strong className="text-slate-800 dark:text-slate-200">
                    {underCount}
                  </strong>
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2 w-2 rounded-full bg-rose-500" />
                  High volume (&gt;{band.max}):{" "}
                  <strong className="text-slate-800 dark:text-slate-200">
                    {overCount}
                  </strong>
                </span>
              </div>

              {weeklyMuscles.every((m) => m.effectiveSets === 0) ? (
                <div className="mt-4">
                  <EmptyChartState message="Log workouts this week to track your weekly sets against hypertrophy target zones." />
                </div>
              ) : (
                <div className="mt-4 grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
                  {weeklyMuscles.map((m) => {
                    const sets = m.effectiveSets;
                    const zone =
                      sets === 0
                        ? "untrained"
                        : sets < band.min
                          ? "low"
                          : sets <= band.max
                            ? "optimal"
                            : "high";
                    const fillPct = Math.min(100, (sets / band.scaleMax) * 100);
                    const minLeftPct = (band.min / band.scaleMax) * 100;
                    const bandWidthPct =
                      ((band.max - band.min) / band.scaleMax) * 100;

                    const barCls =
                      zone === "optimal"
                        ? "bg-emerald-500"
                        : zone === "high"
                          ? "bg-rose-500"
                          : zone === "low"
                            ? "bg-amber-500"
                            : "bg-slate-400";
                    const tagCls =
                      zone === "optimal"
                        ? "bg-emerald-500/15 text-emerald-500"
                        : zone === "high"
                          ? "bg-rose-500/15 text-rose-500"
                          : zone === "low"
                            ? "bg-amber-500/15 text-amber-500"
                            : "bg-slate-200/70 text-slate-500 dark:bg-slate-800";
                    const tagText =
                      zone === "optimal"
                        ? "Optimal"
                        : zone === "high"
                          ? "High"
                          : zone === "low"
                            ? `${Math.max(0.5, Math.round((band.min - sets) * 10) / 10)} to go`
                            : "0 sets";

                    return (
                      <div
                        key={`wk-target-${m.muscleId}`}
                        className="rounded-lg border border-slate-200/80 bg-slate-50 p-3 dark:border-slate-800 dark:bg-[#0B0E14]"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="truncate text-xs font-semibold text-slate-800 dark:text-slate-100">
                            {m.muscleName}
                          </span>
                          <div className="flex items-center gap-1.5">
                            <span className="font-mono text-xs font-bold text-slate-900 dark:text-slate-100">
                              {sets}
                            </span>
                            <span
                              className={`rounded-full px-1.5 py-0.5 text-[10px] font-semibold ${tagCls}`}
                            >
                              {tagText}
                            </span>
                          </div>
                        </div>

                        <div className="relative mt-2 h-2 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
                          {/* Shaded optimal zone band */}
                          <div
                            title={`Optimal band: ${band.min}–${band.max} sets/week`}
                            className="absolute inset-y-0 border-x border-emerald-500/50 bg-emerald-500/15"
                            style={{
                              left: `${minLeftPct}%`,
                              width: `${bandWidthPct}%`,
                            }}
                          />
                          <div
                            className={`relative h-full rounded-full ${barCls}`}
                            style={{ width: `${fillPct}%` }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </>
          );
        })()}
      </section>
        </>
      )}

      {/* Strength Standards & Lift Symmetry */}
      {activeTab === "overview" && strengthQuery.data && (
        <section className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800/80 dark:bg-[#131822]">
          {(() => {
            const st = strengthQuery.data;
            const tierBadgeCls = (tier: string) => {
              switch (tier) {
                case "elite":
                  return "bg-violet-500/15 text-violet-400";
                case "advanced":
                  return "bg-blue-500/15 text-blue-500";
                case "intermediate":
                  return "bg-emerald-500/15 text-emerald-500";
                case "novice":
                  return "bg-amber-500/15 text-amber-500";
                default:
                  return "bg-slate-200/70 text-slate-500 dark:bg-slate-800";
              }
            };
            const barCls = (tier: string) => {
              switch (tier) {
                case "elite":
                  return "bg-violet-500";
                case "advanced":
                  return "bg-blue-500";
                case "intermediate":
                  return "bg-emerald-500";
                case "novice":
                  return "bg-amber-500";
                default:
                  return "bg-slate-400";
              }
            };
            return (
              <>
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h2 className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-slate-100">
                      <Award className="h-4 w-4 text-violet-500" />
                      Strength Standards &amp; Lift Symmetry
                    </h2>
                    <p className="text-xs text-slate-500">
                      Bodyweight-relative strength tiers across your core compound lifts.
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    {st.bodyweightKg ? (
                      <span className="rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 font-mono text-[11px] font-medium text-slate-600 dark:border-slate-800 dark:bg-[#0B0E14] dark:text-slate-300">
                        BW: {formatWeight(st.bodyweightKg, unit)}
                      </span>
                    ) : (
                      <span className="rounded-full border border-amber-500/30 bg-amber-500/10 px-2.5 py-1 text-[11px] font-medium text-amber-500">
                        Log Body Weight in Body tab to unlock BW tiers
                      </span>
                    )}
                    {st.overallScore > 0 && (
                      <span
                        className={`rounded-full px-2.5 py-1 text-[11px] font-bold capitalize ${tierBadgeCls(st.overallTier)}`}
                      >
                        Score {st.overallScore}/100 · {st.overallTier}
                      </span>
                    )}
                  </div>
                </div>

                <div className="mt-4 grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
                  {st.lifts.map((lift) => (
                    <div
                      key={lift.exerciseId}
                      className="rounded-lg border border-slate-200/80 bg-slate-50 p-3 dark:border-slate-800 dark:bg-[#0B0E14]"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="truncate text-xs font-semibold text-slate-800 dark:text-slate-100">
                          {lift.exerciseName}
                        </span>
                        <span
                          className={`rounded-full px-2 py-0.5 text-[10px] font-semibold capitalize ${tierBadgeCls(lift.tier)}`}
                        >
                          {lift.tier}
                        </span>
                      </div>
                      <div className="mt-1.5 flex items-baseline justify-between font-mono text-xs">
                        <span className="font-bold text-slate-900 dark:text-slate-100">
                          {lift.bestE1rmKg != null
                            ? `${formatWeight(lift.bestE1rmKg, unit)} e1RM`
                            : "Not logged yet"}
                        </span>
                        {lift.bwRatio != null && (
                          <span className="text-[11px] text-slate-500">
                            {lift.bwRatio}× BW
                          </span>
                        )}
                      </div>
                      <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
                        <div
                          className={`h-full rounded-full ${barCls(lift.tier)}`}
                          style={{ width: `${lift.tierProgressPct}%` }}
                        />
                      </div>
                      <div className="mt-1 text-[10px] text-slate-500">
                        {lift.nextTier && lift.nextTierKg != null
                          ? `Next (${lift.nextTier}): ${formatWeight(lift.nextTierKg, unit)}`
                          : lift.tier === "elite"
                            ? "Elite tier achieved!"
                            : "Log this lift + body weight to rank"}
                      </div>
                    </div>
                  ))}
                </div>

                {st.ratios.length > 0 && (
                  <div className="mt-4 rounded-xl border border-slate-200/80 bg-slate-50 p-3.5 dark:border-slate-800 dark:bg-[#0B0E14]">
                    <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                      Compound Symmetry Ratios
                    </div>
                    <div className="mt-2.5 grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4">
                      {st.ratios.map((r) => (
                        <div
                          key={r.label}
                          className="flex items-center justify-between rounded-lg border border-slate-200/70 bg-white px-3 py-2 text-xs dark:border-slate-800 dark:bg-[#131822]"
                        >
                          <div>
                            <div className="font-semibold text-slate-800 dark:text-slate-100">
                              {r.label}
                            </div>
                            <div className="text-[10px] text-slate-400">
                              Ideal {Math.round(r.idealMin * 100)}–
                              {Math.round(r.idealMax * 100)}%
                            </div>
                          </div>
                          <div className="text-right">
                            <div className="font-mono font-bold text-slate-900 dark:text-slate-100">
                              {Math.round(r.actualRatio * 100)}%
                            </div>
                            <span
                              className={`text-[10px] font-semibold capitalize ${
                                r.status === "balanced"
                                  ? "text-emerald-500"
                                  : "text-amber-500"
                              }`}
                            >
                              {r.status}
                            </span>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </>
            );
          })()}
        </section>
      )}

      {/* Exercise Progression Deep-Dive */}
      {activeTab === "progress" && (
      <section className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800/80 dark:bg-[#131822]">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <TrendingUp className="h-4 w-4 text-blue-500" />
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Exercise Progression
            </h2>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={exerciseSearch}
                onChange={(e) => setExerciseSearch(e.target.value)}
                placeholder="Filter exercises..."
                className="w-40 rounded-lg border border-slate-200 bg-slate-50 py-1.5 pl-8 pr-2 text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-[#0B0E14] dark:text-slate-100"
              />
            </div>

            <select
              value={selectedExerciseId}
              onChange={(e) => setSelectedExerciseId(e.target.value)}
              className="max-w-64 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-900 dark:border-slate-700 dark:bg-[#0B0E14] dark:text-slate-100"
            >
              {filteredLoggedExercises.length > 0 && (
                <optgroup label="Logged Exercises">
                  {filteredLoggedExercises.map((ex) => (
                    <option key={ex.exerciseId} value={ex.exerciseId}>
                      {ex.exerciseName} ({ex.sessionCount})
                    </option>
                  ))}
                </optgroup>
              )}
              {filteredOtherExercises.length > 0 && (
                <optgroup label="Other Catalog Exercises">
                  {filteredOtherExercises.map((ex) => (
                    <option key={ex.id} value={ex.id}>
                      {ex.name}
                    </option>
                  ))}
                </optgroup>
              )}
            </select>

            <select
              value={metric}
              onChange={(e) => setMetric(e.target.value as ProgressMetric)}
              className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-slate-900 dark:border-slate-700 dark:bg-[#0B0E14] dark:text-slate-100"
            >
              {selectedExType === "duration" ? (
                <>
                  <option value="bestDurationSeconds">Best Set Duration (s)</option>
                  <option value="totalDurationSeconds">Total Session Duration (s)</option>
                </>
              ) : selectedExType === "distance_duration" ? (
                <>
                  <option value="totalDistanceMeters">Total Distance ({distanceUnit})</option>
                  <option value="totalDurationSeconds">Total Duration (s)</option>
                  <option value="bestDurationSeconds">Best Set Duration (s)</option>
                </>
              ) : (
                <>
                  <option value="bestE1rmKg">Estimated 1RM ({unit})</option>
                  <option value="maxWeightKg">Max Weight ({unit})</option>
                  <option value="sessionVolumeKg">Session Volume ({unit})</option>
                  <option value="bestSetVolumeKg">Best Set Volume ({unit})</option>
                  <option value="totalReps">Total Session Reps</option>
                </>
              )}
            </select>
          </div>
        </div>

        {progressQuery.data && progressQuery.data.totalSessions > 0 && (
          <div className="mt-3 flex flex-wrap gap-4 text-xs text-slate-500">
            {selectedExType === "duration" ? (
              <span>
                Best Hold / Duration:{" "}
                <strong className="text-slate-900 dark:text-slate-100">
                  {formatDuration(progressQuery.data.allTimeBestDurationSeconds)}
                </strong>
              </span>
            ) : selectedExType === "distance_duration" ? (
              <>
                <span>
                  Best Session Distance:{" "}
                  <strong className="text-slate-900 dark:text-slate-100">
                    {formatDistance(
                      progressQuery.data.allTimeBestDistanceMeters,
                      distanceUnit,
                    )}
                  </strong>
                </span>
                <span>
                  Longest Set:{" "}
                  <strong className="text-slate-900 dark:text-slate-100">
                    {formatDuration(progressQuery.data.allTimeBestDurationSeconds)}
                  </strong>
                </span>
              </>
            ) : (
              <>
                <span>
                  All-time Best e1RM:{" "}
                  <strong className="text-slate-900 dark:text-slate-100">
                    {formatWeight(progressQuery.data.allTimeBestE1rmKg, unit)}
                  </strong>
                </span>
                {progressQuery.data.latestBodyweightKg &&
                  progressQuery.data.latestBodyweightKg > 0 &&
                  progressQuery.data.allTimeBestE1rmKg > 0 && (
                    <span>
                      Relative Strength:{" "}
                      <strong className="text-emerald-500">
                        {(
                          progressQuery.data.allTimeBestE1rmKg /
                          progressQuery.data.latestBodyweightKg
                        ).toFixed(2)}
                        × BW
                      </strong>
                    </span>
                  )}
                <span>
                  Max Weight:{" "}
                  <strong className="text-slate-900 dark:text-slate-100">
                    {formatWeight(progressQuery.data.allTimeMaxWeightKg, unit)}
                  </strong>
                </span>
              </>
            )}
            <span>Sessions Logged: {progressQuery.data.totalSessions}</span>
          </div>
        )}

        {exerciseChartData.length >= 2 && (() => {
          const first = exerciseChartData[0].value;
          const latest = exerciseChartData[exerciseChartData.length - 1].value;
          const peak = Math.max(...exerciseChartData.map((d) => d.value));
          const delta = Math.round((latest - first) * 10) / 10;
          const pct = first > 0 ? Math.round(((latest - first) / first) * 1000) / 10 : null;
          const unitSuffix =
            metric === "totalReps"
              ? " reps"
              : metric === "bestDurationSeconds" || metric === "totalDurationSeconds"
                ? "s"
                : metric === "totalDistanceMeters"
                  ? ` ${distanceUnit}`
                  : ` ${unit}`;
          return (
            <div className="mt-3 grid grid-cols-3 gap-2">
              <div className="rounded-lg bg-slate-50 px-3 py-2 dark:bg-[#0B0E14]">
                <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                  Range Peak
                </div>
                <div className="mt-0.5 font-mono text-xs font-bold text-slate-900 dark:text-slate-100">
                  {peak}
                  {unitSuffix}
                </div>
              </div>
              <div className="rounded-lg bg-slate-50 px-3 py-2 dark:bg-[#0B0E14]">
                <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                  Latest
                </div>
                <div className="mt-0.5 font-mono text-xs font-bold text-blue-600 dark:text-blue-400">
                  {latest}
                  {unitSuffix}
                </div>
              </div>
              <div className="rounded-lg bg-slate-50 px-3 py-2 dark:bg-[#0B0E14]">
                <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                  Gain vs. First
                </div>
                <div
                  className={`mt-0.5 font-mono text-xs font-bold ${
                    delta > 0
                      ? "text-emerald-500"
                      : delta < 0
                        ? "text-rose-500"
                        : "text-slate-500"
                  }`}
                >
                  {delta > 0 ? "+" : ""}
                  {delta}
                  {unitSuffix}
                  {pct !== null && (
                    <span className="ml-1 text-[10px] opacity-80">
                      ({pct > 0 ? "+" : ""}
                      {pct}%)
                    </span>
                  )}
                </div>
              </div>
            </div>
          );
        })()}

        <div className="mt-4 h-60">
          {exerciseChartData.length === 0 ? (
            <EmptyChartState message="No completed sessions for this exercise in the selected timeframe." />
          ) : (
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={exerciseChartData}>
                <defs>
                  <linearGradient id="e1rmGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#2563EB" stopOpacity={0.35} />
                    <stop offset="95%" stopColor="#2563EB" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="#1E293B" vertical={false} />
                <XAxis dataKey="date" stroke="#64748B" fontSize={11} />
                <YAxis stroke="#64748B" fontSize={11} />
                <Tooltip
                  contentStyle={{
                    backgroundColor: "#0F172A",
                    borderColor: "#1E293B",
                    borderRadius: "0.5rem",
                    fontSize: "12px",
                  }}
                />
                <Area
                  type="monotone"
                  dataKey="value"
                  name={metricUnitLabel}
                  stroke="#3B82F6"
                  strokeWidth={2}
                  fill="url(#e1rmGrad)"
                />
              </AreaChart>
            </ResponsiveContainer>
          )}
        </div>

        {selectedExType !== "duration" &&
          selectedExType !== "distance_duration" &&
          selectedExType !== "bodyweight_reps" &&
          (progressQuery.data?.allTimeBestE1rmKg ?? 0) > 0 && (
            <div className="mt-4 rounded-xl border border-slate-200/80 bg-slate-50 p-3.5 dark:border-slate-800 dark:bg-[#0B0E14]">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                Estimated Rep-Max &amp; %1RM Working Weights
              </div>
              <div className="mt-2.5 grid grid-cols-3 gap-2 sm:grid-cols-6">
                {buildRepMaxTable(progressQuery.data!.allTimeBestE1rmKg).repMaxes.map((rm) => (
                  <div
                    key={rm.reps}
                    className="rounded-lg border border-slate-200/70 bg-white px-2.5 py-2 text-center dark:border-slate-800 dark:bg-[#131822]"
                  >
                    <div className="text-[10px] font-semibold text-slate-500">
                      {rm.reps}RM · {rm.pct}%
                    </div>
                    <div className="mt-0.5 font-mono text-xs font-bold text-slate-900 dark:text-slate-100">
                      {formatWeight(rm.weightKg, unit)}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
      </section>
      )}

      {/* Performance by Readiness Tag */}
      {activeTab === "cardio" && (() => {
        const tagMap = settings?.workoutTags ?? {};
        const items = taggedWorkoutsQuery.data?.items ?? [];
        const rows = READINESS_TAGS.map((tag) => {
          const matching = items.filter((w) => (tagMap[w.id] ?? []).includes(tag.id));
          if (matching.length === 0) return null;
          const avgVol =
            matching.reduce((sum, w) => sum + w.totalVolumeKg, 0) / matching.length;
          const avgDur =
            matching.reduce((sum, w) => sum + w.durationSeconds, 0) / matching.length;
          const prSessions = matching.filter((w) => w.prCount > 0).length;
          const prRate = Math.round((prSessions / matching.length) * 100);
          return { tag, count: matching.length, avgVol, avgDur, prRate };
        }).filter((r): r is NonNullable<typeof r> => r !== null);

        if (rows.length === 0) return null;
        return (
          <section className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800/80 dark:bg-[#131822]">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Performance by Readiness Tag
            </h2>
            <p className="text-xs text-slate-500">
              See how sleep, energy, stress, and deload tags correlate with your session volume and PR rate.
            </p>
            <div className="mt-4 grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
              {rows.map(({ tag, count, avgVol, avgDur, prRate }) => (
                <div
                  key={tag.id}
                  className="rounded-lg border border-slate-200/80 bg-slate-50 p-3 dark:border-slate-800 dark:bg-[#0B0E14]"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-semibold ${tagChipClasses(tag.tone, true)}`}
                    >
                      {tag.emoji} {tag.label}
                    </span>
                    <span className="text-[11px] text-slate-500">
                      {count} session{count === 1 ? "" : "s"}
                    </span>
                  </div>
                  <div className="mt-2.5 grid grid-cols-3 gap-2 font-mono text-xs">
                    <div>
                      <div className="text-[10px] text-slate-400">Avg Vol</div>
                      <div className="font-bold text-slate-900 dark:text-slate-100">
                        {formatVolume(avgVol, unit)}
                      </div>
                    </div>
                    <div>
                      <div className="text-[10px] text-slate-400">Avg Time</div>
                      <div className="font-bold text-slate-900 dark:text-slate-100">
                        {formatDuration(Math.round(avgDur))}
                      </div>
                    </div>
                    <div>
                      <div className="text-[10px] text-slate-400">PR Rate</div>
                      <div className="font-bold text-amber-500">{prRate}%</div>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </section>
        );
      })()}

      {/* Personal Records Ledger */}
      {activeTab === "prs" && (() => {
        const allPrs = prQuery.data ?? [];
        const normalizedPrSearch = prSearch.trim().toLowerCase();
        const filteredPrs = allPrs.filter((pr) => {
          if (prTypeFilter !== "all" && pr.recordType !== prTypeFilter) return false;
          if (
            normalizedPrSearch &&
            !pr.exerciseName.toLowerCase().includes(normalizedPrSearch)
          ) {
            return false;
          }
          return true;
        });

        const recordTypes = Array.from(new Set(allPrs.map((p) => p.recordType))).sort();

        const handleExportPrCsv = async () => {
          const header = ["Exercise", "Record Type", `Value (${unit}/reps)`, "Previous", "Achieved Date"];
          const rows = filteredPrs.map((pr) => [
            pr.exerciseName,
            pr.recordType.replace(/_/g, " "),
            pr.recordType === "max_reps"
              ? `${pr.value} reps`
              : formatWeight(pr.value, unit),
            pr.previousValue !== null
              ? pr.recordType === "max_reps"
                ? `${pr.previousValue} reps`
                : formatWeight(pr.previousValue, unit)
              : "",
            pr.achievedAt.slice(0, 10),
          ]);
          const csv = buildCsv(header, rows);
          await downloadOrShareTextFile(
            csv,
            `ironlog-personal-records-${new Date().toISOString().slice(0, 10)}.csv`,
            "text/csv",
          );
          toast.success(`Exported ${filteredPrs.length} personal records to CSV`);
        };

        return (
          <section className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800/80 dark:bg-[#131822]">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <Trophy className="h-4 w-4 text-amber-500" />
                <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Personal Records Ledger
                </h2>
                <span className="rounded-full bg-amber-500/15 px-2 py-0.5 text-[11px] font-semibold text-amber-500">
                  {filteredPrs.length}
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-2.5">
                <label className="flex items-center gap-2 text-xs text-slate-500">
                  <input
                    type="checkbox"
                    checked={prCurrentOnly}
                    onChange={(e) => setPrCurrentOnly(e.target.checked)}
                    className="rounded border-slate-300"
                  />
                  Current records only
                </label>
                {filteredPrs.length > 0 && (
                  <button
                    type="button"
                    onClick={() => void handleExportPrCsv()}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-600 transition hover:border-blue-500/50 hover:text-blue-500 dark:border-slate-700 dark:text-slate-300"
                  >
                    <Download className="h-3.5 w-3.5" />
                    Export CSV
                  </button>
                )}
              </div>
            </div>

            {allPrs.length > 0 && (
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <div className="relative flex-1 min-w-[180px]">
                  <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                  <input
                    type="text"
                    value={prSearch}
                    onChange={(e) => setPrSearch(e.target.value)}
                    placeholder="Filter PRs by exercise..."
                    className="w-full rounded-lg border border-slate-200 bg-slate-50 py-1.5 pl-8 pr-3 text-xs text-slate-900 focus:border-blue-500 focus:outline-none dark:border-slate-800 dark:bg-[#0B0E14] dark:text-slate-100"
                  />
                </div>
                <select
                  value={prTypeFilter}
                  onChange={(e) => setPrTypeFilter(e.target.value)}
                  className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs capitalize text-slate-900 focus:border-blue-500 focus:outline-none dark:border-slate-800 dark:bg-[#0B0E14] dark:text-slate-100"
                >
                  <option value="all">All Record Types</option>
                  {recordTypes.map((rt) => (
                    <option key={rt} value={rt}>
                      {rt.replace(/_/g, " ")}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {filteredPrs.length === 0 ? (
              <p className="mt-4 text-center text-xs text-slate-500">
                {allPrs.length === 0
                  ? "Complete workouts to start building your Personal Records ledger."
                  : "No personal records match your current filter."}
              </p>
            ) : (
              <div className="mt-4 overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-200 text-[11px] uppercase text-slate-500 dark:border-slate-800">
                    <tr>
                      <th className="py-2 pr-3">Exercise</th>
                      <th className="py-2 pr-3">Record</th>
                      <th className="py-2 pr-3">Value</th>
                      <th className="py-2 pr-3">Previous</th>
                      <th className="py-2">Date</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
                    {filteredPrs.map((pr) => (
                      <tr key={pr.id}>
                        <td className="py-2.5 pr-3 font-medium text-slate-900 dark:text-slate-100">
                          {pr.exerciseName}
                        </td>
                        <td className="py-2.5 pr-3 capitalize text-slate-500">
                          {pr.recordType.replace(/_/g, " ")}
                        </td>
                        <td className="py-2.5 pr-3 font-semibold text-amber-500">
                          {pr.recordType === "max_reps"
                            ? `${pr.value} reps`
                            : formatWeight(pr.value, unit)}
                        </td>
                        <td className="py-2.5 pr-3 text-slate-400">
                          {pr.previousValue !== null
                            ? pr.recordType === "max_reps"
                              ? `${pr.previousValue} reps`
                              : formatWeight(pr.previousValue, unit)
                            : "—"}
                        </td>
                        <td className="py-2.5 text-slate-500">
                          {new Date(pr.achievedAt).toLocaleDateString()}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        );
      })()}
    </div>
  );
}

function KpiCard({
  label,
  value,
  accent,
}: {
  label: string;
  value: string;
  accent?: boolean;
}) {
  return (
    <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800/80 dark:bg-[#131822]">
      <div className="text-[11px] font-medium uppercase tracking-wider text-slate-500">
        {label}
      </div>
      <div
        className={`mt-1 text-xl font-bold ${
          accent ? "text-amber-500" : "text-slate-900 dark:text-slate-100"
        }`}
      >
        {value}
      </div>
    </div>
  );
}

function PeriodDeltaTile({
  label,
  value,
  current,
  previous,
}: {
  label: string;
  value: string;
  current: number;
  previous: number;
}) {
  let deltaLabel = "—";
  let deltaCls = "text-slate-400";
  if (previous > 0) {
    const pct = Math.round(((current - previous) / previous) * 100);
    if (pct > 0) {
      deltaLabel = `+${pct}%`;
      deltaCls = "text-emerald-500";
    } else if (pct < 0) {
      deltaLabel = `${pct}%`;
      deltaCls = "text-rose-500";
    } else {
      deltaLabel = "0%";
      deltaCls = "text-slate-400";
    }
  } else if (current > 0) {
    deltaLabel = "New";
    deltaCls = "text-emerald-500";
  }

  return (
    <div className="rounded-xl border border-slate-200/80 bg-slate-50 p-3 dark:border-slate-800 dark:bg-[#0B0E14]">
      <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
        {label}
      </div>
      <div className="mt-1 font-mono text-base font-bold text-slate-900 dark:text-slate-100">
        {value}
      </div>
      <div className={`mt-1 text-[10px] font-semibold ${deltaCls}`}>{deltaLabel}</div>
    </div>
  );
}

function EmptyChartState({ message }: { message: string }) {
  return (
    <div className="flex h-full min-h-40 items-center justify-center rounded-lg border border-dashed border-slate-200 text-xs text-slate-500 dark:border-slate-800">
      {message}
    </div>
  );
}
