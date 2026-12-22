import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { BookmarkPlus, Calendar, Check, Clock, Copy, Plus, Save, Share2, Trash2, X } from "lucide-react";
import { Exercise, ipc, WorkoutDetail } from "../../lib/ipc";
import { formatDuration, formatVolume } from "../../lib/units";
import { shareOrDownloadWorkoutCard } from "../../lib/workoutShareCard";
import { buildWorkoutTextSummary } from "../../lib/workoutSummary";
import { READINESS_TAGS, tagChipClasses } from "../../lib/readinessTags";
import { useSettingsStore } from "../../stores/useSettingsStore";
import { useSyncStore } from "../../stores/useSyncStore";
import { toast } from "../../stores/useToastStore";
import { SetRowEditor } from "../../features/logger/LoggerView";
import { ExercisePickerModal } from "./ExercisePickerModal";

export function WorkoutHistoryModal({
  workoutId,
  onClose,
}: {
  workoutId: string;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const settings = useSettingsStore((s) => s.settings);
  const saveSettings = useSettingsStore((s) => s.save);
  const unit = settings?.units.weight ?? "kg";
  const distanceUnit = settings?.units.distance ?? "km";
  const showRpe = settings?.logger.showRpeColumn ?? true;

  const [titleDraft, setTitleDraft] = useState("");
  const [notesDraft, setNotesDraft] = useState("");
  const [metaSaved, setMetaSaved] = useState(false);
  const [copiedSummary, setCopiedSummary] = useState(false);
  const [showPicker, setShowPicker] = useState(false);
  const [sharingCard, setSharingCard] = useState(false);

  const detailQuery = useQuery({
    queryKey: ["workoutDetail", workoutId],
    queryFn: () => ipc.getWorkout(workoutId),
  });

  useEffect(() => {
    if (detailQuery.data) {
      setTitleDraft(detailQuery.data.title);
      setNotesDraft(detailQuery.data.notes ?? "");
    }
  }, [detailQuery.data]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !showPicker) {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [showPicker, onClose]);

  const invalidateAnalyticsAndHistory = () => {
    queryClient.invalidateQueries({ queryKey: ["workoutDetail", workoutId] });
    queryClient.invalidateQueries({ queryKey: ["workoutHistory"] });
    queryClient.invalidateQueries({ queryKey: ["analyticsOverview"] });
    queryClient.invalidateQueries({ queryKey: ["analyticsMuscles"] });
    queryClient.invalidateQueries({ queryKey: ["analyticsExerciseProgress"] });
    queryClient.invalidateQueries({ queryKey: ["analyticsPrLedger"] });
    queryClient.invalidateQueries({ queryKey: ["profileStats"] });
    queryClient.invalidateQueries({ queryKey: ["bootstrap"] });
    useSyncStore.getState().scheduleSync(queryClient);
  };

  const saveMetaMut = useMutation({
    mutationFn: () =>
      ipc.updateWorkoutMeta(
        workoutId,
        titleDraft.trim() || detailQuery.data?.title || "Workout",
        notesDraft.trim() || null,
      ),
    onSuccess: () => {
      setMetaSaved(true);
      window.setTimeout(() => setMetaSaved(false), 1800);
      invalidateAnalyticsAndHistory();
      toast.success("Workout title & notes saved");
    },
  });

  const addExMut = useMutation({
    mutationFn: (exerciseId: string) => ipc.addExerciseToWorkout(workoutId, exerciseId),
    onSuccess: (updated) => {
      queryClient.setQueryData(["workoutDetail", workoutId], updated);
      setShowPicker(false);
      invalidateAnalyticsAndHistory();
    },
  });

  const removeExMut = useMutation({
    mutationFn: (workoutExerciseId: string) =>
      ipc.removeExerciseFromWorkout(workoutId, workoutExerciseId),
    onSuccess: (updated) => {
      queryClient.setQueryData(["workoutDetail", workoutId], updated);
      invalidateAnalyticsAndHistory();
    },
  });

  const addSetMut = useMutation({
    mutationFn: (workoutExerciseId: string) =>
      ipc.addSetToWorkout(workoutId, workoutExerciseId),
    onSuccess: (updated) => {
      queryClient.setQueryData(["workoutDetail", workoutId], updated);
      invalidateAnalyticsAndHistory();
    },
  });

  const deleteSetMut = useMutation({
    mutationFn: ({
      workoutExerciseId,
      setId,
    }: {
      workoutExerciseId: string;
      setId: string;
    }) => ipc.deleteSetFromWorkout(workoutId, workoutExerciseId, setId),
    onSuccess: (updated) => {
      queryClient.setQueryData(["workoutDetail", workoutId], updated);
      invalidateAnalyticsAndHistory();
    },
  });

  const saveAsRoutineMut = useMutation({
    mutationFn: (w: WorkoutDetail) =>
      ipc.saveRoutine({
        id: null,
        folderId: null,
        name: w.title.trim() || "Saved Workout Routine",
        notes: w.notes ?? null,
        exercises: w.exercises.map((ex) => ({
          exerciseId: ex.exerciseId,
          supersetId: ex.supersetId,
          restSeconds: ex.restSeconds,
          notes: ex.notes,
          sets: ex.sets.map((s, idx) => ({
            setIndex: idx,
            setType: s.setType,
            targetWeightKg: s.weightKg,
            targetRepsMin: s.reps,
            targetRepsMax: s.reps,
            targetDurationS: s.durationSeconds,
            targetDistanceM: s.distanceMeters,
            targetRpe: s.rpe,
          })),
        })),
      }),
    onSuccess: (saved) => {
      queryClient.invalidateQueries({ queryKey: ["routines"] });
      queryClient.invalidateQueries({ queryKey: ["bootstrap"] });
      useSyncStore.getState().scheduleSync(queryClient);
      toast.success(`Saved "${saved.name}" as a Routine`, "Available in Routines tab");
    },
  });

  const workout = detailQuery.data;

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/65 p-0 backdrop-blur-xs sm:items-center sm:p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="safe-bottom-sheet flex max-h-[92dvh] w-full max-w-3xl flex-col overflow-hidden rounded-t-2xl border border-slate-200 bg-white shadow-2xl sm:max-h-[88vh] sm:rounded-2xl dark:border-slate-800 dark:bg-[#131822]"
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-slate-200 px-6 py-4 dark:border-slate-800">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2">
              <input
                type="text"
                value={titleDraft}
                onChange={(e) => setTitleDraft(e.target.value)}
                placeholder="Workout title"
                className="w-full rounded-md bg-transparent text-lg font-bold text-slate-900 focus:bg-slate-50 focus:px-2 focus:outline-none dark:text-slate-100 dark:focus:bg-[#0B0E14]"
              />
            </div>
            {workout && (
              <div className="mt-1 flex flex-wrap items-center gap-3 text-xs text-slate-500">
                <span className="inline-flex items-center gap-1">
                  <Calendar className="h-3.5 w-3.5" />
                  {new Date(workout.startedAt).toLocaleString()}
                </span>
                <span className="inline-flex items-center gap-1">
                  <Clock className="h-3.5 w-3.5" />
                  {formatDuration(workout.durationSeconds ?? 0)}
                </span>
                <span>• {formatVolume(workout.totalVolumeKg, unit)}</span>
                <span>• {workout.totalWorkingSets} working sets</span>
              </div>
            )}
          </div>
          <div className="flex items-center gap-1.5">
            {workout && (
              <>
                {workout.exercises.length > 0 && (
                  <button
                    type="button"
                    disabled={saveAsRoutineMut.isPending}
                    onClick={() => saveAsRoutineMut.mutate(workout)}
                    title="Convert this workout into a reusable Routine template"
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-600 transition hover:border-violet-500/60 hover:text-violet-500 disabled:opacity-50 dark:border-slate-700 dark:text-slate-300"
                  >
                    <BookmarkPlus className="h-3.5 w-3.5" />
                    <span className="hidden md:inline">
                      {saveAsRoutineMut.isPending ? "Saving..." : "Save Routine"}
                    </span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={async () => {
                    const summary = buildWorkoutTextSummary(workout, unit, distanceUnit);
                    try {
                      await navigator.clipboard.writeText(summary);
                      setCopiedSummary(true);
                      toast.success("Workout summary copied to clipboard");
                      window.setTimeout(() => setCopiedSummary(false), 1800);
                    } catch {
                      toast.error("Could not access clipboard");
                    }
                  }}
                  title="Copy formatted text summary for notes or sharing"
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-600 transition hover:border-emerald-500/60 hover:text-emerald-500 dark:border-slate-700 dark:text-slate-300"
                >
                  {copiedSummary ? (
                    <Check className="h-3.5 w-3.5 text-emerald-500" />
                  ) : (
                    <Copy className="h-3.5 w-3.5" />
                  )}
                  <span className="hidden sm:inline">
                    {copiedSummary ? "Copied" : "Copy Log"}
                  </span>
                </button>
                <button
                  type="button"
                  disabled={sharingCard}
                  onClick={async () => {
                    setSharingCard(true);
                    try {
                      await shareOrDownloadWorkoutCard({
                        workout,
                        weightUnit: unit,
                        distanceUnit,
                      });
                    } finally {
                      setSharingCard(false);
                    }
                  }}
                  title="Share or download workout summary card (PNG)"
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-600 transition hover:border-blue-500/60 hover:text-blue-500 disabled:opacity-50 dark:border-slate-700 dark:text-slate-300"
                >
                  <Share2 className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">
                    {sharingCard ? "Rendering..." : "Share Card"}
                  </span>
                </button>
              </>
            )}
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 space-y-4 overflow-y-auto p-6">
          {detailQuery.isLoading ? (
            <div className="py-12 text-center text-sm text-slate-400">
              Loading workout session...
            </div>
          ) : !workout ? (
            <div className="py-12 text-center text-sm text-rose-400">
              Could not load workout details.
            </div>
          ) : (
            <>
              {/* Notes + Save Meta */}
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 dark:border-slate-800 dark:bg-[#0B0E14]">
                <div className="flex items-center justify-between gap-2">
                  <label className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                    Session Notes
                  </label>
                  <button
                    type="button"
                    disabled={saveMetaMut.isPending}
                    onClick={() => saveMetaMut.mutate()}
                    className="inline-flex items-center gap-1 rounded-md bg-blue-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-blue-500 disabled:opacity-50"
                  >
                    <Save className="h-3 w-3" />
                    {metaSaved ? "Saved" : "Save Title & Notes"}
                  </button>
                </div>
                <textarea
                  rows={2}
                  value={notesDraft}
                  onChange={(e) => setNotesDraft(e.target.value)}
                  placeholder="Add or edit workout notes..."
                  className="mt-2 w-full rounded-lg border border-slate-200 bg-white p-2 text-xs text-slate-900 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-[#131822] dark:text-slate-100"
                />
                {settings && (
                  <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                    {READINESS_TAGS.map((tag) => {
                      const currentTags = settings.workoutTags?.[workoutId] ?? [];
                      const active = currentTags.includes(tag.id);
                      return (
                        <button
                          key={tag.id}
                          type="button"
                          onClick={() => {
                            const nextList = active
                              ? currentTags.filter((id) => id !== tag.id)
                              : [...currentTags, tag.id];
                            const nextMap = { ...(settings.workoutTags ?? {}) };
                            if (nextList.length > 0) {
                              nextMap[workoutId] = nextList;
                            } else {
                              delete nextMap[workoutId];
                            }
                            void saveSettings({ ...settings, workoutTags: nextMap }).then(
                              () => {
                                useSyncStore.getState().scheduleSync(queryClient);
                              },
                            );
                          }}
                          className={`rounded-full border px-2 py-0.5 text-[11px] font-medium transition ${tagChipClasses(tag.tone, active)}`}
                        >
                          {tag.emoji} {tag.label}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              <p className="text-[11px] text-slate-500">
                Any edits to sets below automatically recompute session totals and retroactively update your Personal Records.
              </p>

              {/* Exercises */}
              {workout.exercises.map((ex) => {
                const exUnit = ex.weightUnitOverride ?? unit;
                return (
                <div
                  key={ex.id}
                  className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-[#0F131C]"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <h3 className="text-sm font-semibold text-blue-600 dark:text-blue-400">
                        {ex.exerciseName}
                      </h3>
                      {ex.weightUnitOverride && (
                        <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold uppercase text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                          {ex.weightUnitOverride}
                        </span>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => removeExMut.mutate(ex.id)}
                      title="Remove exercise from workout"
                      className="rounded p-1 text-slate-400 hover:text-rose-500"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>

                  <div className="mt-3 grid grid-cols-12 gap-2 px-1 text-[11px] font-medium uppercase text-slate-500">
                    <div className="col-span-1 text-center">Set</div>
                    <div className="col-span-3">Previous</div>
                    {ex.exerciseType === "bodyweight_reps" ? (
                      <div className="col-span-4">Reps</div>
                    ) : ex.exerciseType === "duration" ? (
                      <div className="col-span-4">Time (s / m:s)</div>
                    ) : ex.exerciseType === "distance_duration" ? (
                      <>
                        <div className="col-span-2">{distanceUnit.toUpperCase()}</div>
                        <div className="col-span-2">Time</div>
                      </>
                    ) : (
                      <>
                        <div className="col-span-2">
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

                  <div className="mt-1.5 space-y-1.5">
                    {ex.sets.map((setRow) => (
                      <SetRowEditor
                        key={setRow.id}
                        setRow={setRow}
                        exerciseType={ex.exerciseType}
                        unit={exUnit}
                        distanceUnit={distanceUnit}
                        showRpe={showRpe}
                        restSec={0}
                        autoStartRest={false}
                        exerciseName={ex.exerciseName}
                        onDelete={() =>
                          deleteSetMut.mutate({
                            workoutExerciseId: ex.id,
                            setId: setRow.id,
                          })
                        }
                        onSaved={(updated) => {
                          queryClient.setQueryData<WorkoutDetail | undefined>(
                            ["workoutDetail", workoutId],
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
                          invalidateAnalyticsAndHistory();
                        }}
                      />
                    ))}
                  </div>

                  <button
                    type="button"
                    onClick={() => addSetMut.mutate(ex.id)}
                    className="mt-3 w-full rounded-lg border border-dashed border-slate-300 py-1.5 text-xs font-medium text-slate-500 transition hover:border-blue-500 hover:text-blue-500 dark:border-slate-700"
                  >
                    + Add Set
                  </button>
                </div>
                );
              })}

              <button
                type="button"
                onClick={() => setShowPicker(true)}
                className="inline-flex w-full items-center justify-center gap-2 rounded-xl border border-dashed border-blue-500/50 bg-blue-500/5 py-2.5 text-xs font-medium text-blue-600 transition hover:bg-blue-500/10 dark:text-blue-400"
              >
                <Plus className="h-4 w-4" />
                Add Exercise
              </button>
            </>
          )}
        </div>
      </div>

      {showPicker && (
        <ExercisePickerModal
          onSelect={(ex: Exercise) => addExMut.mutate(ex.id)}
          onClose={() => setShowPicker(false)}
        />
      )}
    </div>
  );
}
