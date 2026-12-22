import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowDown,
  ArrowLeftRight,
  ArrowUp,
  BookmarkPlus,
  Calculator,
  CalendarDays,
  Check,
  ChevronDown,
  ChevronUp,
  Clock,
  Copy,
  CopyCheck,
  Flame,
  GripVertical,
  History,
  Info,
  Link2,
  List,
  Pause,
  Pin,
  Play,
  Plus,
  RotateCcw,
  Search,
  Share2,
  Sparkles,
  Square,
  StickyNote,
  Timer,
  Trash2,
  Trophy,
  X,
} from "lucide-react";
import {
  Exercise,
  ExerciseType,
  GhostSet,
  ipc,
  OverloadRecommendation,
  SetType,
  WorkoutDetail,
  WorkoutFinishSummary,
  WorkoutSet,
} from "../../lib/ipc";
import {
  displayDistanceNumber,
  displayWeightNumber,
  extractErrorMessage,
  formatDistance,
  formatDuration,
  formatDurationInput,
  formatTonnageComparison,
  formatVolume,
  formatWeight,
  generateWarmupRamp,
  kgToLb,
  lbToKg,
  parseDistanceToMeters,
  parseDurationInput,
  parseWeightToKg,
} from "../../lib/units";
import { useSettingsStore } from "../../stores/useSettingsStore";
import { useSyncStore } from "../../stores/useSyncStore";
import { useTimerStore } from "../../stores/useTimerStore";
import { toast } from "../../stores/useToastStore";
import { ExercisePickerModal } from "../../components/ui/ExercisePickerModal";
import { ConfirmDialog } from "../../components/ui/ConfirmDialog";
import { WorkoutHistoryModal } from "../../components/ui/WorkoutHistoryModal";
import {
  ExerciseFormModal,
  ExerciseFormTarget,
  ExerciseThumb,
} from "../../components/ui/ExerciseFormModal";
import { PlateCalcModal } from "../../components/ui/PlateCalcModal";
import { shareOrDownloadWorkoutCard } from "../../lib/workoutShareCard";
import { buildWorkoutTextSummary } from "../../lib/workoutSummary";
import { loadSampleDemoData } from "../../lib/loadDemoData";
import {
  READINESS_TAG_MAP,
  READINESS_TAGS,
  tagChipClasses,
} from "../../lib/readinessTags";
import {
  ExerciseHistoryModal,
  ExerciseHistoryTarget,
} from "../../components/ui/ExerciseHistoryModal";
import { WorkoutCalendar } from "./WorkoutCalendar";

const SET_TYPE_CYCLE: SetType[] = ["normal", "warmup", "dropset", "failure"];

const SET_TYPE_BADGE: Record<SetType, { label: string; cls: string }> = {
  normal: { label: "", cls: "text-slate-500 dark:text-slate-400" },
  warmup: { label: "W", cls: "bg-amber-500/15 text-amber-500" },
  dropset: { label: "D", cls: "bg-violet-500/15 text-violet-400" },
  failure: { label: "F", cls: "bg-rose-500/15 text-rose-400" },
};

const RPE_CHOICES: { value: number; rir: string }[] = [
  { value: 6, rir: "4+ left" },
  { value: 6.5, rir: "3–4 left" },
  { value: 7, rir: "3 left" },
  { value: 7.5, rir: "2–3 left" },
  { value: 8, rir: "2 left" },
  { value: 8.5, rir: "1–2 left" },
  { value: 9, rir: "1 left" },
  { value: 9.5, rir: "0–1 left" },
  { value: 10, rir: "Max" },
];

const SUPERSET_PALETTE = [
  {
    rail: "border-l-4 border-l-violet-500 dark:border-l-violet-500",
    badge: "bg-violet-500/15 text-violet-400",
  },
  {
    rail: "border-l-4 border-l-cyan-500 dark:border-l-cyan-500",
    badge: "bg-cyan-500/15 text-cyan-400",
  },
  {
    rail: "border-l-4 border-l-amber-500 dark:border-l-amber-500",
    badge: "bg-amber-500/15 text-amber-500",
  },
  {
    rail: "border-l-4 border-l-emerald-500 dark:border-l-emerald-500",
    badge: "bg-emerald-500/15 text-emerald-500",
  },
  {
    rail: "border-l-4 border-l-rose-500 dark:border-l-rose-500",
    badge: "bg-rose-500/15 text-rose-400",
  },
];

