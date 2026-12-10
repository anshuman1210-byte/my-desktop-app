import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Plus, Search, X } from "lucide-react";
import { Exercise, ipc } from "../../lib/ipc";
import { formatEquipment } from "../../lib/units";

export function ExercisePickerModal({
  onSelect,
  onClose,
}: {
  onSelect: (exercise: Exercise) => void;
  onClose: () => void;
}) {
  const [query, setQuery] = useState("");
  const [muscleFilter, setMuscleFilter] = useState("");

  const musclesQuery = useQuery({
    queryKey: ["muscles"],
    queryFn: ipc.listMuscles,
  });

  const exercisesQuery = useQuery({
    queryKey: ["exercises", query, muscleFilter, ""],
    queryFn: () =>
      ipc.searchExercises({
        query: query || undefined,
        muscleGroupId: muscleFilter || undefined,
      }),
  });

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs">
      <div className="flex max-h-[82vh] w-full max-w-xl flex-col rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-[#131822]">
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4 dark:border-slate-800">
          <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            Add Exercise
          </h2>
          <button
            onClick={onClose}
            className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="grid grid-cols-1 gap-2.5 border-b border-slate-200 p-4 sm:grid-cols-12 dark:border-slate-800">
          <div className="relative sm:col-span-7">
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
            className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-900 sm:col-span-5 dark:border-slate-700 dark:bg-[#0B0E14] dark:text-slate-100"
          >
            <option value="">All Muscles</option>
            {(musclesQuery.data ?? []).map((m) => (
              <option key={m.id} value={m.id}>
                {m.name}
              </option>
            ))}
          </select>
        </div>

        <div className="flex-1 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800/70">
          {(exercisesQuery.data ?? []).map((ex) => (
            <button
              key={ex.id}
              onClick={() => onSelect(ex)}
              className="flex w-full items-center justify-between px-5 py-3 text-left transition hover:bg-slate-50 dark:hover:bg-slate-800/50"
            >
              <div>
                <div className="text-sm font-medium text-slate-900 dark:text-slate-100">
                  {ex.name}
                </div>
                <div className="text-xs text-slate-500">
                  {formatEquipment(ex.equipment)} · {ex.primaryMuscles.join(", ")}
                </div>
              </div>
              <span className="inline-flex items-center gap-1 rounded-md bg-blue-600/10 px-2.5 py-1 text-xs font-medium text-blue-600 dark:text-blue-400">
                <Plus className="h-3.5 w-3.5" />
                Add
              </span>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
