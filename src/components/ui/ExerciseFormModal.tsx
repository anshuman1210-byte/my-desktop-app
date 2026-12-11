import { useEffect, useState } from "react";
import { Dumbbell, Info, Pause, Play, X } from "lucide-react";
import { getExerciseGifUrl, getExerciseGuide } from "../../lib/exerciseGuides";
import { formatEquipment, formatExerciseType } from "../../lib/units";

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
  const [imgError, setImgError] = useState(false);
  const gifUrl = getExerciseGifUrl(exerciseId);
  const dims = size === "sm" ? "h-9 w-12" : "h-11 w-14";

  const inner =
    gifUrl && !imgError ? (
      <img
        src={gifUrl}
        alt={`${exerciseName} form animation`}
        loading="lazy"
        onError={() => setImgError(true)}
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
        className={`${dims} shrink-0 overflow-hidden rounded-lg border border-slate-200 bg-[#0D1117] transition hover:border-blue-500/70 hover:ring-2 hover:ring-blue-500/20 dark:border-slate-800`}
      >
        {inner}
      </button>
    );
  }

  return (
    <div
      className={`${dims} shrink-0 overflow-hidden rounded-lg border border-slate-200 bg-[#0D1117] dark:border-slate-800`}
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
  const [imgError, setImgError] = useState(false);
  const [paused, setPaused] = useState(false);
  const gifUrl = getExerciseGifUrl(exercise.id);
  const guide = getExerciseGuide(exercise.id);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const labelMuscle = (id: string) =>
    muscleNameMap?.get(id) ??
    id
      .split("_")
      .map((s) => s.charAt(0).toUpperCase() + s.slice(1))
      .join(" ");

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4 backdrop-blur-xs"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-[#131822]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-slate-200 px-5 py-4 dark:border-slate-800">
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
          <button
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Animated GIF Stage */}
        <div className="relative bg-[#0D1117]">
          {gifUrl && !imgError ? (
            <div className="relative flex aspect-4/3 w-full items-center justify-center overflow-hidden">
              {!paused ? (
                <img
                  src={gifUrl}
                  alt={`${exercise.name} movement animation`}
                  onError={() => setImgError(true)}
                  className="h-full w-full object-contain"
                />
              ) : (
                <div className="flex flex-col items-center gap-2 text-slate-400">
                  <Pause className="h-8 w-8 text-blue-400" />
                  <span className="text-xs">Animation paused</span>
                </div>
              )}

              <div className="absolute bottom-3 left-3 flex items-center gap-1.5 rounded-full bg-slate-950/75 px-2.5 py-1 text-[11px] font-medium text-slate-200 backdrop-blur-xs">
                <span className="h-2 w-2 rounded-full bg-blue-500" />
                Active muscle highlighted
              </div>

              <button
                type="button"
                onClick={() => setPaused((p) => !p)}
                className="absolute bottom-3 right-3 inline-flex items-center gap-1 rounded-full bg-slate-950/75 px-2.5 py-1 text-[11px] font-medium text-slate-200 backdrop-blur-xs hover:bg-slate-900"
              >
                {paused ? (
                  <>
                    <Play className="h-3 w-3" /> Resume
                  </>
                ) : (
                  <>
                    <Pause className="h-3 w-3" /> Pause
                  </>
                )}
              </button>
            </div>
          ) : (
            <div className="flex aspect-16/9 w-full flex-col items-center justify-center gap-2 text-slate-400">
              <Dumbbell className="h-10 w-10 text-slate-600" />
              <span className="text-xs text-slate-500">
                Custom exercise — no built-in animation
              </span>
            </div>
          )}
        </div>

        {/* Muscles & Form Cues */}
        <div className="space-y-4 p-5">
          {((exercise.primaryMuscles && exercise.primaryMuscles.length > 0) ||
            (exercise.secondaryMuscles && exercise.secondaryMuscles.length > 0)) && (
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
        </div>
      </div>
    </div>
  );
}
