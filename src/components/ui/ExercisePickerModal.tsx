import { useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Clock, Info, Plus, Search, X } from "lucide-react";
import { EquipmentType, Exercise, ipc } from "../../lib/ipc";
import { formatEquipment } from "../../lib/units";
import { ExerciseFormModal, ExerciseThumb } from "./ExerciseFormModal";

const RECENT_STORAGE_KEY = "ironlog_recent_picked_exercises";

const EQUIPMENT_OPTIONS: EquipmentType[] = [
  "barbell",
  "dumbbell",
  "machine",
  "cable",
  "bodyweight",
  "kettlebell",
  "ez_bar",
  "trap_bar",
  "smith_machine",
  "band",
  "other",
];

function readRecentExerciseIds(): string[] {
  try {
    const raw = localStorage.getItem(RECENT_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed)
      ? parsed.filter((v): v is string => typeof v === "string").slice(0, 6)
      : [];
  } catch {
    return [];
  }
}

function recordRecentExerciseId(id: string) {
  try {
    const next = [id, ...readRecentExerciseIds().filter((x) => x !== id)].slice(0, 6);
    localStorage.setItem(RECENT_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage quota / privacy mode
  }
}

const SPLIT_CATEGORIES: { value: string; label: string }[] = [
  { value: "", label: "All" },
  { value: "upper_push", label: "Push" },
  { value: "upper_pull", label: "Pull" },
  { value: "legs", label: "Legs" },
  { value: "core", label: "Core" },
  { value: "cardio", label: "Cardio" },
];

export function ExercisePickerModal({
  title = "Add Exercise",
  onSelect,
  onClose,
}: {
  title?: string;
  onSelect: (exercise: Exercise) => void;
  onClose: () => void;
}) {
  const [query, setQuery] = useState("");
  const [regionFilter, setRegionFilter] = useState("");
  const [muscleFilter, setMuscleFilter] = useState("");
  const [equipmentFilter, setEquipmentFilter] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);
  const [previewExercise, setPreviewExercise] = useState<Exercise | null>(null);
  const [recentIds] = useState<string[]>(() => readRecentExerciseIds());

  const handleSelect = (ex: Exercise) => {
    recordRecentExerciseId(ex.id);
    onSelect(ex);
  };

  const musclesQuery = useQuery({
    queryKey: ["muscles"],
    queryFn: ipc.listMuscles,
  });

  const exercisesQuery = useQuery({
    queryKey: ["exercises", query, muscleFilter, equipmentFilter],
    queryFn: () =>
      ipc.searchExercises({
        query: query || undefined,
        muscleGroupId: muscleFilter || undefined,
        equipment: equipmentFilter || undefined,
      }),
  });

  const allCatalogQuery = useQuery({
    queryKey: ["exercises", "", "", ""],
    queryFn: () => ipc.searchExercises({}),
    enabled: recentIds.length > 0,
  });

  const recentExercises = useMemo(() => {
    if (recentIds.length === 0) return [];
    const map = new Map((allCatalogQuery.data ?? []).map((e) => [e.id, e]));
    return recentIds.map((id) => map.get(id)).filter((e): e is Exercise => Boolean(e));
  }, [recentIds, allCatalogQuery.data]);

  const muscleRegionMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const m of musclesQuery.data ?? []) {
      map.set(m.id, m.region);
    }
    return map;
  }, [musclesQuery.data]);

  const availableMuscles = useMemo(() => {
    const all = musclesQuery.data ?? [];
    if (!regionFilter) return all;
    return all.filter((m) => m.region === regionFilter);
  }, [musclesQuery.data, regionFilter]);

  const exercises = useMemo(() => {
    const list = exercisesQuery.data ?? [];
    if (!regionFilter) return list;
    return list.filter((ex) =>
      ex.primaryMuscles.some((mgId) => muscleRegionMap.get(mgId) === regionFilter),
    );
  }, [exercisesQuery.data, regionFilter, muscleRegionMap]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query, regionFilter, muscleFilter, equipmentFilter]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (previewExercise) return;
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      } else if (e.key === "ArrowDown") {
        e.preventDefault();
        setActiveIndex((i) => (exercises.length ? (i + 1) % exercises.length : 0));
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        setActiveIndex((i) =>
          exercises.length ? (i - 1 + exercises.length) % exercises.length : 0,
        );
      } else if (e.key === "Enter" && exercises[activeIndex]) {
        e.preventDefault();
        handleSelect(exercises[activeIndex]);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [exercises, activeIndex, previewExercise, onClose, onSelect]);

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 p-0 backdrop-blur-xs sm:items-center sm:p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className="safe-bottom-sheet flex max-h-[88dvh] w-full max-w-xl flex-col rounded-t-2xl border border-slate-200 bg-white shadow-2xl sm:max-h-[82vh] sm:rounded-2xl dark:border-slate-800 dark:bg-[#131822]"
      >
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4 dark:border-slate-800">
          <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            {title}
          </h2>
          <button
            onClick={onClose}
            className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="space-y-2.5 border-b border-slate-200 p-4 dark:border-slate-800">
          <div className="flex flex-wrap items-center gap-1.5">
            {SPLIT_CATEGORIES.map((cat) => {
              const active = regionFilter === cat.value;
              return (
                <button
                  key={cat.label}
                  type="button"
                  onClick={() => {
                    setRegionFilter(cat.value);
                    if (
                      cat.value &&
                      muscleFilter &&
                      muscleRegionMap.get(muscleFilter) !== cat.value
                    ) {
                      setMuscleFilter("");
                    }
                  }}
                  className={`rounded-full px-2.5 py-1 text-[11px] font-semibold transition ${
                    active
                      ? "bg-blue-600 text-white"
                      : "border border-slate-200 bg-slate-50 text-slate-600 hover:border-blue-500/40 dark:border-slate-700 dark:bg-[#0B0E14] dark:text-slate-300"
                  }`}
                >
                  {cat.label}
                </button>
              );
            })}
          </div>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-12">
            <div className="relative sm:col-span-6">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                autoFocus
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search exercises..."
                className="w-full rounded-lg border border-slate-200 bg-slate-50 py-2 pl-9 pr-3 text-sm text-slate-900 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-[#0B0E14] dark:text-slate-100"
              />
            </div>
            <select
              value={muscleFilter}
              onChange={(e) => setMuscleFilter(e.target.value)}
              className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-2 text-xs text-slate-900 sm:col-span-3 dark:border-slate-700 dark:bg-[#0B0E14] dark:text-slate-100"
            >
              <option value="">
                {regionFilter ? "All in Category" : "All Muscles"}
              </option>
              {availableMuscles.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name}
                </option>
              ))}
            </select>
            <select
              value={equipmentFilter}
              onChange={(e) => setEquipmentFilter(e.target.value)}
              className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-2 text-xs text-slate-900 sm:col-span-3 dark:border-slate-700 dark:bg-[#0B0E14] dark:text-slate-100"
            >
              <option value="">All Equipment</option>
              {EQUIPMENT_OPTIONS.map((eq) => (
                <option key={eq} value={eq}>
                  {formatEquipment(eq)}
                </option>
              ))}
            </select>
          </div>

          {!query && !regionFilter && !muscleFilter && !equipmentFilter && recentExercises.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
              <span className="inline-flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                <Clock className="h-3 w-3" />
                Recent:
              </span>
              {recentExercises.map((rex) => (
                <button
                  key={`recent-${rex.id}`}
                  type="button"
                  onClick={() => handleSelect(rex)}
                  className="rounded-full border border-blue-500/30 bg-blue-500/10 px-2.5 py-0.5 text-[11px] font-medium text-blue-600 transition hover:bg-blue-600 hover:text-white dark:text-blue-300 dark:hover:bg-blue-600 dark:hover:text-white"
                >
                  + {rex.name}
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="flex-1 divide-y divide-slate-100 overflow-y-auto dark:divide-slate-800/70">
          {exercises.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-500">
              No exercises match your filters.
              {(query || regionFilter || muscleFilter || equipmentFilter) && (
                <button
                  type="button"
                  onClick={() => {
                    setQuery("");
                    setRegionFilter("");
                    setMuscleFilter("");
                    setEquipmentFilter("");
                  }}
                  className="ml-2 font-semibold text-blue-500 hover:underline"
                >
                  Reset
                </button>
              )}
            </div>
          ) : exercises.map((ex, idx) => {
            const isHighlighted = idx === activeIndex;
            return (
            <div
              key={ex.id}
              onMouseEnter={() => setActiveIndex(idx)}
              onClick={() => handleSelect(ex)}
              className={`flex w-full cursor-pointer items-center justify-between gap-3 px-5 py-2.5 text-left transition ${
                isHighlighted
                  ? "bg-blue-600/10 dark:bg-blue-500/15"
                  : "hover:bg-slate-50 dark:hover:bg-slate-800/50"
              }`}
            >
              <div className="flex min-w-0 items-center gap-3">
                <ExerciseThumb
                  exerciseId={ex.id}
                  exerciseName={ex.name}
                  size="sm"
                  onClick={(e) => {
                    e.stopPropagation();
                    setPreviewExercise(ex);
                  }}
                />
                <div className="min-w-0">
                  <div className="truncate text-sm font-medium text-slate-900 dark:text-slate-100">
                    {ex.name}
                  </div>
                  <div className="truncate text-xs text-slate-500">
                    {formatEquipment(ex.equipment)} · {ex.primaryMuscles.join(", ")}
                  </div>
                </div>
              </div>
              <div className="flex shrink-0 items-center gap-1.5">
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setPreviewExercise(ex);
                  }}
                  title="Preview form GIF"
                  className="rounded-md p-1.5 text-slate-400 hover:bg-slate-100 hover:text-blue-500 dark:hover:bg-slate-800"
                >
                  <Info className="h-4 w-4" />
                </button>
                <span className="inline-flex items-center gap-1 rounded-md bg-blue-600/10 px-2.5 py-1 text-xs font-medium text-blue-600 dark:text-blue-400">
                  <Plus className="h-3.5 w-3.5" />
                  Add
                </span>
              </div>
            </div>
            );
          })}
        </div>
      </div>

      {previewExercise && (
        <ExerciseFormModal
          exercise={previewExercise}
          onClose={() => setPreviewExercise(null)}
        />
      )}
    </div>
  );
}
