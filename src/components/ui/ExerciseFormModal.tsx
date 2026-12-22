import { useEffect, useMemo, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Activity, Dumbbell, History, Info, Pin, Play, X } from "lucide-react";
import { getExerciseGuide } from "../../lib/exerciseGuides";
import { getExerciseThumbDataUrl, hasExerciseRig } from "../../lib/exerciseRigs";
import { ExerciseType, MuscleVolume } from "../../lib/ipc";
import { formatEquipment, formatExerciseType } from "../../lib/units";
import { useSettingsStore } from "../../stores/useSettingsStore";
import { useSyncStore } from "../../stores/useSyncStore";
import { toast } from "../../stores/useToastStore";
import { MuscleHeatmapSvg } from "../../features/analytics/MuscleHeatmapSvg";
import { ExerciseAnimator } from "./ExerciseAnimator";
import { ExerciseHistoryModal } from "./ExerciseHistoryModal";

export interface ExerciseFormTarget {
  id: string;
  name: string;
  equipment?: string;
  exerciseType?: string;
  defaultRestSec?: number | null;
  instructions?: string | null;
  primaryMuscles?: string[];
  secondaryMuscles?: string[];
}

export function ExerciseThumb({
  exerciseId,
  exerciseName,
  size = "md",
  onClick,
}: {
  exerciseId: string;
  exerciseName: string;
  size?: "sm" | "md";
  onClick?: (e: React.MouseEvent) => void;
}) {
  const thumbUrl = useMemo(() => getExerciseThumbDataUrl(exerciseId), [exerciseId]);
  const dims = size === "sm" ? "h-9 w-12" : "h-11 w-14";

  const inner = thumbUrl ? (
    <img
      src={thumbUrl}
      alt={`${exerciseName} movement preview`}
      className="h-full w-full object-cover"
    />
  ) : (
    <div className="flex h-full w-full items-center justify-center bg-slate-100 text-slate-400 dark:bg-slate-800/80 dark:text-slate-500">
      <Dumbbell className="h-4 w-4" />
    </div>
  );

  if (onClick) {
    return (
      <button
        type="button"
        onClick={onClick}
        title={`View ${exerciseName} movement & form guide`}
        className={`${dims} shrink-0 overflow-hidden rounded-lg border border-slate-200 bg-[#080C14] transition hover:border-blue-500/70 hover:ring-2 hover:ring-blue-500/20 dark:border-slate-800`}
      >
        {inner}
      </button>
    );
  }

  return (
    <div
      className={`${dims} shrink-0 overflow-hidden rounded-lg border border-slate-200 bg-[#080C14] dark:border-slate-800`}
    >
      {inner}
    </div>
  );
}

