import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowDown,
  ArrowUp,
  Calculator,
  Check,
  Clock,
  Info,
  Link2,
  Play,
  Plus,
  Timer,
  Trash2,
  Trophy,
  X,
} from "lucide-react";
import {
  Exercise,
  ipc,
  SetType,
  WorkoutDetail,
  WorkoutFinishSummary,
  WorkoutSet,
} from "../../lib/ipc";
import {
  displayWeightNumber,
  formatDuration,
  formatVolume,
  formatWeight,
  parseWeightToKg,
} from "../../lib/units";
import { useSettingsStore } from "../../stores/useSettingsStore";
import { useTimerStore } from "../../stores/useTimerStore";
import { ExercisePickerModal } from "../../components/ui/ExercisePickerModal";
import {
  ExerciseFormModal,
  ExerciseFormTarget,
  ExerciseThumb,
} from "../../components/ui/ExerciseFormModal";
import { PlateCalcModal } from "../../components/ui/PlateCalcModal";

const SET_TYPE_CYCLE: SetType[] = ["normal", "warmup", "dropset", "failure"];

const SET_TYPE_BADGE: Record<SetType, { label: string; cls: string }> = {
  normal: { label: "", cls: "text-slate-500 dark:text-slate-400" },
  warmup: { label: "W", cls: "bg-amber-500/15 text-amber-500" },
  dropset: { label: "D", cls: "bg-violet-500/15 text-violet-400" },
  failure: { label: "F", cls: "bg-rose-500/15 text-rose-400" },
};