export function LoggerView() {
  const queryClient = useQueryClient();
  const settings = useSettingsStore((s) => s.settings);
  const saveSettings = useSettingsStore((s) => s.save);
  const hydrateSettings = useSettingsStore((s) => s.hydrate);
  const stopTimer = useTimerStore((s) => s.stop);
  const unit = settings?.units.weight ?? "kg";
  const distanceUnit = settings?.units.distance ?? "km";
  const showRpe = settings?.logger.showRpeColumn ?? true;

  const timer = useTimerStore();
  const [showPicker, setShowPicker] = useState(false);
  const [swappingExerciseId, setSwappingExerciseId] = useState<string | null>(null);
  const [plateCalcWeight, setPlateCalcWeight] = useState<number | undefined>(undefined);
  const [showPlateCalc, setShowPlateCalc] = useState(false);
  const [warmupTarget, setWarmupTarget] = useState<{
    workoutExerciseId: string;
    exerciseName: string;
    unit: "kg" | "lb";
    isBarbell: boolean;
    initialWorkingWeight: number;
  } | null>(null);
  const [openNotesIds, setOpenNotesIds] = useState<Record<string, boolean>>({});
  const [openPinnedIds, setOpenPinnedIds] = useState<Record<string, boolean>>({});
  const [collapsedExerciseIds, setCollapsedExerciseIds] = useState<Record<string, boolean>>(
    {},
  );
  const [draggingExId, setDraggingExId] = useState<string | null>(null);
  const [dragOverExId, setDragOverExId] = useState<string | null>(null);
  const [dismissedOverloadIds, setDismissedOverloadIds] = useState<Record<string, boolean>>(
    {},
  );
  const [appliedOverloadId, setAppliedOverloadId] = useState<string | null>(null);
  const [showFinishModal, setShowFinishModal] = useState(false);
  const [showDiscardConfirm, setShowDiscardConfirm] = useState(false);
  const [deletingHistoryWorkout, setDeletingHistoryWorkout] = useState<{
    id: string;
    title: string;
  } | null>(null);
  const [inspectingWorkoutId, setInspectingWorkoutId] = useState<string | null>(null);
  const [historySearch, setHistorySearch] = useState("");
  const [historyPrsOnly, setHistoryPrsOnly] = useState(false);
  const [historyTagFilter, setHistoryTagFilter] = useState<string>("");
  const [historyLimit, setHistoryLimit] = useState(20);
  const [historyViewMode, setHistoryViewMode] = useState<"list" | "calendar">("list");
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [formPreview, setFormPreview] = useState<ExerciseFormTarget | null>(null);
  const [historyTarget, setHistoryTarget] = useState<ExerciseHistoryTarget | null>(null);
  const [finishSummary, setFinishSummary] = useState<WorkoutFinishSummary | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());

  const activeQuery = useQuery({
    queryKey: ["activeWorkout"],
    queryFn: ipc.getActiveWorkout,
  });

  const historyQuery = useQuery({
    queryKey: ["workoutHistory", historySearch, historyPrsOnly, historyLimit],
    queryFn: () =>
      ipc.listWorkouts({
        query: historySearch || undefined,
        prsOnly: historyPrsOnly,
        limit: historyLimit,
        offset: 0,
      }),
  });

  const routinesQuery = useQuery({
    queryKey: ["routines"],
    queryFn: ipc.listRoutineTree,
  });

  const recoveryQuery = useQuery({
    queryKey: ["analyticsRecovery"],
    queryFn: ipc.getMuscleRecovery,
    enabled: !activeQuery.data,
  });

  const fatigueQuery = useQuery({
    queryKey: ["analyticsFatigue"],
    queryFn: ipc.getFatigueCheck,
    enabled: !activeQuery.data,
  });

  const profileStatsQuery = useQuery({
    queryKey: ["profileStats"],
    queryFn: ipc.getProfileStats,
    enabled: !activeQuery.data,
  });

  const profilesQuery = useQuery({
    queryKey: ["profiles"],
    queryFn: ipc.listProfiles,
    enabled: !activeQuery.data,
  });

  const streakOverviewQuery = useQuery({
    queryKey: ["analyticsOverview", 90],
    queryFn: () => ipc.getAnalyticsOverview(90),
    enabled: !activeQuery.data,
  });

  const activeExerciseKey = (activeQuery.data?.exercises ?? [])
    .map((e) => e.exerciseId)
    .join(",");
  const overloadQuery = useQuery({
    queryKey: ["workoutOverload", activeQuery.data?.id ?? "", activeExerciseKey],
    queryFn: () => ipc.getWorkoutOverloadAdvice(activeQuery.data!.id),
    enabled: Boolean(activeQuery.data?.id),
  });

  const overloadByExercise = useMemo(() => {
    const map = new Map<string, OverloadRecommendation>();
    for (const rec of overloadQuery.data ?? []) {
      map.set(rec.exerciseId, rec);
    }
    return map;
  }, [overloadQuery.data]);

  useEffect(() => {
    if (!activeQuery.data) return;
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [activeQuery.data]);

  const invalidateAll = () => {
    queryClient.invalidateQueries({ queryKey: ["activeWorkout"] });
    queryClient.invalidateQueries({ queryKey: ["workoutHistory"] });
    queryClient.invalidateQueries({ queryKey: ["routines"] });
    queryClient.invalidateQueries({ queryKey: ["analyticsRecovery"] });
    queryClient.invalidateQueries({ queryKey: ["bootstrap"] });
  };

  const startMut = useMutation({
    mutationFn: (arg?: string | { routineId?: string; deload?: boolean }) => {
      if (typeof arg === "string") {
        return ipc.startWorkout(arg, null, false);
      }
      return ipc.startWorkout(arg?.routineId ?? null, null, arg?.deload ?? false);
    },
    onSuccess: (data) => {
      queryClient.setQueryData(["activeWorkout"], data);
    },
  });

  const demoLoadMut = useMutation({
    mutationFn: async () => {
      if (!settings) throw new Error("Settings not loaded yet");
      return loadSampleDemoData({
        mode: "isolated_profile",
        currentSettings: settings,
        hydrateSettings,
        stopTimer,
        queryClient,
      });
    },
    onSuccess: (res) => {
      toast.success(
        `${res.profileName} ready`,
        `Loaded ${res.summary.workoutsImported} workouts, ${res.summary.routinesImported} routines & ${res.summary.measurementsImported} measurements`,
      );
    },
    onError: (err) => {
      toast.error("Could not load demo profile", extractErrorMessage(err));
    },
  });

  const repeatMut = useMutation({
    mutationFn: (sourceWorkoutId: string) => ipc.repeatWorkout(sourceWorkoutId),
    onSuccess: (data) => {
      queryClient.setQueryData(["activeWorkout"], data);
    },
  });

  const saveAsRoutineMut = useMutation({
    mutationFn: (workoutId: string) => ipc.saveWorkoutAsRoutine(workoutId, null),
    onSuccess: (savedName) => {
      queryClient.invalidateQueries({ queryKey: ["routines"] });
      queryClient.invalidateQueries({ queryKey: ["bootstrap"] });
      setToastMessage(`Saved "${savedName}" to your Routines!`);
      window.setTimeout(() => setToastMessage(null), 3000);
      useSyncStore.getState().scheduleSync(queryClient);
    },
  });

  const addExMut = useMutation({
    mutationFn: ({ workoutId, exerciseId }: { workoutId: string; exerciseId: string }) =>
      ipc.addExerciseToWorkout(workoutId, exerciseId),
    onSuccess: (data) => {
      queryClient.setQueryData(["activeWorkout"], data);
      setShowPicker(false);
    },
  });

  const swapExMut = useMutation({
    mutationFn: ({
      workoutId,
      workoutExerciseId,
      newExerciseId,
    }: {
      workoutId: string;
      workoutExerciseId: string;
      newExerciseId: string;
    }) => ipc.swapWorkoutExercise(workoutId, workoutExerciseId, newExerciseId),
    onSuccess: (data) => {
      queryClient.setQueryData(["activeWorkout"], data);
      setSwappingExerciseId(null);
    },
  });

  const updateExMut = useMutation({
    mutationFn: ({
      workoutId,
      workoutExerciseId,
      restSeconds,
      notes,
    }: {
      workoutId: string;
      workoutExerciseId: string;
      restSeconds: number | null;
      notes: string | null;
    }) => ipc.updateWorkoutExercise(workoutId, workoutExerciseId, restSeconds, notes),
    onSuccess: (data) => queryClient.setQueryData(["activeWorkout"], data),
  });

  const removeExMut = useMutation({
    mutationFn: ({
      workoutId,
      workoutExerciseId,
    }: {
      workoutId: string;
      workoutExerciseId: string;
    }) => ipc.removeExerciseFromWorkout(workoutId, workoutExerciseId),
    onSuccess: (data) => queryClient.setQueryData(["activeWorkout"], data),
  });

  const moveExMut = useMutation({
    mutationFn: ({
      workoutId,
      workoutExerciseId,
      direction,
    }: {
      workoutId: string;
      workoutExerciseId: string;
      direction: "up" | "down";
    }) => ipc.moveExerciseInWorkout(workoutId, workoutExerciseId, direction),
    onSuccess: (data) => queryClient.setQueryData(["activeWorkout"], data),
  });

  const reorderExMut = useMutation({
    mutationFn: ({
      workoutId,
      orderedExerciseIds,
    }: {
      workoutId: string;
      orderedExerciseIds: string[];
    }) => ipc.reorderExercisesInWorkout(workoutId, orderedExerciseIds),
    onSuccess: (data) => queryClient.setQueryData(["activeWorkout"], data),
  });

  const supersetMut = useMutation({
    mutationFn: ({
      workoutId,
      workoutExerciseId,
    }: {
      workoutId: string;
      workoutExerciseId: string;
    }) => ipc.toggleSupersetInWorkout(workoutId, workoutExerciseId),
    onSuccess: (data) => queryClient.setQueryData(["activeWorkout"], data),
  });

  const addSetMut = useMutation({
    mutationFn: ({
      workoutId,
      workoutExerciseId,
    }: {
      workoutId: string;
      workoutExerciseId: string;
    }) => ipc.addSetToWorkout(workoutId, workoutExerciseId),
    onSuccess: (data) => queryClient.setQueryData(["activeWorkout"], data),
  });

  const prependWarmupMut = useMutation({
    mutationFn: ({
      workoutId,
      workoutExerciseId,
      sets,
    }: {
      workoutId: string;
      workoutExerciseId: string;
      sets: { weightKg: number; reps: number }[];
    }) => ipc.prependWarmupSets(workoutId, workoutExerciseId, sets),
    onSuccess: (data) => {
      queryClient.setQueryData(["activeWorkout"], data);
      setWarmupTarget(null);
    },
  });

  const deleteSetMut = useMutation({
    mutationFn: ({
      workoutId,
      workoutExerciseId,
      setId,
    }: {
      workoutId: string;
      workoutExerciseId: string;
      setId: string;
    }) => ipc.deleteSetFromWorkout(workoutId, workoutExerciseId, setId),
    onSuccess: (data) => queryClient.setQueryData(["activeWorkout"], data),
  });

  const discardMut = useMutation({
    mutationFn: ipc.discardWorkout,
    onSuccess: () => {
      timer.stop();
      setShowDiscardConfirm(false);
      queryClient.setQueryData(["activeWorkout"], null);
    },
  });

  const deleteHistoryMut = useMutation({
    mutationFn: ipc.deleteWorkout,
    onSuccess: () => {
      setDeletingHistoryWorkout(null);
      invalidateAll();
      useSyncStore.getState().scheduleSync(queryClient);
    },
  });

  const active = activeQuery.data;

  const liveStats = useMemo(() => {
    if (!active) return { volumeKg: 0, workingSets: 0 };
    let volumeKg = 0;
    let workingSets = 0;
    for (const ex of active.exercises) {
      for (const s of ex.sets) {
        if (s.isCompleted && s.setType !== "warmup") {
          workingSets += 1;
          volumeKg += s.setVolumeKg ?? (s.weightKg ?? 0) * (s.reps ?? 0);
        }
      }
    }
    return { volumeKg, workingSets };
  }, [active]);

  const elapsedSeconds = active
    ? Math.max(0, Math.floor((nowMs - new Date(active.startedAt).getTime()) / 1000))
    : 0;

  if (finishSummary) {
    return (
      <FinishCelebration
        summary={finishSummary}
        unit={unit}
        distanceUnit={distanceUnit}
        onClose={() => {
          setFinishSummary(null);
          invalidateAll();
        }}
      />
    );
  }

  // ============================================================
  // NO ACTIVE WORKOUT — START + HISTORY FEED
  // ============================================================
  if (!active) {
    return (
      <div className="mx-auto max-w-4xl space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight text-slate-900 dark:text-slate-100">
              Workout Logger
            </h1>
            <p className="mt-0.5 text-sm text-slate-500 dark:text-slate-400">
              Start an empty session or launch one of your saved routines.
            </p>
          </div>
          <button
            onClick={() => startMut.mutate(undefined)}
            disabled={startMut.isPending}
            className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-blue-500"
          >
            <Play className="h-4 w-4" />
            Start Empty Workout
          </button>
        </div>

        {/* Today's Training Hero Card + Weekly Goal Ring */}
        {(() => {
          const activeProfile = profilesQuery.data?.profiles.find(
            (p) => p.id === profilesQuery.data?.activeProfileId,
          );
          const weeklyTarget = Math.max(1, activeProfile?.weeklyTargetWorkouts ?? 4);
          const workoutsThisWeek = profileStatsQuery.data?.workoutsThisWeek ?? 0;
          const totalPrs = profileStatsQuery.data?.totalPrs ?? 0;
          const streakWeeks = streakOverviewQuery.data?.currentStreakWeeks ?? 0;
          const pct = Math.min(1, workoutsThisWeek / weeklyTarget);
          const ringRadius = 26;
          const ringCirc = 2 * Math.PI * ringRadius;
          const ringOffset = ringCirc * (1 - pct);
          const goalMet = workoutsThisWeek >= weeklyTarget;

          const todayIdx = String(new Date().getDay());
          const scheduledIds = settings?.weeklySchedule?.[todayIdx] ?? [];
          const todayRoutines = (routinesQuery.data?.routines ?? []).filter((r) =>
            scheduledIds.includes(r.id),
          );
          const weekdayName = new Date().toLocaleDateString(undefined, {
            weekday: "long",
          });

          return (
            <section className="relative overflow-hidden rounded-2xl border border-slate-200 bg-gradient-to-br from-white via-white to-blue-50/60 p-4 shadow-sm sm:p-5 dark:border-slate-800/80 dark:from-[#131822] dark:via-[#131822] dark:to-blue-950/25">
              <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex items-center gap-4">
                  {/* Weekly Goal SVG Ring */}
                  <div
                    className="relative flex h-16 w-16 shrink-0 items-center justify-center"
                    title={`${workoutsThisWeek} of ${weeklyTarget} workouts this week`}
                  >
                    <svg className="h-16 w-16 -rotate-90" viewBox="0 0 64 64">
                      <circle
                        cx="32"
                        cy="32"
                        r={ringRadius}
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="5"
                        className="text-slate-200 dark:text-slate-800"
                      />
                      <circle
                        cx="32"
                        cy="32"
                        r={ringRadius}
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="5"
                        strokeLinecap="round"
                        strokeDasharray={ringCirc}
                        strokeDashoffset={ringOffset}
                        className={`transition-all duration-500 ${
                          goalMet ? "text-emerald-500" : "text-blue-500"
                        }`}
                      />
                    </svg>
                    <div className="absolute inset-0 flex flex-col items-center justify-center">
                      <span className="font-mono text-sm font-bold leading-none text-slate-900 dark:text-slate-100">
                        {workoutsThisWeek}/{weeklyTarget}
                      </span>
                      <span className="mt-0.5 text-[9px] font-semibold uppercase tracking-wide text-slate-400">
                        week
                      </span>
                    </div>
                  </div>

                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-[11px] font-semibold uppercase tracking-wider text-blue-500">
                        {todayRoutines.length > 0
                          ? `Up Next · ${weekdayName}`
                          : `${weekdayName} Training`}
                      </span>
                      {goalMet && (
                        <span className="rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-bold text-emerald-500">
                          Weekly Goal Met
                        </span>
                      )}
                    </div>
                    <div className="mt-0.5 truncate text-base font-bold text-slate-900 dark:text-slate-100">
                      {todayRoutines.length > 0
                        ? todayRoutines.map((r) => r.name).join(" · ")
                        : `Ready to train${activeProfile ? `, ${activeProfile.name}` : ""}?`}
                    </div>
                    <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                      <span className="inline-flex items-center gap-1 font-medium">
                        <Flame
                          className={`h-3.5 w-3.5 ${
                            streakWeeks > 0 ? "text-amber-500" : "text-slate-400"
                          }`}
                        />
                        {streakWeeks}w streak
                      </span>
                      <span>·</span>
                      <span className="inline-flex items-center gap-1 font-medium">
                        <Trophy className="h-3.5 w-3.5 text-amber-500" />
                        {totalPrs} PR{totalPrs === 1 ? "" : "s"}
                      </span>
                      {todayRoutines.length > 0 && (
                        <>
                          <span className="hidden sm:inline">·</span>
                          <span className="hidden truncate sm:inline">
                            {todayRoutines[0].exerciseNames.slice(0, 3).join(", ")}
                            {todayRoutines[0].exerciseNames.length > 3
                              ? ` +${todayRoutines[0].exerciseNames.length - 3}`
                              : ""}
                          </span>
                        </>
                      )}
                    </div>
                  </div>
                </div>

                {todayRoutines.length > 0 && (
                  <div className="flex flex-wrap items-center gap-2">
                    {todayRoutines.map((rt) => (
                      <div key={rt.id} className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          disabled={startMut.isPending}
                          onClick={() => startMut.mutate({ routineId: rt.id, deload: false })}
                          className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 py-2 text-xs font-semibold text-white shadow-sm hover:bg-blue-500"
                        >
                          <Play className="h-3.5 w-3.5" />
                          Start {rt.name}
                        </button>
                        <button
                          type="button"
                          disabled={startMut.isPending}
                          onClick={() => startMut.mutate({ routineId: rt.id, deload: true })}
                          title="Start as Deload (−25% weight, −1 working set)"
                          className="rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-2.5 py-2 text-xs font-semibold text-emerald-600 hover:bg-emerald-500/20 dark:text-emerald-400"
                        >
                          Deload
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </section>
          );
        })()}

        {/* Smart Deload Recommendation Banner */}
        {fatigueQuery.data?.needsDeload && (
          <section className="rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-xs text-amber-700 dark:text-amber-300">
            <div className="font-bold">🌿 Deload Week Recommended</div>
            <p className="mt-0.5 opacity-90">{fatigueQuery.data.reason}</p>
          </section>
        )}

        {/* Quick 8-Week Demo Showcase Banner (shown when current profile has minimal history) */}
        {(profileStatsQuery.data?.totalWorkouts ?? 0) <= 2 && (
          <section className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-emerald-500/30 bg-emerald-500/5 px-4 py-3">
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-emerald-700 dark:text-emerald-300">
                <Sparkles className="h-3.5 w-3.5 shrink-0" />
                Want to see every chart, heatmap &amp; PR tracker in action?
              </div>
              <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                Opens an isolated Demo Athlete profile with 8 weeks of workouts &amp; body measurements (keeps your profile untouched).
              </p>
            </div>
            <button
              type="button"
              disabled={demoLoadMut.isPending || !settings}
              onClick={() => demoLoadMut.mutate()}
              className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white shadow-sm hover:bg-emerald-500 disabled:opacity-50"
            >
              <Sparkles className="h-3.5 w-3.5" />
              {demoLoadMut.isPending ? "Loading Demo..." : "Load Demo Athlete"}
            </button>
          </section>
        )}

        {/* Fresh Muscles Readiness Strip */}
        {(() => {
          const trained = (recoveryQuery.data ?? []).filter(
            (m) => m.lastTrainedAt !== null,
          );
          if (trained.length === 0) return null;
          const fresh = trained.filter((m) => m.status === "fresh").slice(0, 6);
          const fatigued = trained.filter((m) => m.status === "fatigued").slice(0, 4);
          if (fresh.length === 0 && fatigued.length === 0) return null;
          return (
            <section className="rounded-xl border border-slate-200 bg-white px-4 py-3 dark:border-slate-800/80 dark:bg-[#131822]">
              <div className="flex flex-wrap items-center gap-2 text-xs">
                {fresh.length > 0 && (
                  <>
                    <span className="font-semibold text-emerald-500">Fresh today:</span>
                    {fresh.map((m) => (
                      <span
                        key={m.muscleId}
                        className="rounded-full bg-emerald-500/10 px-2 py-0.5 text-[11px] font-medium text-emerald-600 dark:text-emerald-400"
                      >
                        {m.muscleName}
                      </span>
                    ))}
                  </>
                )}
                {fatigued.length > 0 && (
                  <>
                    <span className="ml-1 font-semibold text-rose-500">Recovering:</span>
                    {fatigued.map((m) => (
                      <span
                        key={m.muscleId}
                        className="rounded-full bg-rose-500/10 px-2 py-0.5 text-[11px] font-medium text-rose-500"
                      >
                        {m.muscleName} ({m.recoveryPct}%)
                      </span>
                    ))}
                  </>
                )}
              </div>
            </section>
          );
        })()}

        {/* Quick-Launch Routines */}
        {(routinesQuery.data?.routines.length ?? 0) > 0 && (
          <section>
            <h2 className="mb-2.5 text-xs font-semibold uppercase tracking-wider text-slate-500">
              Quick-Start Routine
            </h2>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {(routinesQuery.data?.routines ?? []).slice(0, 6).map((r) => (
                <button
                  key={r.id}
                  onClick={() => startMut.mutate(r.id)}
                  className="flex items-center justify-between rounded-xl border border-slate-200 bg-white p-4 text-left transition hover:border-blue-500/50 dark:border-slate-800/80 dark:bg-[#131822]"
                >
                  <div className="min-w-0 pr-2">
                    <div className="truncate text-sm font-semibold text-slate-900 dark:text-slate-100">
                      {r.name}
                    </div>
                    <div className="mt-0.5 text-xs text-slate-500">
                      {r.exerciseNames.length} exercises · {r.totalSets} sets
                    </div>
                  </div>
                  <Play className="h-4 w-4 shrink-0 text-blue-500" />
                </button>
              ))}
            </div>
          </section>
        )}

        {toastMessage && (
          <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-2.5 text-xs font-medium text-emerald-500">
            {toastMessage}
          </div>
        )}

        {/* Recent History */}
        <section>
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2.5">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
              Workout History
              {historyQuery.data ? ` (${historyQuery.data.totalCount})` : ""}
            </h2>
            <div className="flex flex-wrap items-center gap-2">
              <div className="flex rounded-lg border border-slate-200 bg-white p-0.5 dark:border-slate-800 dark:bg-[#131822]">
                <button
                  type="button"
                  onClick={() => setHistoryViewMode("list")}
                  className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-medium transition ${
                    historyViewMode === "list"
                      ? "bg-blue-600 text-white"
                      : "text-slate-500 hover:text-slate-800 dark:text-slate-400"
                  }`}
                >
                  <List className="h-3.5 w-3.5" />
                  List
                </button>
                <button
                  type="button"
                  onClick={() => setHistoryViewMode("calendar")}
                  className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-medium transition ${
                    historyViewMode === "calendar"
                      ? "bg-blue-600 text-white"
                      : "text-slate-500 hover:text-slate-800 dark:text-slate-400"
                  }`}
                >
                  <CalendarDays className="h-3.5 w-3.5" />
                  Calendar
                </button>
              </div>
              {historyViewMode === "list" && (
                <>
                  <div className="relative">
                    <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                    <input
                      type="text"
                      value={historySearch}
                      onChange={(e) => {
                        setHistorySearch(e.target.value);
                        setHistoryLimit(20);
                      }}
                      placeholder="Search title, notes, or exercise..."
                      className="w-56 rounded-lg border border-slate-200 bg-white py-1.5 pl-8 pr-2.5 text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-500 focus:outline-none dark:border-slate-800 dark:bg-[#131822] dark:text-slate-100"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setHistoryPrsOnly((v) => !v);
                      setHistoryLimit(20);
                    }}
                    className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition ${
                      historyPrsOnly
                        ? "border-amber-500/50 bg-amber-500/15 text-amber-500"
                        : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-slate-800 dark:bg-[#131822] dark:text-slate-300"
                    }`}
                  >
                    <Trophy className="h-3.5 w-3.5" />
                    PRs Only
                  </button>
                </>
              )}
            </div>
          </div>

          {historyViewMode === "list" &&
            Object.keys(settings?.workoutTags ?? {}).length > 0 && (
              <div className="mb-3 flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setHistoryTagFilter("")}
                  className={`rounded-full border px-2.5 py-0.5 text-[11px] font-medium transition ${
                    historyTagFilter === ""
                      ? "border-blue-500 bg-blue-600 text-white"
                      : "border-slate-200 bg-white text-slate-500 dark:border-slate-800 dark:bg-[#131822]"
                  }`}
                >
                  All Tags
                </button>
                {READINESS_TAGS.map((tag) => {
                  const activeTag = historyTagFilter === tag.id;
                  return (
                    <button
                      key={tag.id}
                      type="button"
                      onClick={() => setHistoryTagFilter(activeTag ? "" : tag.id)}
                      className={`rounded-full border px-2.5 py-0.5 text-[11px] font-medium transition ${tagChipClasses(tag.tone, activeTag)}`}
                    >
                      {tag.emoji} {tag.label}
                    </button>
                  );
                })}
              </div>
            )}

          {historyViewMode === "calendar" ? (
            <WorkoutCalendar
              unit={unit}
              onInspectWorkout={(id) => setInspectingWorkoutId(id)}
              onRepeatWorkout={(id) => repeatMut.mutate(id)}
              repeatPending={repeatMut.isPending}
            />
          ) : (() => {
            const visibleHistory = (historyQuery.data?.items ?? []).filter((item) => {
              if (!historyTagFilter) return true;
              return (settings?.workoutTags?.[item.id] ?? []).includes(historyTagFilter);
            });
            return visibleHistory.length === 0 ? (
            <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-slate-300 bg-white/60 px-6 py-10 text-center dark:border-slate-800 dark:bg-[#131822]/60">
              <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-blue-600/10 text-blue-500">
                <Sparkles className="h-5 w-5" />
              </div>
              <p className="mt-3 text-sm font-semibold text-slate-900 dark:text-slate-100">
                {historySearch || historyPrsOnly || historyTagFilter
                  ? "No workouts match your filters"
                  : "Log your first IronLog session"}
              </p>
              <p className="mt-1 max-w-sm text-xs text-slate-500 dark:text-slate-400">
                {historySearch || historyPrsOnly || historyTagFilter
                  ? "Try clearing your search query or readiness tag filter."
                  : "Start an empty workout or launch a saved routine above to unlock e1RM progression, PR badges, and recovery tracking."}
              </p>
              {!(historySearch || historyPrsOnly || historyTagFilter) && (
                <button
                  type="button"
                  disabled={startMut.isPending}
                  onClick={() => startMut.mutate(undefined)}
                  className="mt-4 inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white shadow-sm hover:bg-blue-500"
                >
                  <Play className="h-3.5 w-3.5" />
                  Start First Workout
                </button>
              )}
            </div>
          ) : (
            <div className="space-y-3">
              {visibleHistory.map((item) => (
                <div
                  key={item.id}
                  onClick={() => setInspectingWorkoutId(item.id)}
                  className="cursor-pointer rounded-xl border border-slate-200 bg-white p-4 transition hover:border-blue-500/40 dark:border-slate-800/80 dark:bg-[#131822]"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <div className="flex items-center gap-2">
                        <h3 className="font-semibold text-slate-900 dark:text-slate-100">
                          {item.title}
                        </h3>
                        {item.prCount > 0 && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/15 px-2 py-0.5 text-[11px] font-semibold text-amber-500">
                            <Trophy className="h-3 w-3" />
                            {item.prCount} PR{item.prCount > 1 ? "s" : ""}
                          </span>
                        )}
                      </div>
                      <div className="mt-1 flex flex-wrap items-center gap-3 text-xs text-slate-500">
                        <span>{new Date(item.startedAt).toLocaleDateString()}</span>
                        <span>• {formatDuration(item.durationSeconds)}</span>
                        <span>• {formatVolume(item.totalVolumeKg, unit)}</span>
                        <span>• {item.totalWorkingSets} sets</span>
                        <span className="text-blue-500">• Click to inspect/edit</span>
                      </div>
                    </div>
                    <div className="flex shrink-0 items-center gap-1">
                      <button
                        type="button"
                        disabled={repeatMut.isPending}
                        onClick={(e) => {
                          e.stopPropagation();
                          repeatMut.mutate(item.id);
                        }}
                        title="Repeat this workout"
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2 py-1 text-[11px] font-medium text-slate-600 hover:border-blue-500/50 hover:text-blue-500 dark:border-slate-700 dark:text-slate-300"
                      >
                        <RotateCcw className="h-3 w-3" />
                        Repeat
                      </button>
                      <button
                        type="button"
                        disabled={saveAsRoutineMut.isPending}
                        onClick={(e) => {
                          e.stopPropagation();
                          saveAsRoutineMut.mutate(item.id);
                        }}
                        title="Save as reusable routine"
                        className="rounded-lg p-1.5 text-slate-400 hover:bg-blue-500/10 hover:text-blue-500"
                      >
                        <BookmarkPlus className="h-4 w-4" />
                      </button>
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          setDeletingHistoryWorkout({ id: item.id, title: item.title });
                        }}
                        title="Delete workout"
                        className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-500/10 hover:text-rose-500"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </div>

                  {(() => {
                    const tonnageNote = formatTonnageComparison(item.totalVolumeKg);
                    const bestRows = item.bestSets ?? [];
                    const itemTags = (settings?.workoutTags?.[item.id] ?? [])
                      .map((id) => READINESS_TAG_MAP.get(id))
                      .filter((t): t is NonNullable<typeof t> => Boolean(t));
                    return (
                      <>
                        {(tonnageNote || itemTags.length > 0) && (
                          <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                            {tonnageNote && (
                              <span className="inline-flex items-center gap-1 rounded-full bg-blue-500/10 px-2.5 py-0.5 text-[11px] font-medium text-blue-600 dark:text-blue-400">
                                <span>🏋️</span>
                                <span>{tonnageNote}</span>
                              </span>
                            )}
                            {itemTags.map((t) => (
                              <span
                                key={t.id}
                                className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-medium ${tagChipClasses(t.tone, true)}`}
                              >
                                {t.emoji} {t.label}
                              </span>
                            ))}
                          </div>
                        )}

                        {bestRows.length > 0 ? (
                          <div className="mt-3 rounded-lg border border-slate-100 bg-slate-50/70 px-3 py-2 dark:border-slate-800/80 dark:bg-[#0B0E14]">
                            <div className="mb-1 flex items-center justify-between text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                              <span>Exercise</span>
                              <span>Best Set</span>
                            </div>
                            <div className="divide-y divide-slate-100 dark:divide-slate-800/60">
                              {bestRows.slice(0, 4).map((b, i) => (
                                <div
                                  key={`${item.id}-b-${i}`}
                                  className="flex items-center justify-between gap-2 py-1 text-xs"
                                >
                                  <span className="truncate text-slate-700 dark:text-slate-200">
                                    <span className="mr-1.5 font-mono text-[11px] font-semibold text-slate-400">
                                      {b.setCount}×
                                    </span>
                                    {b.exerciseName}
                                  </span>
                                  <span className="shrink-0 font-mono text-[11px] font-medium text-slate-500 dark:text-slate-400">
                                    {b.bestWeightKg != null && b.bestReps != null
                                      ? `${formatWeight(b.bestWeightKg, unit)} × ${b.bestReps}`
                                      : b.bestReps != null
                                        ? `${b.bestReps} reps`
                                        : "—"}
                                  </span>
                                </div>
                              ))}
                            </div>
                            {bestRows.length > 4 && (
                              <div className="mt-1 text-[10px] font-medium text-slate-400">
                                +{bestRows.length - 4} more exercise
                                {bestRows.length - 4 === 1 ? "" : "s"}
                              </div>
                            )}
                          </div>
                        ) : (
                          item.exercises.length > 0 && (
                            <div className="mt-3 flex flex-wrap gap-1.5">
                              {item.exercises.map((ex, i) => (
                                <span
                                  key={i}
                                  className="rounded-md bg-slate-100 px-2 py-0.5 text-xs text-slate-600 dark:bg-slate-800 dark:text-slate-300"
                                >
                                  {ex}
                                </span>
                              ))}
                            </div>
                          )
                        )}
                      </>
                    );
                  })()}
                </div>
              ))}

              {historyQuery.data?.hasMore && (
                <div className="pt-2 text-center">
                  <button
                    type="button"
                    onClick={() => setHistoryLimit((l) => l + 20)}
                    className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-medium text-slate-600 hover:border-blue-500/50 hover:text-blue-500 dark:border-slate-800 dark:bg-[#131822] dark:text-slate-300"
                  >
                    Load More ({historyQuery.data.items.length} of{" "}
                    {historyQuery.data.totalCount})
                  </button>
                </div>
              )}
            </div>
          );
          })()}
        </section>

        {inspectingWorkoutId && (
          <WorkoutHistoryModal
            workoutId={inspectingWorkoutId}
            onClose={() => setInspectingWorkoutId(null)}
          />
        )}

        {deletingHistoryWorkout && (
          <ConfirmDialog
            title="Delete Completed Workout?"
            description={`Permanently delete "${deletingHistoryWorkout.title}"? Your Personal Records for affected exercises will be recalculated automatically.`}
            confirmLabel="Delete Workout"
            isPending={deleteHistoryMut.isPending}
            onCancel={() => setDeletingHistoryWorkout(null)}
            onConfirm={() => deleteHistoryMut.mutate(deletingHistoryWorkout.id)}
          />
        )}
      </div>
    );
  }

  // ============================================================
  // ACTIVE WORKOUT SESSION
  // ============================================================
  const totalPlannedSets = active.exercises.reduce((sum, e) => sum + e.sets.length, 0);
  const completedTotalSets = active.exercises.reduce(
    (sum, e) => sum + e.sets.filter((s) => s.isCompleted).length,
    0,
  );
  const sessionProgressPct =
    totalPlannedSets > 0
      ? Math.round((completedTotalSets / totalPlannedSets) * 100)
      : 0;
  const timerRatio =
    timer.totalSeconds > 0
      ? Math.max(0, Math.min(1, timer.remainingSeconds / timer.totalSeconds))
      : 0;
  const timerRingRadius = 15;
  const timerRingCirc = 2 * Math.PI * timerRingRadius;
  const timerRingOffset = timerRingCirc * (1 - timerRatio);

  return (
    <div className="mx-auto max-w-4xl space-y-5 pb-16">
      {/* Top Sticky Session Progress Header + Pinned Circular Rest-Timer */}
      <div className="sticky top-0 z-20 space-y-2">
        <div className="overflow-hidden rounded-xl border border-slate-200 bg-white/95 shadow-sm backdrop-blur-md dark:border-slate-800 dark:bg-[#131822]/95">
          <div className="flex flex-wrap items-center justify-between gap-3 p-3 sm:p-4">
            <div className="min-w-0 flex-1">
              <input
                type="text"
                defaultValue={active.title}
                onBlur={(e) => {
                  const val = e.target.value.trim();
                  if (val && val !== active.title) {
                    ipc.updateWorkoutMeta(active.id, val, active.notes).then(() => {
                      queryClient.invalidateQueries({ queryKey: ["activeWorkout"] });
                    });
                  }
                }}
                className="w-full bg-transparent text-base font-bold text-slate-900 focus:outline-none sm:text-lg dark:text-slate-100"
              />
              <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs text-slate-500">
                <span className="inline-flex items-center gap-1 font-mono font-semibold text-blue-500">
                  <Clock className="h-3.5 w-3.5" />
                  {formatDuration(elapsedSeconds)}
                </span>
                <span>Volume: {formatVolume(liveStats.volumeKg, unit)}</span>
                {liveStats.volumeKg > 0 && elapsedSeconds >= 60 && (
                  <span
                    title="Live workout density (total tonnage divided by elapsed minutes)"
                    className="hidden text-slate-400 sm:inline"
                  >
                    ({formatVolume(liveStats.volumeKg / (elapsedSeconds / 60), unit)}/min)
                  </span>
                )}
                <span className="inline-flex items-center gap-1 font-medium text-slate-700 dark:text-slate-300">
                  <Check
                    className={`h-3.5 w-3.5 ${
                      sessionProgressPct === 100 && totalPlannedSets > 0
                        ? "text-emerald-500"
                        : "text-blue-500"
                    }`}
                  />
                  {completedTotalSets}/{totalPlannedSets} sets
                </span>
                {active.exercises.length >= 2 && (() => {
                  const allCollapsed = active.exercises.every(
                    (e) => Boolean(collapsedExerciseIds[e.id]),
                  );
                  return (
                    <button
                      type="button"
                      onClick={() => {
                        const next: Record<string, boolean> = {};
                        for (const e of active.exercises) {
                          next[e.id] = !allCollapsed;
                        }
                        setCollapsedExerciseIds(next);
                      }}
                      title={
                        allCollapsed
                          ? "Expand all exercise cards"
                          : "Collapse all exercise cards for a compact overview"
                      }
                      className="rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] font-medium text-slate-600 transition hover:border-blue-500/40 hover:text-blue-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
                    >
                      {allCollapsed ? "Expand All" : "Collapse All"}
                    </button>
                  );
                })()}
                {completedTotalSets < totalPlannedSets && (
                  <button
                    type="button"
                    onClick={() => {
                      const nextEx = active.exercises.find((e) =>
                        e.sets.some((s) => !s.isCompleted),
                      );
                      if (nextEx) {
                        setCollapsedExerciseIds((prev) => ({ ...prev, [nextEx.id]: false }));
                        document
                          .getElementById(`active-ex-${nextEx.id}`)
                          ?.scrollIntoView({ behavior: "smooth", block: "center" });
                      }
                    }}
                    className="rounded-md bg-blue-500/10 px-2 py-0.5 text-[11px] font-semibold text-blue-500 hover:bg-blue-500/20"
                  >
                    Next Set ↓
                  </button>
                )}
                <span className="inline-flex items-center gap-1 sm:border-l sm:border-slate-200 sm:pl-3 dark:sm:border-slate-700">
                  <Timer
                    className={`h-3 w-3 ${timer.isRunning ? "text-blue-500" : "text-slate-400"}`}
                  />
                  {[30, 60, 90, 120, 180].map((sec) => {
                    const isActivePreset = timer.isRunning && timer.totalSeconds === sec;
                    return (
                      <button
                        key={sec}
                        type="button"
                        onClick={() => timer.start(sec, "Manual Rest")}
                        title={`Start ${sec}s rest timer`}
                        className={`rounded px-2 py-1 text-[11px] font-semibold transition md:px-1.5 md:py-0.5 md:text-[10px] ${
                          isActivePreset
                            ? "bg-blue-600 text-white shadow-2xs"
                            : "bg-slate-100 text-slate-600 hover:bg-blue-600 hover:text-white dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-blue-600"
                        }`}
                      >
                        {sec >= 120 ? `${sec / 60}m` : `${sec}s`}
                      </button>
                    );
                  })}
                </span>
                {active.routineId && settings && (
                  <span className="inline-flex items-center gap-1 sm:border-l sm:border-slate-200 sm:pl-3 dark:sm:border-slate-700">
                    <span className="text-[10px] text-slate-400">Prev:</span>
                    {(["overall", "routine"] as const).map((mode) => {
                      const activeMode = settings.logger.previousSetMode ?? "overall";
                      return (
                        <button
                          key={mode}
                          type="button"
                          onClick={() => {
                            if (activeMode === mode) return;
                            void saveSettings({
                              ...settings,
                              logger: { ...settings.logger, previousSetMode: mode },
                            }).then(() => {
                              queryClient.invalidateQueries({ queryKey: ["activeWorkout"] });
                              useSyncStore.getState().scheduleSync(queryClient);
                            });
                          }}
                          title={
                            mode === "routine"
                              ? "Show previous sets from the last time you ran this specific routine"
                              : "Show previous sets from the last time you did each exercise overall"
                          }
                          className={`rounded px-1.5 py-0.5 text-[10px] font-semibold transition ${
                            activeMode === mode
                              ? "bg-blue-600 text-white"
                              : "bg-slate-100 text-slate-500 hover:text-slate-900 dark:bg-slate-800 dark:text-slate-400 dark:hover:text-slate-200"
                          }`}
                        >
                          {mode === "routine" ? "Routine" : "Overall"}
                        </button>
                      );
                    })}
                  </span>
                )}
              </div>
            </div>

            <div className="flex w-full items-center justify-end gap-2 sm:w-auto">
              <button
                onClick={() => {
                  setPlateCalcWeight(undefined);
                  setShowPlateCalc(true);
                }}
                title="Barbell Plate Calculator"
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-2.5 py-2 text-xs font-medium text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
              >
                <Calculator className="h-4 w-4" />
                Plates
              </button>
              <button
                onClick={() => setShowDiscardConfirm(true)}
                className="rounded-lg border border-rose-500/30 px-3 py-2 text-xs font-medium text-rose-500 hover:bg-rose-500/10"
              >
                Discard
              </button>
              <button
                onClick={() => setShowFinishModal(true)}
                className="rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white shadow-sm hover:bg-emerald-500"
              >
                Finish
              </button>
            </div>
          </div>

          {/* Session Set Completion Progress Meter */}
          <div className="h-1 w-full bg-slate-100 dark:bg-slate-800/80">
            <div
              className={`h-full transition-all duration-300 ${
                sessionProgressPct === 100 && totalPlannedSets > 0
                  ? "bg-emerald-500"
                  : "bg-blue-500"
              }`}
              style={{ width: `${sessionProgressPct}%` }}
            />
          </div>
        </div>

        {/* Sticky Circular Countdown Rest-Timer Pill */}
        {timer.isRunning && (
          <div className="flex items-center justify-between gap-3 rounded-xl border border-blue-500/35 bg-white/95 px-3.5 py-2 shadow-md backdrop-blur-md dark:bg-[#131822]/95">
            <div className="flex min-w-0 items-center gap-3">
              <div className="relative flex h-10 w-10 shrink-0 items-center justify-center">
                <svg className="h-10 w-10 -rotate-90" viewBox="0 0 36 36">
                  <circle
                    cx="18"
                    cy="18"
                    r={timerRingRadius}
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="3"
                    className="text-blue-500/15"
                  />
                  <circle
                    cx="18"
                    cy="18"
                    r={timerRingRadius}
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="3"
                    strokeLinecap="round"
                    strokeDasharray={timerRingCirc}
                    strokeDashoffset={timerRingOffset}
                    className={`transition-all duration-500 ${
                      timer.remainingSeconds <= 10 ? "text-amber-500" : "text-blue-500"
                    }`}
                  />
                </svg>
                <Timer className="h-3.5 w-3.5 text-blue-500" />
              </div>
              <div className="min-w-0">
                <div
                  className={`font-mono text-sm font-bold ${
                    timer.isPaused
                      ? "text-amber-500"
                      : timer.remainingSeconds <= 10
                        ? "text-amber-500"
                        : "text-blue-600 dark:text-blue-400"
                  }`}
                >
                  {timer.isPaused ? "Paused" : "Rest"} · {formatDuration(timer.remainingSeconds)}
                </div>
                {timer.label && (
                  <div className="truncate text-[11px] text-slate-500">{timer.label}</div>
                )}
              </div>
            </div>
            <div className="flex shrink-0 items-center gap-1.5">
              <button
                type="button"
                onClick={() => timer.togglePause()}
                title={timer.isPaused ? "Resume rest timer" : "Pause rest timer"}
                aria-label={timer.isPaused ? "Resume rest timer" : "Pause rest timer"}
                className="inline-flex items-center justify-center rounded-lg border border-slate-200 bg-slate-50 p-1.5 text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
              >
                {timer.isPaused ? (
                  <Play className="h-3.5 w-3.5" />
                ) : (
                  <Pause className="h-3.5 w-3.5" />
                )}
              </button>
              <button
                type="button"
                onClick={() => timer.adjust(-15)}
                className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
              >
                -15s
              </button>
              <button
                type="button"
                onClick={() => timer.adjust(15)}
                className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
              >
                +15s
              </button>
              <button
                type="button"
                onClick={() => timer.stop()}
                className="rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-500"
              >
                Skip
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Exercise Cards */}
      <div className="space-y-4">
        {(() => {
          const supersetMeta = new Map<
            string,
            { letter: string; rail: string; badge: string }
          >();
          let groupCounter = 0;
          for (const item of active.exercises) {
            if (item.supersetId && !supersetMeta.has(item.supersetId)) {
              const palette = SUPERSET_PALETTE[groupCounter % SUPERSET_PALETTE.length];
              supersetMeta.set(item.supersetId, {
                letter: String.fromCharCode(65 + (groupCounter % 26)),
                ...palette,
              });
              groupCounter += 1;
            }
          }

          return active.exercises.map((ex, idx) => {
          const exUnit = ex.weightUnitOverride ?? unit;
          const showNotes = Boolean(ex.notes) || Boolean(openNotesIds[ex.id]);
          const isCollapsed = Boolean(collapsedExerciseIds[ex.id]);
          const completedSetsCount = ex.sets.filter((s) => s.isCompleted).length;
          const allSetsDone = ex.sets.length > 0 && completedSetsCount === ex.sets.length;
          const ssInfo = ex.supersetId ? supersetMeta.get(ex.supersetId) : undefined;
          const continuesSuperset = Boolean(
            ex.supersetId && active.exercises[idx - 1]?.supersetId === ex.supersetId,
          );
          const isBarbellLike =
            ex.equipment === "barbell" ||
            ex.equipment === "ez_bar" ||
            ex.equipment === "trap_bar" ||
            ex.equipment === "smith_machine";
          const heaviestKg = ex.sets.reduce<number | null>((acc, s) => {
            const candidate = s.weightKg ?? s.previous?.weightKg ?? null;
            if (candidate === null) return acc;
            return acc === null ? candidate : Math.max(acc, candidate);
          }, null);
          const lastTopGhost = ex.sets.reduce<{ weightKg: number; reps: number } | null>(
            (best, s) => {
              const w = s.previous?.weightKg;
              const r = s.previous?.reps;
              if (w === null || w === undefined || r === null || r === undefined) return best;
              if (!best || w > best.weightKg || (w === best.weightKg && r > best.reps)) {
                return { weightKg: w, reps: r };
              }
              return best;
            },
            null,
          );
          const supportsWarmup =
            ex.exerciseType === "weight_reps" || ex.exerciseType === "bodyweight_weighted";

          return (
          <div
            key={ex.id}
            id={`active-ex-${ex.id}`}
            draggable
            onDragStart={(e) => {
              setDraggingExId(ex.id);
              e.dataTransfer.effectAllowed = "move";
              e.dataTransfer.setData("text/plain", ex.id);
            }}
            onDragOver={(e) => {
              if (!draggingExId || draggingExId === ex.id) return;
              e.preventDefault();
              e.dataTransfer.dropEffect = "move";
              if (dragOverExId !== ex.id) setDragOverExId(ex.id);
            }}
            onDragLeave={() => {
              if (dragOverExId === ex.id) setDragOverExId(null);
            }}
            onDrop={(e) => {
              e.preventDefault();
              const sourceId = draggingExId || e.dataTransfer.getData("text/plain");
              setDraggingExId(null);
              setDragOverExId(null);
              if (!sourceId || sourceId === ex.id) return;
              const ids = active.exercises.map((item) => item.id);
              const fromIdx = ids.indexOf(sourceId);
              const toIdx = ids.indexOf(ex.id);
              if (fromIdx < 0 || toIdx < 0) return;
              ids.splice(fromIdx, 1);
              ids.splice(toIdx, 0, sourceId);
              reorderExMut.mutate({ workoutId: active.id, orderedExerciseIds: ids });
            }}
            onDragEnd={() => {
              setDraggingExId(null);
              setDragOverExId(null);
            }}
            className={`rounded-xl border bg-white p-3 transition sm:p-4 dark:bg-[#131822] ${
              continuesSuperset ? "-mt-2" : ""
            } ${draggingExId === ex.id ? "opacity-55" : ""} ${
              dragOverExId === ex.id ? "ring-2 ring-blue-500" : ""
            } ${
              ssInfo
                ? `border-slate-200 dark:border-slate-800 ${ssInfo.rail}`
                : allSetsDone
                  ? "border-emerald-500/35 dark:border-emerald-500/30"
                  : "border-slate-200 dark:border-slate-800/80"
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <span
                  title="Drag to reorder exercise"
                  className="hidden cursor-grab text-slate-400 hover:text-slate-600 active:cursor-grabbing sm:inline-flex dark:text-slate-600 dark:hover:text-slate-300"
                >
                  <GripVertical className="h-4 w-4" />
                </span>
                <ExerciseThumb
                  exerciseId={ex.exerciseId}
                  exerciseName={ex.exerciseName}
                  size="sm"
                  onClick={() =>
                    setFormPreview({
                      id: ex.exerciseId,
                      name: ex.exerciseName,
                      equipment: ex.equipment,
                      exerciseType: ex.exerciseType,
                      defaultRestSec: ex.restSeconds,
                    })
                  }
                />
                <button
                  type="button"
                  onClick={() =>
                    setFormPreview({
                      id: ex.exerciseId,
                      name: ex.exerciseName,
                      equipment: ex.equipment,
                      exerciseType: ex.exerciseType,
                      defaultRestSec: ex.restSeconds,
                    })
                  }
                  title="View movement guide & form cues"
                  className="inline-flex items-center gap-1.5 text-left text-base font-semibold text-blue-600 hover:underline dark:text-blue-400"
                >
                  {ex.exerciseName}
                  <Info className="h-3.5 w-3.5 opacity-60" />
                </button>
                {ex.weightUnitOverride && (
                  <span
                    title="Per-exercise weight unit override"
                    className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold uppercase text-slate-600 dark:bg-slate-800 dark:text-slate-300"
                  >
                    {ex.weightUnitOverride}
                  </span>
                )}
                {ssInfo && (
                  <span
                    title={
                      active.exercises[idx + 1]?.supersetId === ex.supersetId
                        ? `Superset ${ssInfo.letter} — auto rest timer waits until the final exercise in this group`
                        : `Final exercise in Superset ${ssInfo.letter} — auto rest timer starts after each set`
                    }
                    className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${ssInfo.badge}`}
                  >
                    {active.exercises[idx + 1]?.supersetId === ex.supersetId
                      ? `Superset ${ssInfo.letter} → next`
                      : `Superset ${ssInfo.letter} · rest`}
                  </span>
                )}
                {ex.sets.length > 0 && (
                  <span
                    className={`rounded-full px-2 py-0.5 font-mono text-[10px] font-semibold ${
                      allSetsDone
                        ? "bg-emerald-500/15 text-emerald-500"
                        : "bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400"
                    }`}
                  >
                    {completedSetsCount}/{ex.sets.length}
                  </span>
                )}
              </div>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() =>
                    setCollapsedExerciseIds((prev) => ({
                      ...prev,
                      [ex.id]: !isCollapsed,
                    }))
                  }
                  title={isCollapsed ? "Expand exercise" : "Collapse exercise"}
                  className="rounded p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
                >
                  {isCollapsed ? (
                    <ChevronDown className="h-3.5 w-3.5" />
                  ) : (
                    <ChevronUp className="h-3.5 w-3.5" />
                  )}
                </button>
                <label
                  title="Per-exercise rest timer (seconds)"
                  className="mr-1 inline-flex items-center gap-1 rounded-md border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-[11px] text-slate-500 dark:border-slate-700 dark:bg-[#0B0E14]"
                >
                  <Timer className="h-3 w-3 text-blue-500" />
                  <input
                    type="number"
                    inputMode="numeric"
                    min={0}
                    max={600}
                    step={15}
                    key={`rest-${ex.id}-${ex.restSeconds ?? "def"}`}
                    defaultValue={
                      ex.restSeconds ?? settings?.logger.defaultRestSeconds ?? 90
                    }
                    onBlur={(e) => {
                      const val = Math.max(0, Math.round(Number(e.target.value) || 0));
                      if (val !== (ex.restSeconds ?? settings?.logger.defaultRestSeconds ?? 90)) {
                        updateExMut.mutate({
                          workoutId: active.id,
                          workoutExerciseId: ex.id,
                          restSeconds: val,
                          notes: ex.notes,
                        });
                      }
                    }}
                    className="w-10 bg-transparent text-right text-[11px] font-medium text-slate-700 focus:outline-none dark:text-slate-200"
                  />
                  <span>s</span>
                </label>

                {supportsWarmup && (
                  <button
                    type="button"
                    onClick={() => {
                      const defaultWorking =
                        heaviestKg !== null && heaviestKg > 0
                          ? exUnit === "lb"
                            ? kgToLb(heaviestKg)
                            : Math.round(heaviestKg * 10) / 10
                          : exUnit === "lb"
                            ? 135
                            : 60;
                      setWarmupTarget({
                        workoutExerciseId: ex.id,
                        exerciseName: ex.exerciseName,
                        unit: exUnit,
                        isBarbell: isBarbellLike,
                        initialWorkingWeight: defaultWorking,
                      });
                    }}
                    title="Generate warm-up ramp sets"
                    className="rounded p-1.5 text-slate-400 hover:bg-amber-500/10 hover:text-amber-500"
                  >
                    <Flame className="h-3.5 w-3.5" />
                  </button>
                )}

                {isBarbellLike && (
                  <button
                    type="button"
                    onClick={() => {
                      const targetInDisplay =
                        heaviestKg !== null
                          ? exUnit === "lb"
                            ? kgToLb(heaviestKg)
                            : Math.round(heaviestKg * 10) / 10
                          : undefined;
                      setPlateCalcWeight(targetInDisplay);
                      setShowPlateCalc(true);
                    }}
                    title="Calculate barbell plates for this exercise"
                    className="rounded p-1.5 text-slate-400 hover:bg-slate-100 hover:text-blue-500 dark:hover:bg-slate-800"
                  >
                    <Calculator className="h-3.5 w-3.5" />
                  </button>
                )}

                <button
                  type="button"
                  onClick={() =>
                    setHistoryTarget({
                      exerciseId: ex.exerciseId,
                      exerciseName: ex.exerciseName,
                      exerciseType: ex.exerciseType,
                      unit: exUnit,
                    })
                  }
                  title="View exercise history & progression"
                  className="rounded p-1.5 text-slate-400 hover:bg-slate-100 hover:text-blue-500 dark:hover:bg-slate-800"
                >
                  <History className="h-3.5 w-3.5" />
                </button>

                <button
                  type="button"
                  onClick={() =>
                    setOpenPinnedIds((prev) => ({
                      ...prev,
                      [ex.id]: !(prev[ex.id] ?? Boolean(settings?.pinnedExerciseNotes?.[ex.exerciseId])),
                    }))
                  }
                  title="Pinned setup note (persists across all future workouts)"
                  className={`rounded p-1.5 text-xs ${
                    settings?.pinnedExerciseNotes?.[ex.exerciseId] || openPinnedIds[ex.id]
                      ? "bg-amber-500/15 text-amber-500"
                      : "text-slate-400 hover:bg-slate-100 hover:text-amber-500 dark:hover:bg-slate-800"
                  }`}
                >
                  <Pin className="h-3.5 w-3.5" />
                </button>

                <button
                  type="button"
                  onClick={() =>
                    setOpenNotesIds((prev) => ({ ...prev, [ex.id]: !showNotes }))
                  }
                  title="Exercise notes / setup cues"
                  className={`rounded p-1.5 text-xs ${
                    showNotes
                      ? "bg-blue-500/15 text-blue-500"
                      : "text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
                  }`}
                >
                  <StickyNote className="h-3.5 w-3.5" />
                </button>

                <button
                  type="button"
                  onClick={() => setSwappingExerciseId(ex.id)}
                  title="Swap exercise in place"
                  className="rounded p-1.5 text-slate-400 hover:bg-slate-100 hover:text-blue-500 dark:hover:bg-slate-800"
                >
                  <ArrowLeftRight className="h-3.5 w-3.5" />
                </button>

                <button
                  onClick={() =>
                    supersetMut.mutate({ workoutId: active.id, workoutExerciseId: ex.id })
                  }
                  title={ex.supersetId ? "Unlink superset" : "Superset with adjacent exercise"}
                  className={`rounded p-1.5 text-xs ${
                    ex.supersetId
                      ? "bg-violet-500/15 text-violet-400"
                      : "text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
                  }`}
                >
                  <Link2 className="h-3.5 w-3.5" />
                </button>
                <button
                  disabled={idx === 0}
                  onClick={() =>
                    moveExMut.mutate({
                      workoutId: active.id,
                      workoutExerciseId: ex.id,
                      direction: "up",
                    })
                  }
                  className="rounded p-1.5 text-slate-400 hover:bg-slate-100 disabled:opacity-30 dark:hover:bg-slate-800"
                >
                  <ArrowUp className="h-3.5 w-3.5" />
                </button>
                <button
                  disabled={idx === active.exercises.length - 1}
                  onClick={() =>
                    moveExMut.mutate({
                      workoutId: active.id,
                      workoutExerciseId: ex.id,
                      direction: "down",
                    })
                  }
                  className="rounded p-1.5 text-slate-400 hover:bg-slate-100 disabled:opacity-30 dark:hover:bg-slate-800"
                >
                  <ArrowDown className="h-3.5 w-3.5" />
                </button>
                <button
                  onClick={() =>
                    removeExMut.mutate({ workoutId: active.id, workoutExerciseId: ex.id })
                  }
                  className="rounded p-1.5 text-slate-400 hover:text-rose-500"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>

            {!isCollapsed && (
              <>
            {/* Smart Progressive Overload Coach */}
            {(() => {
              const rec = overloadByExercise.get(ex.exerciseId);
              if (!rec || dismissedOverloadIds[ex.id]) return null;

              const styleByAction: Record<
                OverloadRecommendation["action"],
                { wrap: string; pill: string; btn: string }
              > = {
                increase_weight: {
                  wrap: "border-emerald-500/35 bg-emerald-500/10",
                  pill: "bg-emerald-500/20 text-emerald-600 dark:text-emerald-400",
                  btn: "bg-emerald-600 text-white hover:bg-emerald-500",
                },
                increase_reps: {
                  wrap: "border-blue-500/35 bg-blue-500/10",
                  pill: "bg-blue-500/20 text-blue-600 dark:text-blue-400",
                  btn: "bg-blue-600 text-white hover:bg-blue-500",
                },
                hold: {
                  wrap: "border-amber-500/35 bg-amber-500/10",
                  pill: "bg-amber-500/20 text-amber-600 dark:text-amber-400",
                  btn: "bg-amber-600 text-white hover:bg-amber-500",
                },
                deload: {
                  wrap: "border-orange-500/35 bg-orange-500/10",
                  pill: "bg-orange-500/20 text-orange-600 dark:text-orange-400",
                  btn: "bg-orange-600 text-white hover:bg-orange-500",
                },
                ease_in: {
                  wrap: "border-violet-500/35 bg-violet-500/10",
                  pill: "bg-violet-500/20 text-violet-600 dark:text-violet-400",
                  btn: "bg-violet-600 text-white hover:bg-violet-500",
                },
              };
              const st = styleByAction[rec.action];

              const suggestionLabel =
                rec.suggestedWeightKg != null && rec.suggestedReps != null
                  ? `${formatWeight(rec.suggestedWeightKg, exUnit)} × ${rec.suggestedReps}`
                  : rec.suggestedWeightKg != null
                    ? formatWeight(rec.suggestedWeightKg, exUnit)
                    : rec.suggestedReps != null
                      ? `${rec.suggestedReps} reps`
                      : null;

              const uncompletedWorking = ex.sets.filter(
                (s) => !s.isCompleted && s.setType !== "warmup",
              );
              const canApply =
                uncompletedWorking.length > 0 &&
                (rec.suggestedWeightKg != null || rec.suggestedReps != null);

              return (
                <div
                  className={`mt-2.5 rounded-xl border px-3 py-2.5 text-xs ${st.wrap}`}
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span
                          className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold ${st.pill}`}
                        >
                          <Sparkles className="h-2.5 w-2.5" />
                          {rec.headline}
                        </span>
                        <span className="rounded-full bg-black/5 px-2 py-0.5 font-mono text-[10px] font-semibold text-slate-600 dark:bg-white/10 dark:text-slate-300">
                          Readiness {rec.readinessScore}%
                        </span>
                        {rec.restDaysExercise != null && (
                          <span className="text-[10px] text-slate-500 dark:text-slate-400">
                            {rec.restDaysExercise < 1
                              ? `${Math.round(rec.restDaysExercise * 24)}h rest`
                              : `${rec.restDaysExercise}d rest`}
                            {rec.primaryMuscleName
                              ? ` · ${rec.primaryMuscleName} ${rec.primaryMuscleRecoveryPct}%`
                              : ""}
                          </span>
                        )}
                      </div>
                      <p className="mt-1 text-[11px] leading-relaxed text-slate-600 dark:text-slate-300">
                        {rec.reason}
                      </p>
                    </div>

                    <div className="flex shrink-0 items-center gap-1.5">
                      {suggestionLabel && canApply && (
                        <button
                          type="button"
                          onClick={async () => {
                            for (const s of uncompletedWorking) {
                              await ipc.upsertWorkoutSet({
                                setId: s.id,
                                setType: s.setType,
                                weightKg:
                                  ex.exerciseType === "bodyweight_reps"
                                    ? null
                                    : (rec.suggestedWeightKg ?? s.weightKg),
                                reps: rec.suggestedReps ?? s.reps,
                                durationSeconds: s.durationSeconds,
                                distanceMeters: s.distanceMeters,
                                rpe: s.rpe,
                                isCompleted: s.isCompleted,
                              });
                            }
                            queryClient.invalidateQueries({ queryKey: ["activeWorkout"] });
                            setAppliedOverloadId(ex.id);
                            window.setTimeout(() => {
                              setAppliedOverloadId((curr) =>
                                curr === ex.id ? null : curr,
                              );
                            }, 1800);
                          }}
                          title="Fill all uncompleted working sets with this overload suggestion"
                          className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-[11px] font-semibold shadow-xs transition ${st.btn}`}
                        >
                          {appliedOverloadId === ex.id
                            ? "Applied!"
                            : `Apply ${suggestionLabel}`}
                        </button>
                      )}
                      {suggestionLabel && !canApply && (
                        <span className="rounded-lg bg-black/5 px-2 py-1 font-mono text-[11px] font-bold text-slate-700 dark:bg-white/10 dark:text-slate-200">
                          Target: {suggestionLabel}
                        </span>
                      )}
                      <button
                        type="button"
                        onClick={() =>
                          setDismissedOverloadIds((prev) => ({
                            ...prev,
                            [ex.id]: true,
                          }))
                        }
                        title="Hide coach tip for this session"
                        className="rounded p-1 text-slate-400 hover:bg-black/5 hover:text-slate-600 dark:hover:bg-white/10 dark:hover:text-slate-200"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </div>
                  </div>
                </div>
              );
            })()}

            {/* Progressive Overload Target Bar */}
            {(() => {
              const workingSets = ex.sets.filter((s) => s.setType !== "warmup");
              const targetedSets = workingSets.filter(
                (s) => s.targetRepsMin != null || s.targetRepsMax != null,
              );
              const firstTarget = targetedSets[0];
              const targetRangeLabel = firstTarget
                ? firstTarget.targetRepsMin != null &&
                  firstTarget.targetRepsMax != null &&
                  firstTarget.targetRepsMin !== firstTarget.targetRepsMax
                  ? `${firstTarget.targetRepsMin}–${firstTarget.targetRepsMax} reps`
                  : `${firstTarget.targetRepsMax ?? firstTarget.targetRepsMin} reps`
                : null;
              const ceilingSets = workingSets.filter((s) => s.targetRepsMax != null);
              const readyToProgress =
                ceilingSets.length > 0 &&
                ceilingSets.every(
                  (s) =>
                    s.isCompleted &&
                    s.reps != null &&
                    s.targetRepsMax != null &&
                    s.reps >= s.targetRepsMax,
                );
              const nextBump = exUnit === "lb" ? "+5 lb" : "+2.5 kg";

              if (
                !lastTopGhost &&
                !ex.bestWeightKg &&
                !ex.bestE1rmKg &&
                !targetRangeLabel
              ) {
                return null;
              }

              return (
                <div className="mt-2 flex flex-wrap items-center gap-2 text-[11px] text-slate-500">
                  {targetRangeLabel && (
                    <span className="rounded-md bg-violet-500/10 px-2 py-0.5 font-medium text-violet-500 dark:text-violet-400">
                      Target: <strong>{targetRangeLabel}</strong>
                    </span>
                  )}
                  {readyToProgress && (
                    <span className="rounded-md bg-emerald-500/15 px-2 py-0.5 font-semibold text-emerald-600 dark:text-emerald-400">
                      ↑ Rep ceiling hit — try {nextBump} next time
                    </span>
                  )}
                  {lastTopGhost && (
                    <span className="rounded-md bg-slate-100 px-2 py-0.5 dark:bg-[#0B0E14]">
                      Last Top:{" "}
                      <strong className="text-slate-700 dark:text-slate-200">
                        {formatWeight(lastTopGhost.weightKg, exUnit)} × {lastTopGhost.reps}
                      </strong>
                    </span>
                  )}
                  {ex.bestWeightKg !== null && ex.bestWeightKg > 0 && (
                    <span className="inline-flex items-center gap-1 rounded-md bg-amber-500/10 px-2 py-0.5 text-amber-600 dark:text-amber-400">
                      <Trophy className="h-3 w-3" />
                      PR: <strong>{formatWeight(ex.bestWeightKg, exUnit)}</strong>
                    </span>
                  )}
                  {ex.bestE1rmKg !== null && ex.bestE1rmKg > 0 && (
                    <span className="rounded-md bg-blue-500/10 px-2 py-0.5 text-blue-600 dark:text-blue-400">
                      Best e1RM: <strong>{formatWeight(ex.bestE1rmKg, exUnit)}</strong>
                    </span>
                  )}
                </div>
              );
            })()}

            {(() => {
              const pinnedVal = settings?.pinnedExerciseNotes?.[ex.exerciseId] ?? "";
              const showPinned = openPinnedIds[ex.id] ?? Boolean(pinnedVal);
              if (!showPinned) return null;
              return (
                <div className="mt-2.5 flex items-center gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 px-2.5 py-1.5">
                  <Pin className="h-3.5 w-3.5 shrink-0 text-amber-500" />
                  <input
                    type="text"
                    key={`pinned-${ex.exerciseId}-${pinnedVal}`}
                    defaultValue={pinnedVal}
                    placeholder="Pinned note (e.g. seat #3, pulley pin #5 — stays for every workout)..."
                    onBlur={(e) => {
                      if (!settings) return;
                      const next = e.target.value.trim();
                      if (next === pinnedVal) return;
                      const nextMap = { ...(settings.pinnedExerciseNotes ?? {}) };
                      if (next) {
                        nextMap[ex.exerciseId] = next;
                      } else {
                        delete nextMap[ex.exerciseId];
                      }
                      void saveSettings({
                        ...settings,
                        pinnedExerciseNotes: nextMap,
                      }).then(() => {
                        useSyncStore.getState().scheduleSync(queryClient);
                      });
                    }}
                    className="w-full bg-transparent text-xs text-amber-900 placeholder:text-amber-600/70 focus:outline-none dark:text-amber-200 dark:placeholder:text-amber-400/60"
                  />
                  {pinnedVal && (
                    <button
                      type="button"
                      title="Unpin note"
                      onClick={() => {
                        if (!settings) return;
                        const nextMap = { ...(settings.pinnedExerciseNotes ?? {}) };
                        delete nextMap[ex.exerciseId];
                        setOpenPinnedIds((prev) => ({ ...prev, [ex.id]: false }));
                        void saveSettings({
                          ...settings,
                          pinnedExerciseNotes: nextMap,
                        }).then(() => {
                          useSyncStore.getState().scheduleSync(queryClient);
                        });
                      }}
                      className="rounded p-0.5 text-amber-500/70 hover:text-amber-500"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  )}
                </div>
              );
            })()}

            {showNotes && (
              <input
                type="text"
                key={`notes-${ex.id}-${ex.notes ?? ""}`}
                defaultValue={ex.notes ?? ""}
                placeholder="Exercise note (e.g. bench notch 3, 2s pause at bottom)..."
                onBlur={(e) => {
                  const nextNotes = e.target.value.trim() || null;
                  if (nextNotes !== (ex.notes ?? null)) {
                    updateExMut.mutate({
                      workoutId: active.id,
                      workoutExerciseId: ex.id,
                      restSeconds: ex.restSeconds,
                      notes: nextNotes,
                    });
                  }
                }}
                className="mt-2 w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs text-slate-700 placeholder:text-slate-400 focus:border-blue-500 focus:outline-none dark:border-slate-700/80 dark:bg-[#0B0E14] dark:text-slate-300"
              />
            )}

            {/* Set Table Header */}
            <div className="mt-3 grid grid-cols-12 gap-1 px-0.5 text-[10px] font-medium uppercase text-slate-500 sm:gap-2 sm:px-1 sm:text-[11px]">
              <div className="col-span-1 text-center">Set</div>
              <div className="col-span-2 sm:col-span-3">Prev</div>
              {ex.exerciseType === "bodyweight_reps" ? (
                <div className="col-span-5 sm:col-span-4">Reps</div>
              ) : ex.exerciseType === "duration" ? (
                <div className="col-span-5 sm:col-span-4">Time (s / m:s)</div>
              ) : ex.exerciseType === "distance_duration" ? (
                <>
                  <div className="col-span-3 sm:col-span-2">{distanceUnit.toUpperCase()}</div>
                  <div className="col-span-2">Time</div>
                </>
              ) : (
                <>
                  <div className="col-span-3 sm:col-span-2">
                    {ex.exerciseType === "bodyweight_weighted"
                      ? `+${exUnit.toUpperCase()}`
                      : ex.exerciseType === "bodyweight_assisted"
                        ? `-${exUnit.toUpperCase()}`
                        : exUnit.toUpperCase()}
                  </div>
                  <div className="col-span-2">Reps</div>
                </>
              )}
              {showRpe && <div className="col-span-2">RPE</div>}
              <div className={`${showRpe ? "col-span-2" : "col-span-4"} text-right`}>
                Done
              </div>
            </div>

            {/* Sets */}
            <div className="mt-1.5 space-y-1.5">
              {ex.sets.map((setRow) => (
                <SetRowEditor
                  key={setRow.id}
                  setRow={setRow}
                  exerciseType={ex.exerciseType}
                  unit={exUnit}
                  distanceUnit={distanceUnit}
                  showRpe={showRpe}
                  bestWeightKg={ex.bestWeightKg}
                  bestE1rmKg={ex.bestE1rmKg}
                  restSec={
                    ex.restSeconds ?? settings?.logger.defaultRestSeconds ?? 90
                  }
                  autoStartRest={
                    (settings?.logger.autoStartRestTimer ?? true) &&
                    !(ex.supersetId && active.exercises[idx + 1]?.supersetId === ex.supersetId)
                  }
                  exerciseName={ex.exerciseName}
                  onDelete={() =>
                    deleteSetMut.mutate({
                      workoutId: active.id,
                      workoutExerciseId: ex.id,
                      setId: setRow.id,
                    })
                  }
                  onSaved={(updated) => {
                    queryClient.setQueryData<WorkoutDetail | null>(
                      ["activeWorkout"],
                      (prev) => {
                        if (!prev) return prev;
                        return {
                          ...prev,
                          exercises: prev.exercises.map((e) =>
                            e.id === ex.id
                              ? {
                                  ...e,
                                  sets: e.sets.map((s) =>
                                    s.id === updated.id
                                      ? {
                                          ...updated,
                                          previous: s.previous,
                                          targetRepsMin: s.targetRepsMin,
                                          targetRepsMax: s.targetRepsMax,
                                        }
                                      : s,
                                  ),
                                }
                              : e,
                          ),
                        };
                      },
                    );
                  }}
                />
              ))}
            </div>

            <div className="mt-3 flex items-center gap-2">
              <button
                type="button"
                onClick={() =>
                  addSetMut.mutate({ workoutId: active.id, workoutExerciseId: ex.id })
                }
                className="flex-1 rounded-lg border border-dashed border-slate-300 py-2.5 text-xs font-medium text-slate-500 transition hover:border-blue-500 hover:text-blue-500 md:py-1.5 dark:border-slate-700"
              >
                + Add Set
              </button>
              {ex.sets.some((s) => !s.isCompleted && s.previous) && (
                <button
                  type="button"
                  onClick={async () => {
                    const targets = ex.sets.filter((s) => !s.isCompleted && s.previous);
                    for (const s of targets) {
                      if (!s.previous) continue;
                      await ipc.upsertWorkoutSet({
                        setId: s.id,
                        setType: s.setType,
                        weightKg: s.previous.weightKg,
                        reps: s.previous.reps,
                        durationSeconds: s.previous.durationSeconds,
                        distanceMeters: s.previous.distanceMeters,
                        rpe: s.rpe,
                        isCompleted: s.isCompleted,
                      });
                    }
                    queryClient.invalidateQueries({ queryKey: ["activeWorkout"] });
                  }}
                  title="Fill all uncompleted sets from your previous session"
                  className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2.5 text-xs font-medium text-slate-600 transition hover:border-blue-500/50 hover:text-blue-500 md:py-1.5 dark:border-slate-700 dark:bg-[#0B0E14] dark:text-slate-300"
                >
                  <CopyCheck className="h-3.5 w-3.5" />
                  Fill Prev
                </button>
              )}
            </div>
              </>
            )}
          </div>
          );
        });
        })()}

        <button
          onClick={() => setShowPicker(true)}
          className="inline-flex w-full items-center justify-center gap-2 rounded-xl border border-dashed border-blue-500/50 bg-blue-500/5 py-3.5 text-sm font-medium text-blue-600 transition hover:bg-blue-500/10 dark:text-blue-400"
        >
          <Plus className="h-4 w-4" />
          Add Exercise
        </button>
      </div>

      {showPicker && (
        <ExercisePickerModal
          onSelect={(ex: Exercise) =>
            addExMut.mutate({ workoutId: active.id, exerciseId: ex.id })
          }
          onClose={() => setShowPicker(false)}
        />
      )}

      {swappingExerciseId && (
        <ExercisePickerModal
          title="Swap Exercise"
          onSelect={(ex: Exercise) =>
            swapExMut.mutate({
              workoutId: active.id,
              workoutExerciseId: swappingExerciseId,
              newExerciseId: ex.id,
            })
          }
          onClose={() => setSwappingExerciseId(null)}
        />
      )}

      {showPlateCalc && (
        <PlateCalcModal
          initialWeight={plateCalcWeight}
          onClose={() => setShowPlateCalc(false)}
        />
      )}

      {warmupTarget && (
        <WarmupGeneratorModal
          target={warmupTarget}
          isPending={prependWarmupMut.isPending}
          onClose={() => setWarmupTarget(null)}
          onInsert={(sets) =>
            prependWarmupMut.mutate({
              workoutId: active.id,
              workoutExerciseId: warmupTarget.workoutExerciseId,
              sets,
            })
          }
        />
      )}

      {formPreview && (
        <ExerciseFormModal
          exercise={formPreview}
          onClose={() => setFormPreview(null)}
        />
      )}

      {historyTarget && (
        <ExerciseHistoryModal
          target={historyTarget}
          distanceUnit={distanceUnit}
          onLoadPlateCalc={(w) => {
            setHistoryTarget(null);
            setPlateCalcWeight(w);
            setShowPlateCalc(true);
          }}
          onClose={() => setHistoryTarget(null)}
        />
      )}

      {showDiscardConfirm && (
        <ConfirmDialog
          title="Discard Active Workout?"
          description={`Discard "${active.title}" and all sets logged during this session? This cannot be undone.`}
          confirmLabel="Discard Session"
          isPending={discardMut.isPending}
          onCancel={() => setShowDiscardConfirm(false)}
          onConfirm={() => discardMut.mutate(active.id)}
        />
      )}

      {showFinishModal && (
        <FinishWorkoutModal
          workout={active}
          onClose={() => setShowFinishModal(false)}
          onFinished={(summary) => {
            timer.stop();
            setShowFinishModal(false);
            setFinishSummary(summary);
            queryClient.setQueryData(["activeWorkout"], null);
            void useSyncStore.getState().syncInBackground(queryClient);
          }}
        />
      )}
    </div>
  );
}

