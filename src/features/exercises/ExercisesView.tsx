import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Dumbbell, Info, Plus, Search, X } from "lucide-react";
import {
  CreateCustomExercisePayload,
  EquipmentType,
  Exercise,
  ExerciseType,
  ipc,
} from "../../lib/ipc";
import { formatEquipment, formatExerciseType } from "../../lib/units";
import {
  ExerciseFormModal,
  ExerciseThumb,
} from "../../components/ui/ExerciseFormModal";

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

export function ExercisesView() {
  const queryClient = useQueryClient();
  const [query, setQuery] = useState("");
  const [muscleFilter, setMuscleFilter] = useState("");
  const [equipmentFilter, setEquipmentFilter] = useState("");
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [selectedExercise, setSelectedExercise] = useState<Exercise | null>(null);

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

  return (
    <div className="flex h-full flex-col gap-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900 dark:text-slate-100">
            Exercise Library
          </h1>
          <p className="mt-0.5 text-sm text-slate-500 dark:text-slate-400">
            {exercisesQuery.data
              ? `${exercisesQuery.data.length} exercises stored locally in SQLite`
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

      {/* Filter Bar */}
      <div className="grid grid-cols-1 gap-3 md:grid-cols-12">
        <div className="relative md:col-span-6">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search exercises (e.g. Bench Press, Squat, Row)..."
            className="w-full rounded-lg border border-slate-200 bg-white py-2 pl-9 pr-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-500 focus:outline-none dark:border-slate-800 dark:bg-[#131822] dark:text-slate-100"
          />
        </div>

        <select
          value={muscleFilter}
          onChange={(e) => setMuscleFilter(e.target.value)}
          className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-500 focus:outline-none md:col-span-3 dark:border-slate-800 dark:bg-[#131822] dark:text-slate-100"
        >
          <option value="">All Muscle Groups</option>
          {(musclesQuery.data ?? []).map((m) => (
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
        ) : (exercisesQuery.data ?? []).length === 0 ? (
          <div className="flex flex-col items-center justify-center gap-2 p-12 text-center">
            <Dumbbell className="h-8 w-8 text-slate-500" />
            <p className="text-sm font-medium text-slate-700 dark:text-slate-300">
              No matching exercises found
            </p>
            <p className="text-xs text-slate-500">
              Adjust your filters or add a custom exercise.
            </p>
          </div>
        ) : (
          <ul className="divide-y divide-slate-100 dark:divide-slate-800/70">
            {(exercisesQuery.data ?? []).map((ex) => (
              <li
                key={ex.id}
                onClick={() => setSelectedExercise(ex)}
                className="flex cursor-pointer flex-wrap items-center justify-between gap-3 px-4 py-3 transition hover:bg-slate-50 dark:hover:bg-slate-800/40"
              >
                <div className="flex min-w-0 items-center gap-3">
                  <ExerciseThumb
                    exerciseId={ex.id}
                    exerciseName={ex.name}
                    size="md"
                  />
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="truncate font-medium text-slate-900 dark:text-slate-100">
                        {ex.name}
                      </span>
                      {ex.isCustom && (
                        <span className="rounded bg-violet-500/15 px-1.5 py-0.5 text-[11px] font-medium text-violet-400">
                          Custom
                        </span>
                      )}
                    </div>
                    <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
                      <span>{formatEquipment(ex.equipment)}</span>
                      <span>•</span>
                      <span>{formatExerciseType(ex.exerciseType)}</span>
                      {ex.defaultRestSec && (
                        <>
                          <span>•</span>
                          <span>{ex.defaultRestSec}s rest</span>
                        </>
                      )}
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  {ex.primaryMuscles.map((mgId) => (
                    <span
                      key={`p-${mgId}`}
                      className="rounded-md bg-blue-500/15 px-2 py-0.5 text-xs font-medium text-blue-600 dark:text-blue-400"
                    >
                      {muscleNameMap.get(mgId) ?? mgId}
                    </span>
                  ))}
                  {ex.secondaryMuscles.map((mgId) => (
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
                      setSelectedExercise(ex);
                    }}
                    title="View movement GIF & form cues"
                    className="ml-1 inline-flex items-center gap-1 rounded-md border border-slate-200 px-2 py-1 text-xs font-medium text-slate-600 transition hover:border-blue-500/60 hover:text-blue-600 dark:border-slate-700 dark:text-slate-300 dark:hover:text-blue-400"
                  >
                    <Info className="h-3.5 w-3.5" />
                    Form
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>

      {selectedExercise && (
        <ExerciseFormModal
          exercise={selectedExercise}
          muscleNameMap={muscleNameMap}
          onClose={() => setSelectedExercise(null)}
        />
      )}

      {showCreateModal && (
        <CreateExerciseModal
          muscles={musclesQuery.data ?? []}
          onClose={() => setShowCreateModal(false)}
          onCreated={() => {
            queryClient.invalidateQueries({ queryKey: ["exercises"] });
            queryClient.invalidateQueries({ queryKey: ["bootstrap"] });
            setShowCreateModal(false);
          }}
        />
      )}
    </div>
  );
}

function CreateExerciseModal({
  muscles,
  onClose,
  onCreated,
}: {
  muscles: { id: string; name: string }[];
  onClose: () => void;
  onCreated: () => void;
}) {
  const [name, setName] = useState("");
  const [equipment, setEquipment] = useState<EquipmentType>("barbell");
  const [exerciseType, setExerciseType] = useState<ExerciseType>("weight_reps");
  const [defaultRestSec, setDefaultRestSec] = useState("90");
  const [primaryMuscles, setPrimaryMuscles] = useState<string[]>(["chest"]);
  const [secondaryMuscles, setSecondaryMuscles] = useState<string[]>([]);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const mutation = useMutation({
    mutationFn: (payload: CreateCustomExercisePayload) =>
      ipc.createCustomExercise(payload),
    onSuccess: onCreated,
    onError: (err: unknown) => {
      setErrorMsg(
        typeof err === "object" && err && "message" in err
          ? String((err as { message: unknown }).message)
          : "Failed to save custom exercise",
      );
    },
  });

  const toggleMuscle = (list: string[], setter: (v: string[]) => void, id: string) => {
    setter(list.includes(id) ? list.filter((m) => m !== id) : [...list, id]);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    mutation.mutate({
      name,
      equipment,
      exerciseType,
      instructions: null,
      defaultRestSec: defaultRestSec ? Number(defaultRestSec) : null,
      primaryMuscles,
      secondaryMuscles: secondaryMuscles.filter((m) => !primaryMuscles.includes(m)),
    });
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs">
      <div className="w-full max-w-lg rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl dark:border-slate-800 dark:bg-[#131822]">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
            New Custom Exercise
          </h2>
          <button
            onClick={onClose}
            className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-4 space-y-4">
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

          <div className="grid grid-cols-3 gap-3">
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

            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400">
                Default Rest (s)
              </label>
              <input
                type="number"
                min={0}
                max={600}
                value={defaultRestSec}
                onChange={(e) => setDefaultRestSec(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-[#0B0E14] dark:text-slate-100"
              />
            </div>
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
                    onClick={() => toggleMuscle(primaryMuscles, setPrimaryMuscles, m.id)}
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
              Secondary Muscles (0.5× volume)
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
              disabled={mutation.isPending}
              className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-500 disabled:opacity-50"
            >
              {mutation.isPending ? "Saving..." : "Save Exercise"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