export function LoggerView() {
  const queryClient = useQueryClient();
  const settings = useSettingsStore((s) => s.settings);
  const unit = settings?.units.weight ?? "kg";
  const showRpe = settings?.logger.showRpeColumn ?? true;

  const timer = useTimerStore();
  const [showPicker, setShowPicker] = useState(false);
  const [showPlateCalc, setShowPlateCalc] = useState(false);
  const [showFinishModal, setShowFinishModal] = useState(false);
  const [formPreview, setFormPreview] = useState<ExerciseFormTarget | null>(null);
  const [finishSummary, setFinishSummary] = useState<WorkoutFinishSummary | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());

  const activeQuery = useQuery({
    queryKey: ["activeWorkout"],
    queryFn: ipc.getActiveWorkout,
  });

  const historyQuery = useQuery({
    queryKey: ["workoutHistory"],
    queryFn: () => ipc.listWorkouts(30),
  });

  const routinesQuery = useQuery({
    queryKey: ["routines"],
    queryFn: ipc.listRoutineTree,
  });

  useEffect(() => {
    if (!activeQuery.data) return;
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [activeQuery.data]);

  const invalidateAll = () => {
    queryClient.invalidateQueries({ queryKey: ["activeWorkout"] });
    queryClient.invalidateQueries({ queryKey: ["workoutHistory"] });
    queryClient.invalidateQueries({ queryKey: ["bootstrap"] });
  };

  const startMut = useMutation({
    mutationFn: (routineId?: string) => ipc.startWorkout(routineId ?? null, null),
    onSuccess: (data) => {
      queryClient.setQueryData(["activeWorkout"], data);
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
      queryClient.setQueryData(["activeWorkout"], null);
    },
  });

  const deleteHistoryMut = useMutation({
    mutationFn: ipc.deleteWorkout,
    onSuccess: invalidateAll,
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

        {/* Recent History */}
        <section>
          <h2 className="mb-3 text-xs font-semibold uppercase tracking-wider text-slate-500">
            Recent Workouts
          </h2>
          {(historyQuery.data ?? []).length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-300 p-10 text-center text-sm text-slate-500 dark:border-slate-800">
              No completed workouts yet. Hit <strong>Start Empty Workout</strong> above to log your first session!
            </div>
          ) : (
            <div className="space-y-3">
              {(historyQuery.data ?? []).map((item) => (
                <div
                  key={item.id}
                  className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800/80 dark:bg-[#131822]"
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
                      </div>
                    </div>
                    <button
                      onClick={() => deleteHistoryMut.mutate(item.id)}
                      title="Delete workout"
                      className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-500/10 hover:text-rose-500"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>

                  {item.exercises.length > 0 && (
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
                  )}
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    );
  }

  // ============================================================
  // ACTIVE WORKOUT SESSION
  // ============================================================
  return (
    <div className="mx-auto max-w-4xl space-y-5 pb-16">
      {/* Top Sticky Header */}
      <div className="sticky top-0 z-20 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white/95 p-4 shadow-sm backdrop-blur-sm dark:border-slate-800 dark:bg-[#131822]/95">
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
            className="w-full bg-transparent text-lg font-bold text-slate-900 focus:outline-none dark:text-slate-100"
          />
          <div className="mt-1 flex flex-wrap items-center gap-4 text-xs text-slate-500">
            <span className="inline-flex items-center gap-1 font-medium text-blue-500">
              <Clock className="h-3.5 w-3.5" />
              {formatDuration(elapsedSeconds)}
            </span>
            <span>Volume: {formatVolume(liveStats.volumeKg, unit)}</span>
            <span>Sets: {liveStats.workingSets}</span>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={() => setShowPlateCalc(true)}
            title="Barbell Plate Calculator"
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-2.5 py-2 text-xs font-medium text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
          >
            <Calculator className="h-4 w-4" />
            Plates
          </button>
          <button
            onClick={() => discardMut.mutate(active.id)}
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

      {/* Live Rest Timer Banner */}
      {timer.isRunning && (
        <div className="flex items-center justify-between rounded-xl border border-blue-500/30 bg-blue-600/10 px-4 py-3">
          <div className="flex items-center gap-3">
            <Timer className="h-5 w-5 text-blue-500" />
            <div>
              <div className="text-sm font-bold text-blue-600 dark:text-blue-400">
                Rest: {formatDuration(timer.remainingSeconds)}
              </div>
              {timer.label && (
                <div className="text-[11px] text-slate-500">{timer.label}</div>
              )}
            </div>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              onClick={() => timer.adjust(-15)}
              className="rounded-md bg-white/80 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-white dark:bg-slate-800 dark:text-slate-200"
            >
              -15s
            </button>
            <button
              onClick={() => timer.adjust(15)}
              className="rounded-md bg-white/80 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-white dark:bg-slate-800 dark:text-slate-200"
            >
              +15s
            </button>
            <button
              onClick={() => timer.stop()}
              className="rounded-md bg-blue-600 px-2.5 py-1 text-xs font-medium text-white hover:bg-blue-500"
            >
              Skip
            </button>
          </div>
        </div>
      )}

      {/* Exercise Cards */}
      <div className="space-y-4">
        {active.exercises.map((ex, idx) => (
          <div
            key={ex.id}
            className={`rounded-xl border bg-white p-4 dark:bg-[#131822] ${
              ex.supersetId
                ? "border-l-4 border-slate-200 border-l-violet-500 dark:border-slate-800 dark:border-l-violet-500"
                : "border-slate-200 dark:border-slate-800/80"
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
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
                  title="View movement GIF & form cues"
                  className="inline-flex items-center gap-1.5 text-left text-base font-semibold text-blue-600 hover:underline dark:text-blue-400"
                >
                  {ex.exerciseName}
                  <Info className="h-3.5 w-3.5 opacity-60" />
                </button>
                {ex.supersetId && (
                  <span className="rounded bg-violet-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-violet-400">
                    Superset
                  </span>
                )}
              </div>
              <div className="flex items-center gap-1">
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

            {/* Set Table Header */}
            <div className="mt-3 grid grid-cols-12 gap-2 px-1 text-[11px] font-medium uppercase text-slate-500">
              <div className="col-span-1 text-center">Set</div>
              <div className="col-span-3">Previous</div>
              <div className="col-span-2">{unit.toUpperCase()}</div>
              <div className="col-span-2">Reps</div>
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
                  unit={unit}
                  showRpe={showRpe}
                  restSec={
                    ex.restSeconds ?? settings?.logger.defaultRestSeconds ?? 90
                  }
                  autoStartRest={settings?.logger.autoStartRestTimer ?? true}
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
                                      ? { ...updated, previous: s.previous }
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

            <button
              onClick={() =>
                addSetMut.mutate({ workoutId: active.id, workoutExerciseId: ex.id })
              }
              className="mt-3 w-full rounded-lg border border-dashed border-slate-300 py-1.5 text-xs font-medium text-slate-500 transition hover:border-blue-500 hover:text-blue-500 dark:border-slate-700"
            >
              + Add Set
            </button>
          </div>
        ))}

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

      {showPlateCalc && <PlateCalcModal onClose={() => setShowPlateCalc(false)} />}

      {formPreview && (
        <ExerciseFormModal
          exercise={formPreview}
          onClose={() => setFormPreview(null)}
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
          }}
        />
      )}
    </div>
  );
}

function SetRowEditor({
  setRow,
  unit,
  showRpe,
  restSec,
  autoStartRest,
  exerciseName,
  onDelete,
  onSaved,
}: {
  setRow: WorkoutSet;
  unit: "kg" | "lb";
  showRpe: boolean;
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
  const [rpeStr, setRpeStr] = useState(() =>
    setRow.rpe !== null ? String(setRow.rpe) : "",
  );

  const persist = async (overrides?: Partial<{
    setType: SetType;
    weightStr: string;
    repsStr: string;
    rpeStr: string;
    isCompleted: boolean;
  }>) => {
    const nextType = overrides?.setType ?? setRow.setType;
    const nextW = overrides?.weightStr ?? weightStr;
    const nextR = overrides?.repsStr ?? repsStr;
    const nextRpe = overrides?.rpeStr ?? rpeStr;
    const nextDone = overrides?.isCompleted ?? setRow.isCompleted;

    const updated = await ipc.upsertWorkoutSet({
      setId: setRow.id,
      setType: nextType,
      weightKg: parseWeightToKg(nextW, unit),
      reps: nextR.trim() ? Number(nextR) : null,
      durationSeconds: setRow.durationSeconds,
      distanceMeters: setRow.distanceMeters,
      rpe: nextRpe.trim() ? Number(nextRpe) : null,
      isCompleted: nextDone,
    });
    onSaved(updated);
  };

  const cycleSetType = () => {
    const idx = SET_TYPE_CYCLE.indexOf(setRow.setType);
    const nextType = SET_TYPE_CYCLE[(idx + 1) % SET_TYPE_CYCLE.length];
    persist({ setType: nextType });
  };

  const toggleComplete = () => {
    const nextDone = !setRow.isCompleted;
    persist({ isCompleted: nextDone });
    if (nextDone && autoStartRest && restSec > 0) {
      startTimer(restSec, exerciseName);
    }
  };

  const applyGhost = () => {
    if (!setRow.previous) return;
    const w = displayWeightNumber(setRow.previous.weightKg, unit);
    const r = setRow.previous.reps !== null ? String(setRow.previous.reps) : "";
    setWeightStr(w);
    setRepsStr(r);
    persist({ weightStr: w, repsStr: r });
  };

  const badge = SET_TYPE_BADGE[setRow.setType];

  return (
    <div
      className={`grid grid-cols-12 items-center gap-2 rounded-lg px-1 py-1 transition ${
        setRow.isCompleted ? "bg-emerald-500/10" : ""
      }`}
    >
      <div className="col-span-1 text-center">
        <button
          type="button"
          onClick={cycleSetType}
          title="Click to cycle Normal / Warm-up / Drop / Failure"
          className={`inline-flex h-6 w-6 items-center justify-center rounded text-xs font-bold ${badge.cls}`}
        >
          {badge.label || setRow.setIndex + 1}
        </button>
      </div>

      <div className="col-span-3 truncate text-xs text-slate-400">
        {setRow.previous && setRow.previous.weightKg !== null ? (
          <button
            type="button"
            onClick={applyGhost}
            title="Click to copy previous set"
            className="hover:text-blue-400"
          >
            {formatWeight(setRow.previous.weightKg, unit)} × {setRow.previous.reps ?? "—"}
          </button>
        ) : (
          <span>—</span>
        )}
      </div>

      <div className="col-span-2">
        <input
          type="number"
          step="0.5"
          value={weightStr}
          onChange={(e) => setWeightStr(e.target.value)}
          onBlur={() => persist()}
          placeholder="0"
          className="w-full rounded-md border border-slate-200 bg-slate-50 px-2 py-1 text-xs font-medium text-slate-900 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-[#0B0E14] dark:text-slate-100"
        />
      </div>

      <div className="col-span-2">
        <input
          type="number"
          value={repsStr}
          onChange={(e) => setRepsStr(e.target.value)}
          onBlur={() => persist()}
          placeholder="0"
          className="w-full rounded-md border border-slate-200 bg-slate-50 px-2 py-1 text-xs font-medium text-slate-900 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-[#0B0E14] dark:text-slate-100"
        />
      </div>

      {showRpe && (
        <div className="col-span-2">
          <input
            type="number"
            min={5}
            max={10}
            step={0.5}
            value={rpeStr}
            onChange={(e) => setRpeStr(e.target.value)}
            onBlur={() => persist()}
            placeholder="—"
            className="w-full rounded-md border border-slate-200 bg-slate-50 px-2 py-1 text-xs text-slate-900 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-[#0B0E14] dark:text-slate-100"
          />
        </div>
      )}

      <div
        className={`${showRpe ? "col-span-2" : "col-span-4"} flex items-center justify-end gap-1.5`}
      >
        <button
          type="button"
          onClick={toggleComplete}
          className={`flex h-7 w-7 items-center justify-center rounded-md transition ${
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
  const [notes, setNotes] = useState(workout.notes ?? "");
  const [updateRoutine, setUpdateRoutine] = useState(false);

  const finishMut = useMutation({
    mutationFn: () => ipc.finishWorkout(workout.id, notes.trim() || null, updateRoutine),
    onSuccess: onFinished,
  });

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs">
      <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl dark:border-slate-800 dark:bg-[#131822]">
        <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
          Finish Workout?
        </h2>
        <p className="mt-1 text-xs text-slate-500">
          Completed working sets will be saved to your history and checked for Personal Records.
        </p>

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
  onClose,
}: {
  summary: WorkoutFinishSummary;
  unit: "kg" | "lb";
  onClose: () => void;
}) {
  const { workout, achievedPrs } = summary;
  return (
    <div className="mx-auto max-w-lg rounded-2xl border border-slate-200 bg-white p-8 text-center shadow-lg dark:border-slate-800 dark:bg-[#131822]">
      <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-emerald-500/15 text-emerald-500">
        <Trophy className="h-6 w-6" />
      </div>
      <h2 className="mt-4 text-xl font-bold text-slate-900 dark:text-slate-100">
        {workout.title} Complete!
      </h2>

      <div className="mt-5 grid grid-cols-3 gap-3">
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

      <button
        onClick={onClose}
        className="mt-6 w-full rounded-lg bg-blue-600 py-2.5 text-sm font-semibold text-white hover:bg-blue-500"
      >
        Done
      </button>
    </div>
  );
}