function formatGhostLabel(
  previous: GhostSet | null,
  exerciseType: ExerciseType,
  unit: "kg" | "lb",
  distanceUnit: "km" | "mi",
): string | null {
  if (!previous) return null;
  if (exerciseType === "duration") {
    return previous.durationSeconds !== null
      ? formatDuration(previous.durationSeconds)
      : null;
  }
  if (exerciseType === "distance_duration") {
    const parts: string[] = [];
    if (previous.distanceMeters !== null) {
      parts.push(formatDistance(previous.distanceMeters, distanceUnit));
    }
    if (previous.durationSeconds !== null) {
      parts.push(formatDuration(previous.durationSeconds));
    }
    return parts.length > 0 ? parts.join(" · ") : null;
  }
  if (exerciseType === "bodyweight_reps") {
    return previous.reps !== null ? `${previous.reps} reps` : null;
  }
  if (exerciseType === "bodyweight_weighted") {
    if (previous.weightKg !== null && previous.weightKg > 0) {
      return `+${formatWeight(previous.weightKg, unit)} × ${previous.reps ?? "—"}`;
    }
    return previous.reps !== null ? `BW × ${previous.reps}` : null;
  }
  if (exerciseType === "bodyweight_assisted") {
    if (previous.weightKg !== null && previous.weightKg > 0) {
      return `-${formatWeight(previous.weightKg, unit)} × ${previous.reps ?? "—"}`;
    }
    return previous.reps !== null ? `BW × ${previous.reps}` : null;
  }
  if (previous.weightKg !== null) {
    return `${formatWeight(previous.weightKg, unit)} × ${previous.reps ?? "—"}`;
  }
  return previous.reps !== null ? `${previous.reps} reps` : null;
}

