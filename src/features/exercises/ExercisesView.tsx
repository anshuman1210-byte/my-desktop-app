import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Dumbbell,
  Edit3,
  History,
  Info,
  LayoutGrid,
  List,
  Plus,
  Search,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import {
  CreateCustomExercisePayload,
  EquipmentType,
  Exercise,
  ExerciseType,
  ipc,
  UpdateExercisePayload,
} from "../../lib/ipc";
import { extractErrorMessage, formatEquipment, formatExerciseType } from "../../lib/units";
import { useSettingsStore } from "../../stores/useSettingsStore";
import { useSyncStore } from "../../stores/useSyncStore";
import { toast } from "../../stores/useToastStore";
import { ConfirmDialog } from "../../components/ui/ConfirmDialog";
import {
  ExerciseFormModal,
  ExerciseThumb,
} from "../../components/ui/ExerciseFormModal";
import {
  ExerciseHistoryModal,
  ExerciseHistoryTarget,
} from "../../components/ui/ExerciseHistoryModal";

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

const EXERCISE_TYPE_OPTIONS: ExerciseType[] = [
  "weight_reps",
  "bodyweight_reps",
  "bodyweight_weighted",
  "bodyweight_assisted",
  "duration",
  "distance_duration",
];

const SPLIT_CATEGORIES: { value: string; label: string }[] = [
  { value: "", label: "All" },
  { value: "upper_push", label: "Push" },
  { value: "upper_pull", label: "Pull" },
  { value: "legs", label: "Legs" },
  { value: "core", label: "Core" },
  { value: "cardio", label: "Cardio" },
];