export function ExerciseFormModal({
  exercise,
  muscleNameMap,
  onClose,
}: {
  exercise: ExerciseFormTarget;
  muscleNameMap?: Map<string, string>;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const settings = useSettingsStore((s) => s.settings);
  const saveSettings = useSettingsStore((s) => s.save);
  const currentPinned = settings?.pinnedExerciseNotes?.[exercise.id] ?? "";
  const [pinnedDraft, setPinnedDraft] = useState(currentPinned);
  const [pinnedSaved, setPinnedSaved] = useState(false);
  const [showHistory, setShowHistory] = useState(false);

  useEffect(() => {
    setPinnedDraft(currentPinned);
  }, [currentPinned, exercise.id]);

  const handleSavePinned = async () => {
    if (!settings) return;
    const trimmed = pinnedDraft.trim();
    const nextMap = { ...(settings.pinnedExerciseNotes ?? {}) };
    if (trimmed) {
      nextMap[exercise.id] = trimmed;
    } else {
      delete nextMap[exercise.id];
    }
    await saveSettings({ ...settings, pinnedExerciseNotes: nextMap });
    useSyncStore.getState().scheduleSync(queryClient);
    setPinnedSaved(true);
    toast.success(trimmed ? "Pinned cue saved" : "Pinned cue cleared");
    window.setTimeout(() => setPinnedSaved(false), 1800);
  };

  const hasRig = hasExerciseRig(exercise.id);
  const hasMuscles =
    (exercise.primaryMuscles?.length ?? 0) > 0 ||
    (exercise.secondaryMuscles?.length ?? 0) > 0;
  const [stageTab, setStageTab] = useState<"motion" | "muscles">(
    hasRig ? "motion" : "muscles",
  );
  const guide = getExerciseGuide(exercise.id);

  useEffect(() => {
    setStageTab(hasRig ? "motion" : "muscles");
  }, [exercise.id, hasRig]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !showHistory) {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, showHistory]);

  const labelMuscle = (id: string) =>
    muscleNameMap?.get(id) ??
    id
      .split("_")
      .map((s) => s.charAt(0).toUpperCase() + s.slice(1))
      .join(" ");

  // Map primary (100% intensity) & secondary (35% intensity) muscles onto the anatomical heatmap
  const targetMuscleVolumes = useMemo<MuscleVolume[]>(() => {
    const map = new Map<string, MuscleVolume>();
    for (const id of exercise.secondaryMuscles ?? []) {
      map.set(id, {
        muscleId: id,
        muscleName: labelMuscle(id),
        region: "",
        bodySide: "both",
        effectiveSets: 0.35,
        primarySets: 0,
        secondarySets: 1,
        totalVolumeKg: 0,
      });
    }
    for (const id of exercise.primaryMuscles ?? []) {
      map.set(id, {
        muscleId: id,
        muscleName: labelMuscle(id),
        region: "",
        bodySide: "both",
        effectiveSets: 1.0,
        primarySets: 1,
        secondarySets: 0,
        totalVolumeKg: 0,
      });
    }
    return [...map.values()];
  }, [exercise.primaryMuscles, exercise.secondaryMuscles, muscleNameMap]);

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/65 p-0 backdrop-blur-xs sm:items-center sm:p-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={exercise.name}
        className="safe-bottom-sheet flex max-h-[92dvh] w-full max-w-lg flex-col overflow-hidden rounded-t-2xl border border-slate-200 bg-white shadow-2xl sm:max-h-[90dvh] sm:rounded-2xl dark:border-slate-800 dark:bg-[#131822]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex shrink-0 items-start justify-between gap-3 border-b border-slate-200 px-5 py-4 dark:border-slate-800">
          <div className="min-w-0">
            <h2 className="truncate text-lg font-semibold text-slate-900 dark:text-slate-100">
              {exercise.name}
            </h2>
            <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
              {exercise.equipment && <span>{formatEquipment(exercise.equipment)}</span>}
              {exercise.exerciseType && (
                <>
                  <span>•</span>
                  <span>{formatExerciseType(exercise.exerciseType)}</span>
                </>
              )}
              {exercise.defaultRestSec && (
                <>
                  <span>•</span>
                  <span>{exercise.defaultRestSec}s rest</span>
                </>
              )}
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-1">
            <button
              type="button"
              onClick={() => setShowHistory(true)}
              title="View past sessions & rep-max table"
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-600 transition hover:border-emerald-500/60 hover:text-emerald-600 dark:border-slate-700 dark:text-slate-300 dark:hover:text-emerald-400"
            >
              <History className="h-3.5 w-3.5" />
              History
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close form guide"
              className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        {/* Scrollable Modal Body */}
        <div className="flex-1 overflow-y-auto">
          {/* Stage Mode Tabs (when both motion rig and muscle map are available) */}
          {hasRig && hasMuscles && (
            <div className="flex items-center gap-1 border-b border-slate-800 bg-[#0B101B] px-4 py-2">
              <button
                type="button"
                onClick={() => setStageTab("motion")}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                  stageTab === "motion"
                    ? "bg-blue-600 text-white"
                    : "text-slate-400 hover:bg-slate-800/80 hover:text-slate-200"
                }`}
              >
                <Play className="h-3.5 w-3.5" />
                Movement Guide
              </button>
              <button
                type="button"
                onClick={() => setStageTab("muscles")}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                  stageTab === "muscles"
                    ? "bg-blue-600 text-white"
                    : "text-slate-400 hover:bg-slate-800/80 hover:text-slate-200"
                }`}
              >
                <Activity className="h-3.5 w-3.5" />
                Target Muscles
              </button>
            </div>
          )}

          {/* HD Interactive Movement Stage OR Target Muscle Anatomy Map */}
          {stageTab === "motion" && hasRig ? (
            <ExerciseAnimator exerciseId={exercise.id} />
          ) : hasMuscles ? (
            <div className="bg-slate-50 px-5 py-4 dark:bg-[#0B101B]">
              <MuscleHeatmapSvg muscles={targetMuscleVolumes} />
              <div className="mt-2 flex items-center justify-center gap-4 text-[11px] text-slate-500">
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-xs bg-[#1D4ED8]" />
                  Primary Target
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-xs bg-[#60A5FA]" />
                  Secondary Synergist
                </span>
              </div>
            </div>
          ) : (
            <div className="flex aspect-16/9 w-full flex-col items-center justify-center gap-2 bg-[#080C14] text-slate-400">
              <Dumbbell className="h-10 w-10 text-slate-600" />
              <span className="text-xs text-slate-500">
                Custom exercise — add muscle groups to preview target anatomy
              </span>
            </div>
          )}

          {/* Muscles & Form Cues */}
          <div className="space-y-4 p-5">
            {hasMuscles && (
              <div className="flex flex-wrap items-center gap-1.5">
                {(exercise.primaryMuscles ?? []).map((mg) => (
                  <span
                    key={`p-${mg}`}
                    className="rounded-md bg-blue-500/15 px-2 py-0.5 text-xs font-medium text-blue-600 dark:text-blue-400"
                  >
                    Primary: {labelMuscle(mg)}
                  </span>
                ))}
                {(exercise.secondaryMuscles ?? []).map((mg) => (
                  <span
                    key={`s-${mg}`}
                    className="rounded-md bg-slate-100 px-2 py-0.5 text-xs text-slate-600 dark:bg-slate-800 dark:text-slate-400"
                  >
                    {labelMuscle(mg)}
                  </span>
                ))}
              </div>
            )}

            {guide ? (
              <div className="space-y-2.5 rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-xs leading-relaxed dark:border-slate-800 dark:bg-[#0B0E14]">
                <div>
                  <span className="font-semibold text-slate-900 dark:text-slate-100">
                    1. Setup:{" "}
                  </span>
                  <span className="text-slate-600 dark:text-slate-300">{guide.setup}</span>
                </div>
                <div>
                  <span className="font-semibold text-slate-900 dark:text-slate-100">
                    2. Movement:{" "}
                  </span>
                  <span className="text-slate-600 dark:text-slate-300">
                    {guide.execution}
                  </span>
                </div>
                <div className="flex items-start gap-1.5 rounded-lg bg-blue-500/10 p-2 text-blue-700 dark:text-blue-300">
                  <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                  <span>
                    <strong>Form cue:</strong> {guide.cue}
                  </span>
                </div>
              </div>
            ) : exercise.instructions ? (
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-xs leading-relaxed text-slate-600 dark:border-slate-800 dark:bg-[#0B0E14] dark:text-slate-300">
                {exercise.instructions}
              </div>
            ) : (
              <p className="text-xs text-slate-500">
                No form cues saved for this custom exercise yet.
              </p>
            )}

            {/* Pinned Personal Setup Note */}
            <div className="rounded-xl border border-amber-500/30 bg-amber-500/5 p-3">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-amber-500">
                  <Pin className="h-3 w-3" />
                  Pinned Setup Note
                </span>
                {pinnedSaved && (
                  <span className="text-[11px] font-medium text-emerald-500">Saved</span>
                )}
              </div>
              <p className="mt-0.5 text-[11px] text-slate-500">
                Appears automatically every time you log {exercise.name}.
              </p>
              <div className="mt-2 flex gap-2">
                <input
                  type="text"
                  value={pinnedDraft}
                  onChange={(e) => setPinnedDraft(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      void handleSavePinned();
                    }
                  }}
                  placeholder="e.g. Seat #3, cable pin #5, 1s pause at bottom..."
                  className="flex-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-amber-500 focus:outline-none dark:border-slate-700 dark:bg-[#0B0E14] dark:text-slate-100"
                />
                <button
                  type="button"
                  onClick={() => void handleSavePinned()}
                  className="rounded-lg bg-amber-500 px-3 py-1.5 text-xs font-semibold text-white hover:bg-amber-400"
                >
                  Pin
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>

      {showHistory && (
        <ExerciseHistoryModal
          target={{
            exerciseId: exercise.id,
            exerciseName: exercise.name,
            exerciseType: (exercise.exerciseType as ExerciseType) || "weight_reps",
            unit: settings?.units.weight ?? "kg",
          }}
          distanceUnit={settings?.units.distance ?? "km"}
          onClose={() => setShowHistory(false)}
        />
      )}
    </div>
  );
}