export function SetRowEditor({
  setRow,
  exerciseType,
  unit,
  distanceUnit,
  showRpe,
  bestWeightKg,
  bestE1rmKg,
  restSec,
  autoStartRest,
  exerciseName,
  onDelete,
  onSaved,
}: {
  setRow: WorkoutSet;
  exerciseType: ExerciseType;
  unit: "kg" | "lb";
  distanceUnit: "km" | "mi";
  showRpe: boolean;
  bestWeightKg?: number | null;
  bestE1rmKg?: number | null;
  restSec: number;
  autoStartRest: boolean;
  exerciseName: string;
  onDelete: () => void;
  onSaved: (updated: WorkoutSet) => void;
}) {
  const startTimer = useTimerStore((s) => s.start);
  const [weightStr, setWeightStr] = useState(() =>
    displayWeightNumber(setRow.weightKg, unit),
  );
  const [repsStr, setRepsStr] = useState(() =>
    setRow.reps !== null ? String(setRow.reps) : "",
  );
  const [durationStr, setDurationStr] = useState(() =>
    formatDurationInput(setRow.durationSeconds),
  );
  const [distanceStr, setDistanceStr] = useState(() =>
    displayDistanceNumber(setRow.distanceMeters, distanceUnit),
  );
  const [rpeStr, setRpeStr] = useState(() =>
    setRow.rpe !== null ? String(setRow.rpe) : "",
  );
  const [saveError, setSaveError] = useState<string | null>(null);
  const [isRowFocused, setIsRowFocused] = useState(false);
  const [showRpePicker, setShowRpePicker] = useState(false);
  const [swRunning, setSwRunning] = useState(false);
  const [swStartMs, setSwStartMs] = useState<number | null>(null);
  const [swBaseSec, setSwBaseSec] = useState(0);

  useEffect(() => {
    if (!swRunning || swStartMs === null) return;
    const id = window.setInterval(() => {
      const elapsed = swBaseSec + Math.max(0, Math.floor((Date.now() - swStartMs) / 1000));
      setDurationStr(formatDurationInput(elapsed));
    }, 250);
    return () => window.clearInterval(id);
  }, [swRunning, swStartMs, swBaseSec]);

  const toggleStopwatch = () => {
    if (swRunning && swStartMs !== null) {
      const elapsed = Math.max(
        1,
        swBaseSec + Math.floor((Date.now() - swStartMs) / 1000),
      );
      const formatted = formatDurationInput(elapsed);
      setSwRunning(false);
      setSwStartMs(null);
      setSwBaseSec(0);
      setDurationStr(formatted);
      void persist({ durationStr: formatted });
    } else {
      const existing = parseDurationInput(durationStr) ?? 0;
      setSwBaseSec(existing);
      setSwStartMs(Date.now());
      setSwRunning(true);
    }
  };

  useEffect(() => {
    setWeightStr(displayWeightNumber(setRow.weightKg, unit));
  }, [setRow.weightKg, unit]);

  useEffect(() => {
    setRepsStr(setRow.reps !== null ? String(setRow.reps) : "");
  }, [setRow.reps]);

  useEffect(() => {
    setDurationStr(formatDurationInput(setRow.durationSeconds));
  }, [setRow.durationSeconds]);

  useEffect(() => {
    setDistanceStr(displayDistanceNumber(setRow.distanceMeters, distanceUnit));
  }, [setRow.distanceMeters, distanceUnit]);

  useEffect(() => {
    setRpeStr(setRow.rpe !== null ? String(setRow.rpe) : "");
  }, [setRow.rpe]);

  const persist = async (
    overrides?: Partial<{
      setType: SetType;
      weightStr: string;
      repsStr: string;
      durationStr: string;
      distanceStr: string;
      rpeStr: string;
      isCompleted: boolean;
    }>,
  ): Promise<boolean> => {
    const nextType = overrides?.setType ?? setRow.setType;
    const nextW = overrides?.weightStr ?? weightStr;
    const nextR = overrides?.repsStr ?? repsStr;
    const nextDur = overrides?.durationStr ?? durationStr;
    const nextDist = overrides?.distanceStr ?? distanceStr;
    const nextRpe = overrides?.rpeStr ?? rpeStr;
    const nextDone = overrides?.isCompleted ?? setRow.isCompleted;

    let parsedRpe: number | null = null;
    if (nextRpe.trim()) {
      const rpeNum = Number(nextRpe.trim());
      if (Number.isNaN(rpeNum) || rpeNum < 5 || rpeNum > 10) {
        setSaveError("RPE must be between 5.0 and 10.0");
        return false;
      }
      parsedRpe = rpeNum;
    }

    let parsedReps: number | null = null;
    if (nextR.trim()) {
      const repsNum = Math.round(Number(nextR.trim()));
      if (Number.isNaN(repsNum) || repsNum < 0) {
        setSaveError("Reps must be 0 or greater");
        return false;
      }
      parsedReps = repsNum;
    }

    let parsedDur: number | null = setRow.durationSeconds;
    if (exerciseType === "duration" || exerciseType === "distance_duration") {
      if (nextDur.trim()) {
        const d = parseDurationInput(nextDur);
        if (d === null) {
          setSaveError("Use seconds (e.g. 90) or m:ss (e.g. 1:30)");
          return false;
        }
        parsedDur = d;
      } else {
        parsedDur = null;
      }
    }

    let parsedDist: number | null = setRow.distanceMeters;
    if (exerciseType === "distance_duration") {
      if (nextDist.trim()) {
        const dist = parseDistanceToMeters(nextDist, distanceUnit);
        if (dist === null) {
          setSaveError("Distance must be 0 or greater");
          return false;
        }
        parsedDist = dist;
      } else {
        parsedDist = null;
      }
    }

    const parsedWeight =
      exerciseType === "bodyweight_reps" ||
      exerciseType === "duration" ||
      exerciseType === "distance_duration"
        ? null
        : parseWeightToKg(nextW, unit);

    try {
      setSaveError(null);
      const updated = await ipc.upsertWorkoutSet({
        setId: setRow.id,
        setType: nextType,
        weightKg: parsedWeight,
        reps:
          exerciseType === "duration" || exerciseType === "distance_duration"
            ? null
            : parsedReps,
        durationSeconds: parsedDur,
        distanceMeters: parsedDist,
        rpe: parsedRpe,
        isCompleted: nextDone,
      });
      onSaved(updated);
      return true;
    } catch (err) {
      setSaveError(extractErrorMessage(err, "Failed to save set"));
      return false;
    }
  };

  const cycleSetType = () => {
    const idx = SET_TYPE_CYCLE.indexOf(setRow.setType);
    const nextType = SET_TYPE_CYCLE[(idx + 1) % SET_TYPE_CYCLE.length];
    void persist({ setType: nextType });
  };

  const [justCompleted, setJustCompleted] = useState(false);

  const toggleComplete = async () => {
    const nextDone = !setRow.isCompleted;
    const ok = await persist({ isCompleted: nextDone });
    if (ok && nextDone) {
      setJustCompleted(true);
      window.setTimeout(() => setJustCompleted(false), 500);
      if (autoStartRest && restSec > 0) {
        startTimer(restSec, exerciseName);
      }
      const parsedW = parseWeightToKg(weightStr, unit);
      const parsedR = repsStr.trim() ? Number(repsStr) : null;
      const hitWeightPr =
        setRow.setType !== "warmup" &&
        bestWeightKg !== null &&
        bestWeightKg !== undefined &&
        parsedW !== null &&
        parsedW > bestWeightKg;
      if (hitWeightPr && parsedW !== null) {
        toast.pr(
          `New PR: ${exerciseName}!`,
          `${formatWeight(parsedW, unit)}${parsedR ? ` × ${parsedR} reps` : ""}`,
        );
      }
    }
  };

  const handleInputKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter") {
      e.preventDefault();
      if (!setRow.isCompleted) {
        void toggleComplete();
      } else {
        void persist();
      }
      e.currentTarget.blur();
    }
  };

  const applyGhost = () => {
    if (!setRow.previous) return;
    const w = displayWeightNumber(setRow.previous.weightKg, unit);
    const r = setRow.previous.reps !== null ? String(setRow.previous.reps) : "";
    const dur = formatDurationInput(setRow.previous.durationSeconds);
    const dist = displayDistanceNumber(setRow.previous.distanceMeters, distanceUnit);
    setWeightStr(w);
    setRepsStr(r);
    setDurationStr(dur);
    setDistanceStr(dist);
    void persist({ weightStr: w, repsStr: r, durationStr: dur, distanceStr: dist });
  };

  const bumpWeight = (delta: number) => {
    const curr = Number(weightStr) || 0;
    const next = Math.max(0, Math.round((curr + delta) * 100) / 100);
    const nextStr = String(next);
    setWeightStr(nextStr);
    void persist({ weightStr: nextStr });
  };

  const bumpReps = (delta: number) => {
    const curr = Math.round(Number(repsStr) || 0);
    const next = Math.max(0, curr + delta);
    const nextStr = String(next);
    setRepsStr(nextStr);
    void persist({ repsStr: nextStr });
  };

  const weightStep = unit === "lb" ? 5 : 2.5;
  const supportsWeightStepper =
    exerciseType === "weight_reps" ||
    exerciseType === "bodyweight_weighted" ||
    exerciseType === "bodyweight_assisted";
  const supportsRepsStepper =
    supportsWeightStepper || exerciseType === "bodyweight_reps";

  const badge = SET_TYPE_BADGE[setRow.setType];
  const ghostLabel = formatGhostLabel(setRow.previous, exerciseType, unit, distanceUnit);
  const repsPlaceholder =
    setRow.targetRepsMin != null &&
    setRow.targetRepsMax != null &&
    setRow.targetRepsMin !== setRow.targetRepsMax
      ? `${setRow.targetRepsMin}-${setRow.targetRepsMax}`
      : setRow.targetRepsMax != null
        ? String(setRow.targetRepsMax)
        : setRow.targetRepsMin != null
          ? String(setRow.targetRepsMin)
          : "0";
  const isLivePr =
    setRow.isCompleted &&
    setRow.setType !== "warmup" &&
    ((bestWeightKg !== null &&
      bestWeightKg !== undefined &&
      setRow.weightKg !== null &&
      setRow.weightKg > bestWeightKg) ||
      (bestE1rmKg !== null &&
        bestE1rmKg !== undefined &&
        setRow.e1rmKg !== null &&
        (setRow.reps ?? 0) <= 15 &&
        setRow.e1rmKg > bestE1rmKg));

  return (
    <div className="space-y-1">
      <div
        className={`grid grid-cols-12 items-center gap-1 rounded-lg px-0.5 py-1 transition sm:gap-2 sm:px-1 ${
          setRow.isCompleted ? "bg-emerald-500/10" : ""
        }`}
      >
        <div className="col-span-1 text-center">
          <button
            type="button"
            onClick={cycleSetType}
            title="Click to cycle Normal / Warm-up / Drop / Failure"
            className={`inline-flex h-8 w-7 items-center justify-center rounded text-xs font-bold md:h-6 md:w-6 ${badge.cls}`}
          >
            {badge.label || setRow.setIndex + 1}
          </button>
        </div>

        <div className="col-span-2 truncate text-[11px] text-slate-400 sm:col-span-3 sm:text-xs">
          {ghostLabel ? (
            <button
              type="button"
              onClick={applyGhost}
              title="Tap to copy previous set"
              className="max-w-full truncate hover:text-blue-400"
            >
              {ghostLabel}
            </button>
          ) : (
            <span>—</span>
          )}
        </div>

        {exerciseType === "bodyweight_reps" ? (
          <div className="col-span-5 sm:col-span-4">
            <input
              type="number"
              inputMode="numeric"
              min={0}
              value={repsStr}
              onFocus={() => setIsRowFocused(true)}
              onChange={(e) => setRepsStr(e.target.value)}
              onBlur={() => {
                setIsRowFocused(false);
                void persist();
              }}
              onKeyDown={handleInputKeyDown}
              placeholder={repsPlaceholder}
              className="w-full rounded-md border border-slate-200 bg-slate-50 px-1.5 py-2 text-base font-medium text-slate-900 focus:border-blue-500 focus:outline-none sm:px-2 md:py-1 md:text-xs dark:border-slate-700 dark:bg-[#0B0E14] dark:text-slate-100"
            />
          </div>
        ) : exerciseType === "duration" ? (
          <div className="col-span-5 flex items-center gap-1 sm:col-span-4">
            <input
              type="text"
              inputMode="decimal"
              value={durationStr}
              onChange={(e) => {
                if (swRunning) {
                  setSwRunning(false);
                  setSwStartMs(null);
                }
                setDurationStr(e.target.value);
              }}
              onBlur={() => {
                if (!swRunning) void persist();
              }}
              onKeyDown={handleInputKeyDown}
              placeholder="0:60"
              className="w-full min-w-0 rounded-md border border-slate-200 bg-slate-50 px-1.5 py-2 text-base font-medium text-slate-900 focus:border-blue-500 focus:outline-none sm:px-2 md:py-1 md:text-xs dark:border-slate-700 dark:bg-[#0B0E14] dark:text-slate-100"
            />
            <button
              type="button"
              onClick={toggleStopwatch}
              title={swRunning ? "Stop & save hold time" : "Start live stopwatch for this set"}
              className={`flex h-9 w-8 shrink-0 items-center justify-center rounded-md border transition md:h-7 md:w-7 ${
                swRunning
                  ? "animate-pulse border-rose-500/50 bg-rose-500/15 text-rose-500"
                  : "border-slate-200 bg-slate-100 text-slate-600 hover:border-blue-500 hover:text-blue-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
              }`}
            >
              {swRunning ? (
                <Square className="h-3 w-3 fill-current" />
              ) : (
                <Play className="h-3 w-3 fill-current" />
              )}
            </button>
          </div>
        ) : exerciseType === "distance_duration" ? (
          <>
            <div className="col-span-3 sm:col-span-2">
              <input
                type="number"
                inputMode="decimal"
                min={0}
                step="0.1"
                value={distanceStr}
                onChange={(e) => setDistanceStr(e.target.value)}
                onBlur={() => void persist()}
                onKeyDown={handleInputKeyDown}
                placeholder="0.0"
                className="w-full rounded-md border border-slate-200 bg-slate-50 px-1.5 py-2 text-base font-medium text-slate-900 focus:border-blue-500 focus:outline-none sm:px-2 md:py-1 md:text-xs dark:border-slate-700 dark:bg-[#0B0E14] dark:text-slate-100"
              />
            </div>
            <div className="col-span-2 flex items-center gap-1">
              <input
                type="text"
                inputMode="decimal"
                value={durationStr}
                onChange={(e) => {
                  if (swRunning) {
                    setSwRunning(false);
                    setSwStartMs(null);
                  }
                  setDurationStr(e.target.value);
                }}
                onBlur={() => {
                  if (!swRunning) void persist();
                }}
                onKeyDown={handleInputKeyDown}
                placeholder="m:ss"
                className="w-full min-w-0 rounded-md border border-slate-200 bg-slate-50 px-1.5 py-2 text-base font-medium text-slate-900 focus:border-blue-500 focus:outline-none sm:px-2 md:py-1 md:text-xs dark:border-slate-700 dark:bg-[#0B0E14] dark:text-slate-100"
              />
              <button
                type="button"
                onClick={toggleStopwatch}
                title={swRunning ? "Stop & save time" : "Start live stopwatch"}
                className={`hidden h-7 w-6 shrink-0 items-center justify-center rounded-md border transition sm:flex ${
                  swRunning
                    ? "animate-pulse border-rose-500/50 bg-rose-500/15 text-rose-500"
                    : "border-slate-200 bg-slate-100 text-slate-500 hover:text-blue-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
                }`}
              >
                {swRunning ? (
                  <Square className="h-2.5 w-2.5 fill-current" />
                ) : (
                  <Play className="h-2.5 w-2.5 fill-current" />
                )}
              </button>
            </div>
          </>
        ) : (
          <>
            <div className="col-span-3 sm:col-span-2">
              <input
                type="number"
                inputMode="decimal"
                min={0}
                step="0.5"
                value={weightStr}
                onFocus={() => setIsRowFocused(true)}
                onChange={(e) => setWeightStr(e.target.value)}
                onBlur={() => {
                  setIsRowFocused(false);
                  void persist();
                }}
                onKeyDown={handleInputKeyDown}
                placeholder="0"
                className="w-full rounded-md border border-slate-200 bg-slate-50 px-1.5 py-2 text-base font-medium text-slate-900 focus:border-blue-500 focus:outline-none sm:px-2 md:py-1 md:text-xs dark:border-slate-700 dark:bg-[#0B0E14] dark:text-slate-100"
              />
            </div>

            <div className="col-span-2">
              <input
                type="number"
                inputMode="numeric"
                min={0}
                value={repsStr}
                onFocus={() => setIsRowFocused(true)}
                onChange={(e) => setRepsStr(e.target.value)}
                onBlur={() => {
                  setIsRowFocused(false);
                  void persist();
                }}
                onKeyDown={handleInputKeyDown}
                placeholder={repsPlaceholder}
                className="w-full rounded-md border border-slate-200 bg-slate-50 px-1.5 py-2 text-base font-medium text-slate-900 focus:border-blue-500 focus:outline-none sm:px-2 md:py-1 md:text-xs dark:border-slate-700 dark:bg-[#0B0E14] dark:text-slate-100"
              />
            </div>
          </>
        )}

        {showRpe && (
          <div className="col-span-2">
            <button
              type="button"
              onClick={() => setShowRpePicker((v) => !v)}
              title="Tap to pick RPE / Reps in Reserve"
              className={`w-full rounded-md border px-1.5 py-2 text-center font-mono text-sm font-semibold transition md:py-1 md:text-xs ${
                showRpePicker
                  ? "border-blue-500 bg-blue-500/15 text-blue-500"
                  : rpeStr
                    ? Number(rpeStr) >= 9.5
                      ? "border-rose-500/40 bg-rose-500/10 text-rose-500"
                      : Number(rpeStr) >= 8
                        ? "border-amber-500/40 bg-amber-500/10 text-amber-500"
                        : "border-emerald-500/40 bg-emerald-500/10 text-emerald-500"
                    : "border-slate-200 bg-slate-50 text-slate-400 hover:border-blue-500/50 dark:border-slate-700 dark:bg-[#0B0E14]"
              }`}
            >
              {rpeStr || "—"}
            </button>
          </div>
        )}

        <div
          className={`${showRpe ? "col-span-2" : "col-span-4"} flex items-center justify-end gap-0.5 sm:gap-1.5`}
        >
          {isLivePr && (
            <span
              title="New Personal Record!"
              className="animate-pr-pop inline-flex items-center gap-0.5 rounded-full bg-amber-500/20 px-1.5 py-0.5 text-[10px] font-bold text-amber-500"
            >
              <Trophy className="h-2.5 w-2.5" />
              PR
            </span>
          )}
          <button
            type="button"
            onClick={() => void toggleComplete()}
            className={`flex h-9 w-9 items-center justify-center rounded-md transition md:h-7 md:w-7 ${
              justCompleted ? "animate-set-complete" : ""
            } ${
              setRow.isCompleted
                ? "bg-emerald-600 text-white"
                : "bg-slate-100 text-slate-400 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700"
            }`}
          >
            <Check className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={onDelete}
            className="rounded p-1 text-slate-400 hover:text-rose-500"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {showRpePicker && showRpe && (
        <div className="rounded-xl border border-blue-500/25 bg-slate-50 p-2.5 dark:bg-[#0B0E14]">
          <div className="mb-1.5 flex items-center justify-between text-[10px] font-semibold uppercase tracking-wider text-slate-500">
            <span>Select RPE (Reps in Reserve)</span>
            <div className="flex items-center gap-2">
              {rpeStr && (
                <button
                  type="button"
                  onClick={() => {
                    setRpeStr("");
                    setShowRpePicker(false);
                    void persist({ rpeStr: "" });
                  }}
                  className="text-rose-500 hover:underline"
                >
                  Clear
                </button>
              )}
              <button
                type="button"
                onClick={() => setShowRpePicker(false)}
                className="text-slate-400 hover:text-slate-200"
              >
                Close
              </button>
            </div>
          </div>
          <div className="grid grid-cols-3 gap-1.5 sm:grid-cols-5">
            {RPE_CHOICES.map((opt) => {
              const selected = Number(rpeStr) === opt.value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => {
                    const next = String(opt.value);
                    setRpeStr(next);
                    setShowRpePicker(false);
                    void persist({ rpeStr: next });
                  }}
                  className={`flex flex-col items-center rounded-lg border px-2 py-1.5 transition ${
                    selected
                      ? "border-blue-500 bg-blue-600 text-white"
                      : "border-slate-200 bg-white text-slate-800 hover:border-blue-500/60 dark:border-slate-800 dark:bg-[#131822] dark:text-slate-100"
                  }`}
                >
                  <span className="font-mono text-xs font-bold">{opt.value}</span>
                  <span
                    className={`text-[9px] ${
                      selected ? "text-blue-100" : "text-slate-400"
                    }`}
                  >
                    {opt.rir}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {isRowFocused && (supportsWeightStepper || supportsRepsStepper) && (
        <div
          onMouseDown={(e) => e.preventDefault()}
          className="flex flex-wrap items-center justify-between gap-1.5 rounded-lg border border-blue-500/20 bg-blue-500/5 px-2.5 py-1.5 text-[11px]"
        >
          <div className="flex flex-wrap items-center gap-1.5">
            {supportsWeightStepper && (
              <>
                <span className="font-medium text-slate-500">{unit.toUpperCase()}:</span>
                <button
                  type="button"
                  onClick={() => bumpWeight(-weightStep * 2)}
                  className="rounded-md border border-slate-200 bg-white px-2 py-1 font-semibold text-slate-600 active:bg-slate-200 dark:border-slate-700 dark:bg-[#0B0E14] dark:text-slate-300"
                >
                  -{weightStep * 2}
                </button>
                <button
                  type="button"
                  onClick={() => bumpWeight(-weightStep)}
                  className="rounded-md border border-slate-200 bg-white px-2 py-1 font-semibold text-slate-700 active:bg-slate-200 dark:border-slate-700 dark:bg-[#0B0E14] dark:text-slate-200"
                >
                  -{weightStep}
                </button>
                <button
                  type="button"
                  onClick={() => bumpWeight(weightStep)}
                  className="rounded-md border border-slate-200 bg-white px-2 py-1 font-semibold text-slate-700 active:bg-slate-200 dark:border-slate-700 dark:bg-[#0B0E14] dark:text-slate-200"
                >
                  +{weightStep}
                </button>
                <button
                  type="button"
                  onClick={() => bumpWeight(weightStep * 2)}
                  className="rounded-md border border-slate-200 bg-white px-2 py-1 font-semibold text-slate-600 active:bg-slate-200 dark:border-slate-700 dark:bg-[#0B0E14] dark:text-slate-300"
                >
                  +{weightStep * 2}
                </button>
              </>
            )}
            {supportsRepsStepper && (
              <>
                <span className="ml-1 font-medium text-slate-500">Reps:</span>
                <button
                  type="button"
                  onClick={() => bumpReps(-1)}
                  className="rounded-md border border-slate-200 bg-white px-2 py-1 font-semibold text-slate-700 active:bg-slate-200 dark:border-slate-700 dark:bg-[#0B0E14] dark:text-slate-200"
                >
                  -1
                </button>
                <button
                  type="button"
                  onClick={() => bumpReps(1)}
                  className="rounded-md border border-slate-200 bg-white px-2 py-1 font-semibold text-slate-700 active:bg-slate-200 dark:border-slate-700 dark:bg-[#0B0E14] dark:text-slate-200"
                >
                  +1
                </button>
              </>
            )}
          </div>
          {ghostLabel && (
            <button
              type="button"
              onClick={applyGhost}
              className="rounded-md bg-blue-600/15 px-2 py-1 font-semibold text-blue-500 hover:bg-blue-600/25"
            >
              Copy {ghostLabel}
            </button>
          )}
        </div>
      )}

      {saveError && (
        <p className="px-2 text-[11px] font-medium text-rose-500">{saveError}</p>
      )}
    </div>
  );
}

function FinishWorkoutModal({
  workout,
  onClose,
  onFinished,
}: {
  workout: WorkoutDetail;
  onClose: () => void;
  onFinished: (summary: WorkoutFinishSummary) => void;
}) {
  const settings = useSettingsStore((s) => s.settings);
  const saveSettings = useSettingsStore((s) => s.save);
  const [notes, setNotes] = useState(workout.notes ?? "");
  const [updateRoutine, setUpdateRoutine] = useState(false);
  const [selectedTags, setSelectedTags] = useState<string[]>(() =>
    workout.title.toLowerCase().includes("deload") ? ["deload"] : [],
  );

  const toggleTag = (tagId: string) => {
    setSelectedTags((prev) =>
      prev.includes(tagId) ? prev.filter((id) => id !== tagId) : [...prev, tagId],
    );
  };

  const finishMut = useMutation({
    mutationFn: async () => {
      const summary = await ipc.finishWorkout(
        workout.id,
        notes.trim() || null,
        updateRoutine,
      );
      if (settings && selectedTags.length > 0) {
        const nextTags = {
          ...(settings.workoutTags ?? {}),
          [workout.id]: selectedTags,
        };
        await saveSettings({ ...settings, workoutTags: nextTags });
      }
      return summary;
    },
    onSuccess: onFinished,
  });

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 p-0 backdrop-blur-xs sm:items-center sm:p-4">
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Finish Workout"
        className="safe-bottom-sheet max-h-[90dvh] w-full max-w-md overflow-y-auto rounded-t-2xl border border-slate-200 bg-white p-5 shadow-2xl sm:rounded-2xl sm:p-6 dark:border-slate-800 dark:bg-[#131822]"
      >
        <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
          Finish Workout?
        </h2>
        <p className="mt-1 text-xs text-slate-500">
          Completed working sets will be saved to your history and checked for Personal Records.
        </p>

        <div className="mt-4">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
            Session Readiness &amp; Tags
          </div>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {READINESS_TAGS.map((tag) => {
              const active = selectedTags.includes(tag.id);
              return (
                <button
                  key={tag.id}
                  type="button"
                  onClick={() => toggleTag(tag.id)}
                  className={`rounded-full border px-2.5 py-1 text-xs font-medium transition ${tagChipClasses(tag.tone, active)}`}
                >
                  {tag.emoji} {tag.label}
                </button>
              );
            })}
          </div>
        </div>

        <textarea
          rows={3}
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          placeholder="How did this session feel? (optional notes)"
          className="mt-4 w-full rounded-lg border border-slate-200 bg-slate-50 p-2.5 text-sm text-slate-900 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-[#0B0E14] dark:text-slate-100"
        />

        {workout.routineId && (
          <label className="mt-3 flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
            <input
              type="checkbox"
              checked={updateRoutine}
              onChange={(e) => setUpdateRoutine(e.target.checked)}
              className="rounded border-slate-300"
            />
            Update original routine with today's exercises & sets
          </label>
        )}

        <div className="mt-5 flex justify-end gap-2">
          <button
            onClick={onClose}
            className="rounded-lg border border-slate-200 px-3.5 py-2 text-sm font-medium text-slate-600 dark:border-slate-700 dark:text-slate-300"
          >
            Keep Lifting
          </button>
          <button
            onClick={() => finishMut.mutate()}
            disabled={finishMut.isPending}
            className="rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-500 disabled:opacity-50"
          >
            {finishMut.isPending ? "Saving..." : "Complete Workout"}
          </button>
        </div>
      </div>
    </div>
  );
}

function FinishCelebration({
  summary,
  unit,
  distanceUnit,
  onClose,
}: {
  summary: WorkoutFinishSummary;
  unit: "kg" | "lb";
  distanceUnit: "km" | "mi";
  onClose: () => void;
}) {
  const { workout, achievedPrs } = summary;
  const [sharing, setSharing] = useState(false);
  const [copiedLog, setCopiedLog] = useState(false);
  const [shareNote, setShareNote] = useState<string | null>(null);

  const handleCopyLog = async () => {
    const text = buildWorkoutTextSummary(workout, unit, distanceUnit, achievedPrs);
    try {
      await navigator.clipboard.writeText(text);
      setCopiedLog(true);
      toast.success("Workout summary copied to clipboard");
      window.setTimeout(() => setCopiedLog(false), 1800);
    } catch {
      toast.error("Could not access clipboard");
    }
  };

  const handleShare = async () => {
    setSharing(true);
    setShareNote(null);
    try {
      const mode = await shareOrDownloadWorkoutCard({
        workout,
        achievedPrs,
        weightUnit: unit,
        distanceUnit,
      });
      setShareNote(
        mode === "shared"
          ? "Summary card ready in Share Sheet."
          : "Summary PNG downloaded.",
      );
    } catch {
      setShareNote("Could not generate summary card.");
    } finally {
      setSharing(false);
    }
  };

  return (
    <div className="mx-auto max-w-lg rounded-2xl border border-slate-200 bg-white p-8 text-center shadow-lg dark:border-slate-800 dark:bg-[#131822]">
      <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-emerald-500/15 text-emerald-500">
        <Trophy className="h-6 w-6" />
      </div>
      <h2 className="mt-4 text-xl font-bold text-slate-900 dark:text-slate-100">
        {workout.title} Complete!
      </h2>
      {(() => {
        const cmp = formatTonnageComparison(workout.totalVolumeKg);
        return cmp ? (
          <p className="mt-1.5 inline-flex items-center gap-1 rounded-full bg-blue-500/10 px-3 py-0.5 text-xs font-medium text-blue-500">
            🏋️ {cmp}
          </p>
        ) : null;
      })()}

      <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-4">
        <div className="rounded-xl bg-slate-50 p-3 dark:bg-[#0B0E14]">
          <div className="text-base font-bold">
            {formatDuration(workout.durationSeconds ?? 0)}
          </div>
          <div className="text-[11px] text-slate-500">Duration</div>
        </div>
        <div className="rounded-xl bg-slate-50 p-3 dark:bg-[#0B0E14]">
          <div className="text-base font-bold">
            {formatVolume(workout.totalVolumeKg, unit)}
          </div>
          <div className="text-[11px] text-slate-500">Volume</div>
        </div>
        <div className="rounded-xl bg-slate-50 p-3 dark:bg-[#0B0E14]">
          <div className="text-base font-bold">{workout.totalWorkingSets}</div>
          <div className="text-[11px] text-slate-500">Working Sets</div>
        </div>
        <div className="rounded-xl bg-slate-50 p-3 dark:bg-[#0B0E14]">
          <div className="text-base font-bold">
            {(workout.durationSeconds ?? 0) >= 60 && workout.totalVolumeKg > 0
              ? `${formatVolume(workout.totalVolumeKg / ((workout.durationSeconds ?? 60) / 60), unit)}/m`
              : `${workout.totalReps} reps`}
          </div>
          <div className="text-[11px] text-slate-500">
            {(workout.durationSeconds ?? 0) >= 60 && workout.totalVolumeKg > 0
              ? "Density"
              : "Total Reps"}
          </div>
        </div>
      </div>

      {achievedPrs.length > 0 && (
        <div className="mt-5 rounded-xl border border-amber-500/30 bg-amber-500/10 p-4 text-left">
          <div className="text-xs font-semibold uppercase tracking-wider text-amber-500">
            New Personal Records ({achievedPrs.length})
          </div>
          <ul className="mt-2 space-y-1.5 text-xs text-slate-700 dark:text-slate-200">
            {achievedPrs.map((pr) => (
              <li key={pr.id} className="flex items-center justify-between">
                <span className="font-medium">{pr.exerciseName}</span>
                <span className="text-amber-500">
                  {pr.recordType.replace(/_/g, " ")}:{" "}
                  {pr.recordType === "max_reps"
                    ? `${pr.value} reps`
                    : formatWeight(pr.value, unit)}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {shareNote && (
        <p className="mt-3 text-xs font-medium text-emerald-500">{shareNote}</p>
      )}

      <div className="mt-6 flex flex-col gap-2 sm:flex-row">
        <button
          type="button"
          onClick={() => void handleCopyLog()}
          className="inline-flex flex-1 items-center justify-center gap-2 rounded-lg border border-slate-200 bg-slate-50 py-2.5 text-sm font-semibold text-slate-800 transition hover:border-emerald-500/60 hover:text-emerald-500 dark:border-slate-700 dark:bg-[#0B0E14] dark:text-slate-100"
        >
          {copiedLog ? (
            <Check className="h-4 w-4 text-emerald-500" />
          ) : (
            <Copy className="h-4 w-4" />
          )}
          {copiedLog ? "Copied!" : "Copy Log"}
        </button>
        <button
          type="button"
          onClick={handleShare}
          disabled={sharing}
          className="inline-flex flex-1 items-center justify-center gap-2 rounded-lg border border-slate-200 bg-slate-50 py-2.5 text-sm font-semibold text-slate-800 transition hover:border-blue-500/60 hover:text-blue-500 disabled:opacity-50 dark:border-slate-700 dark:bg-[#0B0E14] dark:text-slate-100"
        >
          <Share2 className="h-4 w-4" />
          {sharing ? "Rendering..." : "Share Card"}
        </button>
        <button
          onClick={onClose}
          className="flex-1 rounded-lg bg-blue-600 py-2.5 text-sm font-semibold text-white hover:bg-blue-500"
        >
          Done
        </button>
      </div>
    </div>
  );
}

function WarmupGeneratorModal({
  target,
  isPending,
  onClose,
  onInsert,
}: {
  target: {
    workoutExerciseId: string;
    exerciseName: string;
    unit: "kg" | "lb";
    isBarbell: boolean;
    initialWorkingWeight: number;
  };
  isPending: boolean;
  onClose: () => void;
  onInsert: (sets: { weightKg: number; reps: number }[]) => void;
}) {
  const settings = useSettingsStore((s) => s.settings);
  const [workingStr, setWorkingStr] = useState(String(target.initialWorkingWeight));

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const barWeight =
    target.unit === "lb"
      ? (settings?.plateCalculator.barWeightLb ?? 45)
      : (settings?.plateCalculator.barWeightKg ?? 20);
  const plates =
    target.unit === "lb"
      ? (settings?.plateCalculator.availablePlatesLb ?? [45, 35, 25, 10, 5, 2.5])
      : (settings?.plateCalculator.availablePlatesKg ?? [25, 20, 15, 10, 5, 2.5, 1.25]);
  const smallestPlate = plates.length > 0 ? Math.min(...plates) : target.unit === "lb" ? 2.5 : 1.25;
  const increment = target.isBarbell ? smallestPlate * 2 : target.unit === "lb" ? 5 : 2.5;

  const workingWeight = Number(workingStr) || 0;
  const steps = useMemo(
    () => generateWarmupRamp(workingWeight, barWeight, increment, target.isBarbell),
    [workingWeight, barWeight, increment, target.isBarbell],
  );

  const handleInsert = () => {
    if (steps.length === 0) return;
    onInsert(
      steps.map((s) => ({
        weightKg: target.unit === "lb" ? lbToKg(s.weight) : s.weight,
        reps: s.reps,
      })),
    );
  };

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 p-0 backdrop-blur-xs sm:items-center sm:p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label="Warm-Up Ramp Generator"
        className="safe-bottom-sheet max-h-[90dvh] w-full max-w-md overflow-y-auto rounded-t-2xl border border-slate-200 bg-white p-5 shadow-2xl sm:rounded-2xl sm:p-6 dark:border-slate-800 dark:bg-[#131822]"
      >
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Flame className="h-4 w-4 text-amber-500" />
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Warm-Up Ramp Generator
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <p className="mt-1 text-xs text-slate-500">{target.exerciseName}</p>

        <div className="mt-4">
          <label className="block text-xs font-medium text-slate-500">
            Target Working Weight ({target.unit})
          </label>
          <input
            type="number"
            inputMode="decimal"
            min={0}
            step={increment}
            autoFocus
            value={workingStr}
            onChange={(e) => setWorkingStr(e.target.value)}
            className="mt-1.5 w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-lg font-semibold text-slate-900 focus:border-amber-500 focus:outline-none dark:border-slate-700 dark:bg-[#0B0E14] dark:text-slate-100"
          />
        </div>

        <div className="mt-4 space-y-1.5">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
            Generated Warm-Up Sets ({steps.length})
          </div>
          {steps.length === 0 ? (
            <p className="rounded-lg border border-dashed border-slate-200 p-3 text-xs text-slate-500 dark:border-slate-800">
              Enter a working weight above {barWeight} {target.unit} to generate a ramp.
            </p>
          ) : (
            <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200 bg-slate-50 px-3 dark:divide-slate-800 dark:border-slate-800 dark:bg-[#0B0E14]">
              {steps.map((s, idx) => (
                <li
                  key={idx}
                  className="flex items-center justify-between py-2 text-xs"
                >
                  <span className="inline-flex items-center gap-2">
                    <span className="inline-flex h-5 w-5 items-center justify-center rounded bg-amber-500/15 text-[10px] font-bold text-amber-500">
                      W
                    </span>
                    <span className="font-semibold text-slate-900 dark:text-slate-100">
                      {s.weight} {target.unit} × {s.reps} reps
                    </span>
                  </span>
                  <span className="text-slate-500">{s.pct}%</span>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="mt-5 flex justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-slate-200 px-3.5 py-2 text-xs font-medium text-slate-600 dark:border-slate-700 dark:text-slate-300"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={steps.length === 0 || isPending}
            onClick={handleInsert}
            className="rounded-lg bg-amber-600 px-4 py-2 text-xs font-semibold text-white hover:bg-amber-500 disabled:opacity-40"
          >
            {isPending ? "Inserting..." : `Insert ${steps.length} Warm-Up Sets`}
          </button>
        </div>
      </div>
    </div>
  );
}
