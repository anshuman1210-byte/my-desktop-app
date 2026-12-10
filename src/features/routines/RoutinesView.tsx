import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowDown,
  ArrowUp,
  ClipboardList,
  Edit3,
  Folder,
  FolderPlus,
  Play,
  Plus,
  Save,
  Trash2,
  X,
} from "lucide-react";
import {
  Exercise,
  ipc,
  RoutineDetail,
  RoutineSet,
  SaveRoutinePayload,
} from "../../lib/ipc";
import { displayWeightNumber, parseWeightToKg } from "../../lib/units";
import { useSettingsStore } from "../../stores/useSettingsStore";
import { ExercisePickerModal } from "../../components/ui/ExercisePickerModal";

export function RoutinesView({
  onStartWorkout,
}: {
  onStartWorkout: (routineId: string) => void;
}) {
  const queryClient = useQueryClient();
  const [selectedFolder, setSelectedFolder] = useState<string | "all">("all");
  const [editingRoutine, setEditingRoutine] = useState<RoutineDetail | "new" | null>(
    null,
  );
  const [newFolderName, setNewFolderName] = useState("");
  const [showFolderInput, setShowFolderInput] = useState(false);

  const treeQuery = useQuery({
    queryKey: ["routines"],
    queryFn: ipc.listRoutineTree,
  });

  const createFolderMut = useMutation({
    mutationFn: (name: string) => ipc.upsertRoutineFolder(null, name),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["routines"] });
      setNewFolderName("");
      setShowFolderInput(false);
    },
  });

  const deleteFolderMut = useMutation({
    mutationFn: ipc.deleteRoutineFolder,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["routines"] });
      setSelectedFolder("all");
    },
  });

  const deleteRoutineMut = useMutation({
    mutationFn: ipc.deleteRoutine,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["routines"] });
      queryClient.invalidateQueries({ queryKey: ["bootstrap"] });
    },
  });

  const openEditorForId = async (routineId: string) => {
    const detail = await ipc.getRoutine(routineId);
    setEditingRoutine(detail);
  };

  if (editingRoutine) {
    return (
      <RoutineEditor
        initial={editingRoutine === "new" ? null : editingRoutine}
        folders={treeQuery.data?.folders ?? []}
        defaultFolderId={selectedFolder === "all" ? null : selectedFolder}
        onCancel={() => setEditingRoutine(null)}
        onSaved={() => {
          queryClient.invalidateQueries({ queryKey: ["routines"] });
          queryClient.invalidateQueries({ queryKey: ["bootstrap"] });
          setEditingRoutine(null);
        }}
      />
    );
  }

  const folders = treeQuery.data?.folders ?? [];
  const routines = (treeQuery.data?.routines ?? []).filter((r) =>
    selectedFolder === "all" ? true : r.folderId === selectedFolder,
  );

  return (
    <div className="flex h-full flex-col gap-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900 dark:text-slate-100">
            Routines
          </h1>
          <p className="mt-0.5 text-sm text-slate-500 dark:text-slate-400">
            Organize training splits into folders and launch workouts in one click.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={() => setShowFolderInput((v) => !v)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
          >
            <FolderPlus className="h-4 w-4" />
            New Folder
          </button>
          <button
            onClick={() => setEditingRoutine("new")}
            className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 py-2 text-sm font-medium text-white shadow-sm hover:bg-blue-500"
          >
            <Plus className="h-4 w-4" />
            New Routine
          </button>
        </div>
      </div>

      {/* Folder Pills */}
      <div className="flex flex-wrap items-center gap-2">
        <button
          onClick={() => setSelectedFolder("all")}
          className={`rounded-lg px-3 py-1.5 text-xs font-medium transition ${
            selectedFolder === "all"
              ? "bg-blue-600 text-white"
              : "bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300"
          }`}
        >
          All Routines ({treeQuery.data?.routines.length ?? 0})
        </button>

        {folders.map((folder) => (
          <div key={folder.id} className="inline-flex items-center">
            <button
              onClick={() => setSelectedFolder(folder.id)}
              className={`inline-flex items-center gap-1.5 rounded-l-lg px-3 py-1.5 text-xs font-medium transition ${
                selectedFolder === folder.id
                  ? "bg-blue-600 text-white"
                  : "bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300"
              }`}
            >
              <Folder className="h-3.5 w-3.5" />
              {folder.name}
            </button>
            <button
              title="Delete folder"
              onClick={() => deleteFolderMut.mutate(folder.id)}
              className="rounded-r-lg border-l border-slate-200 bg-slate-100 px-1.5 py-1.5 text-slate-400 hover:text-rose-500 dark:border-slate-700 dark:bg-slate-800"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        ))}

        {showFolderInput && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (newFolderName.trim()) createFolderMut.mutate(newFolderName.trim());
            }}
            className="inline-flex items-center gap-1.5"
          >
            <input
              type="text"
              autoFocus
              value={newFolderName}
              onChange={(e) => setNewFolderName(e.target.value)}
              placeholder="e.g. Push Pull Legs"
              className="w-40 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs text-slate-900 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-[#131822] dark:text-slate-100"
            />
            <button
              type="submit"
              className="rounded-lg bg-blue-600 px-2.5 py-1 text-xs font-medium text-white"
            >
              Add
            </button>
          </form>
        )}
      </div>

      {/* Routine Cards Grid */}
      {routines.length === 0 ? (
        <div className="flex flex-1 flex-col items-center justify-center rounded-2xl border border-dashed border-slate-300 p-12 text-center dark:border-slate-800">
          <ClipboardList className="h-9 w-9 text-slate-400" />
          <h3 className="mt-3 text-base font-semibold text-slate-800 dark:text-slate-200">
            No routines yet
          </h3>
          <p className="mt-1 max-w-sm text-xs text-slate-500">
            Build reusable templates with target sets, rep ranges, and rest timers to speed up your training sessions.
          </p>
          <button
            onClick={() => setEditingRoutine("new")}
            className="mt-4 inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-500"
          >
            <Plus className="h-4 w-4" />
            Create Your First Routine
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          {routines.map((routine) => (
            <div
              key={routine.id}
              className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-5 transition hover:border-blue-500/40 dark:border-slate-800/80 dark:bg-[#131822]"
            >
              <div>
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                      {routine.name}
                    </h3>
                    <p className="mt-0.5 text-xs text-slate-500">
                      {routine.exerciseNames.length} exercises · {routine.totalSets} sets
                    </p>
                  </div>
                  <div className="flex items-center gap-1">
                    <button
                      onClick={() => openEditorForId(routine.id)}
                      className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
                      title="Edit routine"
                    >
                      <Edit3 className="h-4 w-4" />
                    </button>
                    <button
                      onClick={() => deleteRoutineMut.mutate(routine.id)}
                      className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-500/10 hover:text-rose-500"
                      title="Delete routine"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>

                {routine.exerciseNames.length > 0 && (
                  <ul className="mt-3 space-y-1 text-xs text-slate-600 dark:text-slate-400">
                    {routine.exerciseNames.slice(0, 5).map((exName, idx) => (
                      <li key={idx} className="truncate">
                        • {exName}
                      </li>
                    ))}
                    {routine.exerciseNames.length > 5 && (
                      <li className="text-slate-400">
                        +{routine.exerciseNames.length - 5} more
                      </li>
                    )}
                  </ul>
                )}
              </div>

              <button
                onClick={() => onStartWorkout(routine.id)}
                className="mt-5 inline-flex w-full items-center justify-center gap-2 rounded-lg bg-blue-600 px-3 py-2 text-sm font-medium text-white transition hover:bg-blue-500"
              >
                <Play className="h-4 w-4" />
                Start Workout
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

interface DraftRoutineExercise {
  exerciseId: string;
  exerciseName: string;
  restSeconds: number | null;
  supersetId: string | null;
  notes: string | null;
  sets: RoutineSet[];
}

function RoutineEditor({
  initial,
  folders,
  defaultFolderId,
  onCancel,
  onSaved,
}: {
  initial: RoutineDetail | null;
  folders: { id: string; name: string }[];
  defaultFolderId: string | null;
  onCancel: () => void;
  onSaved: () => void;
}) {
  const unit = useSettingsStore((s) => s.settings?.units.weight ?? "kg");
  const [name, setName] = useState(initial?.name ?? "");
  const [folderId, setFolderId] = useState<string>(
    initial?.folderId ?? defaultFolderId ?? "",
  );
  const [notes, setNotes] = useState(initial?.notes ?? "");
  const [exercises, setExercises] = useState<DraftRoutineExercise[]>(
    initial?.exercises.map((e) => ({
      exerciseId: e.exerciseId,
      exerciseName: e.exerciseName,
      restSeconds: e.restSeconds,
      supersetId: e.supersetId,
      notes: e.notes,
      sets: e.sets,
    })) ?? [],
  );
  const [showPicker, setShowPicker] = useState(false);

  const saveMut = useMutation({
    mutationFn: (payload: SaveRoutinePayload) => ipc.saveRoutine(payload),
    onSuccess: onSaved,
  });

  const handleAddExercise = (ex: Exercise) => {
    setExercises((prev) => [
      ...prev,
      {
        exerciseId: ex.id,
        exerciseName: ex.name,
        restSeconds: ex.defaultRestSec ?? 90,
        supersetId: null,
        notes: null,
        sets: [0, 1, 2].map((idx) => ({
          setIndex: idx,
          setType: "normal",
          targetWeightKg: null,
          targetRepsMin: 8,
          targetRepsMax: 12,
          targetDurationS: null,
          targetDistanceM: null,
          targetRpe: null,
        })),
      },
    ]);
    setShowPicker(false);
  };

  const moveExercise = (idx: number, dir: -1 | 1) => {
    const target = idx + dir;
    if (target < 0 || target >= exercises.length) return;
    setExercises((prev) => {
      const next = [...prev];
      [next[idx], next[target]] = [next[target], next[idx]];
      return next;
    });
  };

  const updateSet = (
    exIdx: number,
    setIdx: number,
    patch: Partial<RoutineSet>,
  ) => {
    setExercises((prev) =>
      prev.map((ex, i) =>
        i === exIdx
          ? {
              ...ex,
              sets: ex.sets.map((s, j) => (j === setIdx ? { ...s, ...patch } : s)),
            }
          : ex,
      ),
    );
  };

  const handleSave = () => {
    if (!name.trim()) return;
    saveMut.mutate({
      id: initial?.id ?? null,
      folderId: folderId || null,
      name: name.trim(),
      notes: notes.trim() || null,
      exercises: exercises.map((e) => ({
        exerciseId: e.exerciseId,
        supersetId: e.supersetId,
        restSeconds: e.restSeconds,
        notes: e.notes,
        sets: e.sets.map((s, idx) => ({ ...s, setIndex: idx })),
      })),
    });
  };

  return (
    <div className="mx-auto flex h-full max-w-4xl flex-col gap-5">
      <div className="flex items-center justify-between">
        <h1 className="text-xl font-semibold text-slate-900 dark:text-slate-100">
          {initial ? "Edit Routine" : "New Routine"}
        </h1>
        <div className="flex items-center gap-2">
          <button
            onClick={onCancel}
            className="rounded-lg border border-slate-200 px-3.5 py-2 text-sm font-medium text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
          >
            Cancel
          </button>
          <button
            onClick={handleSave}
            disabled={!name.trim() || saveMut.isPending}
            className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-500 disabled:opacity-50"
          >
            <Save className="h-4 w-4" />
            {saveMut.isPending ? "Saving..." : "Save Routine"}
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-3 rounded-xl border border-slate-200 bg-white p-4 sm:grid-cols-12 dark:border-slate-800/80 dark:bg-[#131822]">
        <div className="sm:col-span-7">
          <label className="block text-xs font-medium text-slate-500">Routine Name</label>
          <input
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="e.g. Push Day A (Hypertrophy)"
            className="mt-1 w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm font-medium text-slate-900 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-[#0B0E14] dark:text-slate-100"
          />
        </div>
        <div className="sm:col-span-5">
          <label className="block text-xs font-medium text-slate-500">Folder</label>
          <select
            value={folderId}
            onChange={(e) => setFolderId(e.target.value)}
            className="mt-1 w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-[#0B0E14] dark:text-slate-100"
          >
            <option value="">No Folder</option>
            {folders.map((f) => (
              <option key={f.id} value={f.id}>
                {f.name}
              </option>
            ))}
          </select>
        </div>
        <div className="sm:col-span-12">
          <input
            type="text"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Routine notes (optional)..."
            className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs text-slate-700 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-[#0B0E14] dark:text-slate-300"
          />
        </div>
      </div>

      {/* Exercises List */}
      <div className="space-y-4">
        {exercises.map((ex, exIdx) => (
          <div
            key={`${ex.exerciseId}-${exIdx}`}
            className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800/80 dark:bg-[#131822]"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="font-semibold text-blue-600 dark:text-blue-400">
                {ex.exerciseName}
              </div>
              <div className="flex items-center gap-1.5">
                <label className="flex items-center gap-1 text-xs text-slate-500">
                  Rest:
                  <input
                    type="number"
                    min={0}
                    step={15}
                    value={ex.restSeconds ?? 90}
                    onChange={(e) =>
                      setExercises((prev) =>
                        prev.map((item, i) =>
                          i === exIdx
                            ? { ...item, restSeconds: Number(e.target.value) || 0 }
                            : item,
                        ),
                      )
                    }
                    className="w-14 rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-right text-xs dark:border-slate-700 dark:bg-[#0B0E14]"
                  />
                  s
                </label>
                <button
                  onClick={() => moveExercise(exIdx, -1)}
                  className="rounded p-1 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  <ArrowUp className="h-3.5 w-3.5" />
                </button>
                <button
                  onClick={() => moveExercise(exIdx, 1)}
                  className="rounded p-1 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  <ArrowDown className="h-3.5 w-3.5" />
                </button>
                <button
                  onClick={() =>
                    setExercises((prev) => prev.filter((_, i) => i !== exIdx))
                  }
                  className="rounded p-1 text-slate-400 hover:text-rose-500"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>

            <div className="mt-3 space-y-1.5">
              <div className="grid grid-cols-12 gap-2 px-1 text-[11px] font-medium uppercase text-slate-500">
                <div className="col-span-2">Set</div>
                <div className="col-span-3">Target ({unit})</div>
                <div className="col-span-3">Min Reps</div>
                <div className="col-span-3">Max Reps</div>
                <div className="col-span-1" />
              </div>

              {ex.sets.map((s, sIdx) => (
                <div key={sIdx} className="grid grid-cols-12 items-center gap-2">
                  <div className="col-span-2 text-xs font-medium text-slate-500">
                    Set {sIdx + 1}
                  </div>
                  <div className="col-span-3">
                    <input
                      type="number"
                      step="0.5"
                      defaultValue={displayWeightNumber(s.targetWeightKg, unit)}
                      onBlur={(e) =>
                        updateSet(exIdx, sIdx, {
                          targetWeightKg: parseWeightToKg(e.target.value, unit),
                        })
                      }
                      placeholder="—"
                      className="w-full rounded-md border border-slate-200 bg-slate-50 px-2 py-1 text-xs dark:border-slate-700 dark:bg-[#0B0E14]"
                    />
                  </div>
                  <div className="col-span-3">
                    <input
                      type="number"
                      value={s.targetRepsMin ?? ""}
                      onChange={(e) =>
                        updateSet(exIdx, sIdx, {
                          targetRepsMin: e.target.value ? Number(e.target.value) : null,
                        })
                      }
                      placeholder="8"
                      className="w-full rounded-md border border-slate-200 bg-slate-50 px-2 py-1 text-xs dark:border-slate-700 dark:bg-[#0B0E14]"
                    />
                  </div>
                  <div className="col-span-3">
                    <input
                      type="number"
                      value={s.targetRepsMax ?? ""}
                      onChange={(e) =>
                        updateSet(exIdx, sIdx, {
                          targetRepsMax: e.target.value ? Number(e.target.value) : null,
                        })
                      }
                      placeholder="12"
                      className="w-full rounded-md border border-slate-200 bg-slate-50 px-2 py-1 text-xs dark:border-slate-700 dark:bg-[#0B0E14]"
                    />
                  </div>
                  <div className="col-span-1 text-right">
                    <button
                      onClick={() =>
                        setExercises((prev) =>
                          prev.map((item, i) =>
                            i === exIdx
                              ? { ...item, sets: item.sets.filter((_, j) => j !== sIdx) }
                              : item,
                          ),
                        )
                      }
                      className="text-slate-400 hover:text-rose-500"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>

            <button
              onClick={() =>
                setExercises((prev) =>
                  prev.map((item, i) =>
                    i === exIdx
                      ? {
                          ...item,
                          sets: [
                            ...item.sets,
                            {
                              setIndex: item.sets.length,
                              setType: "normal",
                              targetWeightKg:
                                item.sets[item.sets.length - 1]?.targetWeightKg ?? null,
                              targetRepsMin:
                                item.sets[item.sets.length - 1]?.targetRepsMin ?? 8,
                              targetRepsMax:
                                item.sets[item.sets.length - 1]?.targetRepsMax ?? 12,
                              targetDurationS: null,
                              targetDistanceM: null,
                              targetRpe: null,
                            },
                          ],
                        }
                      : item,
                  ),
                )
              }
              className="mt-3 w-full rounded-lg border border-dashed border-slate-300 py-1.5 text-xs font-medium text-slate-500 hover:border-blue-500 hover:text-blue-500 dark:border-slate-700"
            >
              + Add Set
            </button>
          </div>
        ))}

        <button
          onClick={() => setShowPicker(true)}
          className="inline-flex w-full items-center justify-center gap-2 rounded-xl border border-dashed border-blue-500/50 bg-blue-500/5 py-3 text-sm font-medium text-blue-600 transition hover:bg-blue-500/10 dark:text-blue-400"
        >
          <Plus className="h-4 w-4" />
          Add Exercise to Routine
        </button>
      </div>

      {showPicker && (
        <ExercisePickerModal
          onSelect={handleAddExercise}
          onClose={() => setShowPicker(false)}
        />
      )}
    </div>
  );
}