export function ExercisesView() {
  const queryClient = useQueryClient();
  const weightUnit = useSettingsStore((s) => s.settings?.units.weight ?? "kg");
  const distanceUnit = useSettingsStore((s) => s.settings?.units.distance ?? "km");
  const [query, setQuery] = useState("");
  const [regionFilter, setRegionFilter] = useState("");
  const [muscleFilter, setMuscleFilter] = useState("");
  const [equipmentFilter, setEquipmentFilter] = useState("");
  const [customOnly, setCustomOnly] = useState(false);
  const [viewMode, setViewMode] = useState<"comfortable" | "compact">("comfortable");
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [editingExercise, setEditingExercise] = useState<Exercise | null>(null);
  const [deletingExercise, setDeletingExercise] = useState<Exercise | null>(null);
  const [selectedExercise, setSelectedExercise] = useState<Exercise | null>(null);
  const [historyTarget, setHistoryTarget] = useState<ExerciseHistoryTarget | null>(null);

  const archiveMut = useMutation({
    mutationFn: (exerciseId: string) => ipc.archiveExercise(exerciseId),
    onSuccess: () => {
      const removedName = deletingExercise?.name;
      setDeletingExercise(null);
      queryClient.invalidateQueries({ queryKey: ["exercises"] });
      queryClient.invalidateQueries({ queryKey: ["bootstrap"] });
      useSyncStore.getState().scheduleSync(queryClient);
      toast.info(removedName ? `Removed "${removedName}"` : "Custom exercise removed");
    },
  });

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

  const muscleNameMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const m of musclesQuery.data ?? []) {
      map.set(m.id, m.name);
    }
    return map;
  }, [musclesQuery.data]);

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

  const filteredExercises = useMemo(() => {
    let list = exercisesQuery.data ?? [];
    if (customOnly) {
      list = list.filter((ex) => ex.isCustom);
    }
    if (!regionFilter) return list;
    return list.filter((ex) =>
      ex.primaryMuscles.some((mgId) => muscleRegionMap.get(mgId) === regionFilter),
    );
  }, [exercisesQuery.data, customOnly, regionFilter, muscleRegionMap]);

  const hasActiveFilters = Boolean(
    query.trim() || regionFilter || muscleFilter || equipmentFilter || customOnly,
  );

  const clearFilters = () => {
    setQuery("");
    setRegionFilter("");
    setMuscleFilter("");
    setEquipmentFilter("");
    setCustomOnly(false);
  };

  const openHistory = (ex: Exercise) => {
    setHistoryTarget({
      exerciseId: ex.id,
      exerciseName: ex.name,
      exerciseType: ex.exerciseType,
      unit: ex.weightUnitOverride ?? weightUnit,
    });
  };

  const handleSelectRegion = (nextRegion: string) => {
    setRegionFilter(nextRegion);
    if (
      nextRegion &&
      muscleFilter &&
      muscleRegionMap.get(muscleFilter) !== nextRegion
    ) {
      setMuscleFilter("");
    }
  };

  return (
    <div className="flex h-full flex-col gap-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900 dark:text-slate-100">
            Exercise Library
          </h1>
          <p className="mt-0.5 text-sm text-slate-500 dark:text-slate-400">
            {exercisesQuery.data
              ? `${filteredExercises.length} exercise${filteredExercises.length === 1 ? "" : "s"} shown`
              : "Loading exercises..."}
          </p>
        </div>

        <button
          onClick={() => setShowCreateModal(true)}
          className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-3.5 py-2 text-sm font-medium text-white shadow-sm transition hover:bg-blue-500"
        >
          <Plus className="h-4 w-4" />
          New Custom Exercise
        </button>
      </div>

      {/* Push / Pull / Legs Category Pills + Custom Only + View Mode */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          {SPLIT_CATEGORIES.map((cat) => {
            const active = regionFilter === cat.value;
            return (
              <button
                key={cat.label}
                type="button"
                onClick={() => handleSelectRegion(cat.value)}
                className={`rounded-full px-3 py-1 text-xs font-semibold transition ${
                  active
                    ? "bg-blue-600 text-white shadow-xs"
                    : "border border-slate-200 bg-white text-slate-600 hover:border-blue-500/40 hover:text-slate-900 dark:border-slate-800 dark:bg-[#131822] dark:text-slate-300 dark:hover:text-white"
                }`}
              >
                {cat.label}
              </button>
            );
          })}

          <button
            type="button"
            onClick={() => setCustomOnly((prev) => !prev)}
            className={`inline-flex items-center gap-1 rounded-full px-3 py-1 text-xs font-semibold transition ${
              customOnly
                ? "bg-violet-600 text-white shadow-xs"
                : "border border-slate-200 bg-white text-slate-600 hover:border-violet-500/40 hover:text-violet-600 dark:border-slate-800 dark:bg-[#131822] dark:text-slate-300 dark:hover:text-violet-400"
            }`}
          >
            <Sparkles className="h-3 w-3" />
            Custom Only
          </button>

          {hasActiveFilters && (
            <button
              type="button"
              onClick={clearFilters}
              className="inline-flex items-center gap-1 rounded-full border border-rose-500/30 bg-rose-500/10 px-2.5 py-1 text-xs font-medium text-rose-600 transition hover:bg-rose-500/20 dark:text-rose-400"
            >
              <X className="h-3 w-3" />
              Clear
            </button>
          )}
        </div>

        {/* Density Toggle */}
        <div className="inline-flex items-center rounded-lg border border-slate-200 bg-white p-0.5 dark:border-slate-800 dark:bg-[#131822]">
          <button
            type="button"
            onClick={() => setViewMode("comfortable")}
            title="Comfortable list view"
            aria-label="Comfortable list view"
            className={`inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium transition ${
              viewMode === "comfortable"
                ? "bg-blue-600 text-white shadow-xs"
                : "text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200"
            }`}
          >
            <LayoutGrid className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Detailed</span>
          </button>
          <button
            type="button"
            onClick={() => setViewMode("compact")}
            title="Compact list view"
            aria-label="Compact list view"
            className={`inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium transition ${
              viewMode === "compact"
                ? "bg-blue-600 text-white shadow-xs"
                : "text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200"
            }`}
          >
            <List className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Compact</span>
          </button>
        </div>
      </div>

      {/* Filter Bar */}
      <div className="grid grid-cols-1 gap-3 md:grid-cols-12">
        <div className="relative md:col-span-6">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search exercises (e.g. Bench Press, Squat, Row)..."
            className="w-full rounded-lg border border-slate-200 bg-white py-2 pl-9 pr-8 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-500 focus:outline-none dark:border-slate-800 dark:bg-[#131822] dark:text-slate-100"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery("")}
              aria-label="Clear search"
              className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-0.5 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>

        <select
          value={muscleFilter}
          onChange={(e) => setMuscleFilter(e.target.value)}
          className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-500 focus:outline-none md:col-span-3 dark:border-slate-800 dark:bg-[#131822] dark:text-slate-100"
        >
          <option value="">
            {regionFilter ? "All Muscles in Category" : "All Muscle Groups"}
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
          className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-500 focus:outline-none md:col-span-3 dark:border-slate-800 dark:bg-[#131822] dark:text-slate-100"
        >
          <option value="">All Equipment</option>
          {EQUIPMENT_OPTIONS.map((eq) => (
            <option key={eq} value={eq}>
              {formatEquipment(eq)}
            </option>
          ))}
        </select>
      </div>

      {/* Exercise List */}
      <div className="flex-1 overflow-y-auto rounded-xl border border-slate-200 bg-white dark:border-slate-800/80 dark:bg-[#131822]">
        {exercisesQuery.isLoading ? (
          <div className="p-8 text-center text-sm text-slate-400">
            Loading local exercise catalog...
          </div>
        ) : exercisesQuery.isError ? (
          <div className="p-8 text-center text-sm text-rose-400">
            Failed to query SQLite exercise catalog.
          </div>
        ) : filteredExercises.length === 0 ? (
          <div className="flex flex-col items-center justify-center gap-2.5 p-12 text-center">
            <Dumbbell className="h-8 w-8 text-slate-500" />
            <p className="text-sm font-medium text-slate-700 dark:text-slate-300">
              No matching exercises found
            </p>
            <p className="text-xs text-slate-500">
              Adjust your filters or add a custom exercise.
            </p>
            {hasActiveFilters && (
              <button
                type="button"
                onClick={clearFilters}
                className="mt-1 inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                <X className="h-3.5 w-3.5" />
                Clear all filters
              </button>
            )}
          </div>
        ) : (
          <ul className="divide-y divide-slate-100 dark:divide-slate-800/70">
            {filteredExercises.map((ex) => {
              const isCompact = viewMode === "compact";
              return (
                <li
                  key={ex.id}
                  onClick={() => setSelectedExercise(ex)}
                  className={`flex cursor-pointer flex-wrap items-center justify-between gap-2 transition hover:bg-slate-50 dark:hover:bg-slate-800/40 ${
                    isCompact ? "px-3 py-2" : "gap-3 px-4 py-3"
                  }`}
                >
                  <div className="flex min-w-0 items-center gap-3">
                    <ExerciseThumb
                      exerciseId={ex.id}
                      exerciseName={ex.name}
                      size={isCompact ? "sm" : "md"}
                    />
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span
                          className={`truncate font-medium text-slate-900 dark:text-slate-100 ${
                            isCompact ? "text-sm" : ""
                          }`}
                        >
                          {ex.name}
                        </span>
                        {ex.isCustom && (
                          <span className="rounded bg-violet-500/15 px-1.5 py-0.5 text-[11px] font-medium text-violet-400">
                            Custom
                          </span>
                        )}
                        {ex.weightUnitOverride && (
                          <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold uppercase text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                            {ex.weightUnitOverride}
                          </span>
                        )}
                      </div>
                      <div
                        className={`flex flex-wrap items-center gap-1.5 text-slate-500 dark:text-slate-400 ${
                          isCompact ? "mt-0.5 text-[11px]" : "mt-1 text-xs"
                        }`}
                      >
                        <span>{formatEquipment(ex.equipment)}</span>
                        <span>•</span>
                        <span>{formatExerciseType(ex.exerciseType)}</span>
                        {ex.defaultRestSec && !isCompact && (
                          <>
                            <span>•</span>
                            <span>{ex.defaultRestSec}s rest</span>
                          </>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    {(isCompact ? ex.primaryMuscles.slice(0, 2) : ex.primaryMuscles).map(
                      (mgId) => (
                        <span
                          key={`p-${mgId}`}
                          className="rounded-md bg-blue-500/15 px-2 py-0.5 text-xs font-medium text-blue-600 dark:text-blue-400"
                        >
                          {muscleNameMap.get(mgId) ?? mgId}
                        </span>
                      ),
                    )}
                    {!isCompact &&
                      ex.secondaryMuscles.map((mgId) => (
                        <span
                          key={`s-${mgId}`}
                          className="rounded-md bg-slate-100 px-2 py-0.5 text-xs text-slate-600 dark:bg-slate-800 dark:text-slate-400"
                        >
                          {muscleNameMap.get(mgId) ?? mgId}
                        </span>
                      ))}
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        openHistory(ex);
                      }}
                      title="View exercise session history & rep-max table"
                      className="ml-1 inline-flex items-center gap-1 rounded-md border border-slate-200 px-2 py-1 text-xs font-medium text-slate-600 transition hover:border-emerald-500/60 hover:text-emerald-600 dark:border-slate-700 dark:text-slate-300 dark:hover:text-emerald-400"
                    >
                      <History className="h-3.5 w-3.5" />
                      {!isCompact && "History"}
                    </button>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setSelectedExercise(ex);
                      }}
                      title="View movement GIF & form cues"
                      className="inline-flex items-center gap-1 rounded-md border border-slate-200 px-2 py-1 text-xs font-medium text-slate-600 transition hover:border-blue-500/60 hover:text-blue-600 dark:border-slate-700 dark:text-slate-300 dark:hover:text-blue-400"
                    >
                      <Info className="h-3.5 w-3.5" />
                      {!isCompact && "Form"}
                    </button>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setEditingExercise(ex);
                      }}
                      title={
                        ex.isCustom
                          ? "Edit custom exercise"
                          : "Customize default rest & weight unit override"
                      }
                      className="rounded-md p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
                    >
                      <Edit3 className="h-3.5 w-3.5" />
                    </button>
                    {ex.isCustom && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setDeletingExercise(ex);
                        }}
                        title="Delete or archive custom exercise"
                        className="rounded-md p-1.5 text-slate-400 hover:bg-rose-500/10 hover:text-rose-500"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      {historyTarget && (
        <ExerciseHistoryModal
          target={historyTarget}
          distanceUnit={distanceUnit}
          onClose={() => setHistoryTarget(null)}
        />
      )}

      {selectedExercise && (
        <ExerciseFormModal
          exercise={selectedExercise}
          muscleNameMap={muscleNameMap}
          onClose={() => setSelectedExercise(null)}
        />
      )}

      {(showCreateModal || editingExercise) && (
        <ExerciseEditorModal
          initial={editingExercise}
          muscles={musclesQuery.data ?? []}
          onClose={() => {
            setShowCreateModal(false);
            setEditingExercise(null);
          }}
          onSaved={() => {
            const wasEdit = Boolean(editingExercise);
            queryClient.invalidateQueries({ queryKey: ["exercises"] });
            queryClient.invalidateQueries({ queryKey: ["activeWorkout"] });
            queryClient.invalidateQueries({ queryKey: ["analyticsMuscles"] });
            queryClient.invalidateQueries({ queryKey: ["bootstrap"] });
            setShowCreateModal(false);
            setEditingExercise(null);
            useSyncStore.getState().scheduleSync(queryClient);
            toast.success(wasEdit ? "Exercise updated" : "Custom exercise created");
          }}
        />
      )}

      {deletingExercise && (
        <ConfirmDialog
          title="Delete Custom Exercise?"
          description={`Remove "${deletingExercise.name}" from your exercise catalog? If it appears in past workouts or routines, it will be archived safely so your history remains intact.`}
          confirmLabel="Remove Exercise"
          isPending={archiveMut.isPending}
          onCancel={() => setDeletingExercise(null)}
          onConfirm={() => archiveMut.mutate(deletingExercise.id)}
        />
      )}
    </div>
  );
}

function ExerciseEditorModal({
  initial,
  muscles,
  onClose,
  onSaved,
}: {
  initial: Exercise | null;
  muscles: { id: string; name: string }[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const isBuiltinEdit = Boolean(initial && !initial.isCustom);
  const [name, setName] = useState(initial?.name ?? "");
  const [equipment, setEquipment] = useState<EquipmentType>(
    initial?.equipment ?? "barbell",
  );
  const [exerciseType, setExerciseType] = useState<ExerciseType>(
    initial?.exerciseType ?? "weight_reps",
  );
  const [defaultRestSec, setDefaultRestSec] = useState(
    initial?.defaultRestSec !== null && initial?.defaultRestSec !== undefined
      ? String(initial.defaultRestSec)
      : "90",
  );
  const [weightUnitOverride, setWeightUnitOverride] = useState<"" | "kg" | "lb">(
    initial?.weightUnitOverride ?? "",
  );
  const [instructions, setInstructions] = useState(initial?.instructions ?? "");
  const [primaryMuscles, setPrimaryMuscles] = useState<string[]>(
    initial?.primaryMuscles.length ? initial.primaryMuscles : ["chest"],
  );
  const [secondaryMuscles, setSecondaryMuscles] = useState<string[]>(
    initial?.secondaryMuscles ?? [],
  );
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const createMut = useMutation({
    mutationFn: (payload: CreateCustomExercisePayload) =>
      ipc.createCustomExercise(payload),
    onSuccess: onSaved,
    onError: (err: unknown) => {
      setErrorMsg(extractErrorMessage(err, "Failed to save custom exercise"));
    },
  });

  const updateMut = useMutation({
    mutationFn: (payload: UpdateExercisePayload) => ipc.updateExercise(payload),
    onSuccess: onSaved,
    onError: (err: unknown) => {
      setErrorMsg(extractErrorMessage(err, "Failed to update exercise"));
    },
  });

  const isPending = createMut.isPending || updateMut.isPending;

  const toggleMuscle = (list: string[], setter: (v: string[]) => void, id: string) => {
    setter(list.includes(id) ? list.filter((m) => m !== id) : [...list, id]);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    const parsedRest = defaultRestSec.trim() ? Number(defaultRestSec) : null;
    const unitVal = weightUnitOverride === "" ? null : weightUnitOverride;

    if (initial) {
      updateMut.mutate({
        id: initial.id,
        name: isBuiltinEdit ? null : name,
        equipment: isBuiltinEdit ? null : equipment,
        exerciseType: isBuiltinEdit ? null : exerciseType,
        instructions: isBuiltinEdit ? null : instructions.trim() || null,
        defaultRestSec: parsedRest,
        weightUnitOverride: unitVal,
        primaryMuscles: isBuiltinEdit ? null : primaryMuscles,
        secondaryMuscles: isBuiltinEdit
          ? null
          : secondaryMuscles.filter((m) => !primaryMuscles.includes(m)),
      });
    } else {
      createMut.mutate({
        name,
        equipment,
        exerciseType,
        instructions: instructions.trim() || null,
        defaultRestSec: parsedRest,
        weightUnitOverride: unitVal,
        primaryMuscles,
        secondaryMuscles: secondaryMuscles.filter((m) => !primaryMuscles.includes(m)),
      });
    }
  };

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 p-0 backdrop-blur-xs sm:items-center sm:p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="safe-bottom-sheet max-h-[92dvh] w-full max-w-lg overflow-y-auto rounded-t-2xl border border-slate-200 bg-white p-5 shadow-2xl sm:max-h-[90vh] sm:rounded-2xl sm:p-6 dark:border-slate-800 dark:bg-[#131822]"
      >
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
              {!initial
                ? "New Custom Exercise"
                : isBuiltinEdit
                  ? `Customize: ${initial.name}`
                  : "Edit Custom Exercise"}
            </h2>
            {isBuiltinEdit && (
              <p className="mt-0.5 text-xs text-slate-500">
                Override default rest timer or weight unit (e.g., lb stack in a kg gym).
              </p>
            )}
          </div>
          <button
            onClick={onClose}
            className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-4 space-y-4">
          {!isBuiltinEdit && (
            <>
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400">
                  Exercise Name
                </label>
                <input
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="e.g. Pendulum Squat"
                  className="mt-1 w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-900 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-[#0B0E14] dark:text-slate-100"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400">
                    Equipment
                  </label>
                  <select
                    value={equipment}
                    onChange={(e) => setEquipment(e.target.value as EquipmentType)}
                    className="mt-1 w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-[#0B0E14] dark:text-slate-100"
                  >
                    {EQUIPMENT_OPTIONS.map((eq) => (
                      <option key={eq} value={eq}>
                        {formatEquipment(eq)}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400">
                    Tracking Type
                  </label>
                  <select
                    value={exerciseType}
                    onChange={(e) => setExerciseType(e.target.value as ExerciseType)}
                    className="mt-1 w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-[#0B0E14] dark:text-slate-100"
                  >
                    {EXERCISE_TYPE_OPTIONS.map((et) => (
                      <option key={et} value={et}>
                        {formatExerciseType(et)}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            </>
          )}

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400">
                Default Rest (s)
              </label>
              <input
                type="number"
                inputMode="numeric"
                min={0}
                max={600}
                value={defaultRestSec}
                onChange={(e) => setDefaultRestSec(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-[#0B0E14] dark:text-slate-100"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400">
                Weight Unit Override
              </label>
              <select
                value={weightUnitOverride}
                onChange={(e) =>
                  setWeightUnitOverride(e.target.value as "" | "kg" | "lb")
                }
                className="mt-1 w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-[#0B0E14] dark:text-slate-100"
              >
                <option value="">Use Global Setting</option>
                <option value="kg">Always KG</option>
                <option value="lb">Always LB</option>
              </select>
            </div>
          </div>

          {!isBuiltinEdit && (
            <>
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400">
                  Form Cues / Instructions (optional)
                </label>
                <textarea
                  rows={2}
                  value={instructions}
                  onChange={(e) => setInstructions(e.target.value)}
                  placeholder="Setup, execution notes, or machine seat height..."
                  className="mt-1 w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-900 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-[#0B0E14] dark:text-slate-100"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400">
                  Primary Muscles (1.0× volume)
                </label>
                <div className="mt-1.5 flex max-h-28 flex-wrap gap-1.5 overflow-y-auto">
                  {muscles.map((m) => {
                    const active = primaryMuscles.includes(m.id);
                    return (
                      <button
                        type="button"
                        key={m.id}
                        onClick={() =>
                          toggleMuscle(primaryMuscles, setPrimaryMuscles, m.id)
                        }
                        className={`rounded-md px-2 py-1 text-xs font-medium transition ${
                          active
                            ? "bg-blue-600 text-white"
                            : "bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700"
                        }`}
                      >
                        {m.name}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400">
                  Secondary Muscles (synergist volume)
                </label>
                <div className="mt-1.5 flex max-h-24 flex-wrap gap-1.5 overflow-y-auto">
                  {muscles
                    .filter((m) => !primaryMuscles.includes(m.id))
                    .map((m) => {
                      const active = secondaryMuscles.includes(m.id);
                      return (
                        <button
                          type="button"
                          key={m.id}
                          onClick={() =>
                            toggleMuscle(secondaryMuscles, setSecondaryMuscles, m.id)
                          }
                          className={`rounded-md px-2 py-1 text-xs font-medium transition ${
                            active
                              ? "bg-emerald-600 text-white"
                              : "bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700"
                          }`}
                        >
                          {m.name}
                        </button>
                      );
                    })}
                </div>
              </div>
            </>
          )}

          {errorMsg && <p className="text-xs text-rose-400">{errorMsg}</p>}

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-slate-200 px-3.5 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isPending}
              className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-500 disabled:opacity-50"
            >
              {isPending ? "Saving..." : initial ? "Save Changes" : "Save Exercise"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
