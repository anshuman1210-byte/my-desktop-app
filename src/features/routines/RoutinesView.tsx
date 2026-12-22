import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowDown,
  ArrowUp,
  CalendarDays,
  Check,
  ClipboardList,
  Clock,
  Copy,
  Download,
  Edit3,
  Folder,
  FolderPlus,
  GripVertical,
  Link2,
  Play,
  Plus,
  Save,
  Search,
  Share2,
  Sparkles,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import {
  Exercise,
  ExerciseType,
  ipc,
  RoutineDetail,
  RoutineSet,
  SaveRoutinePayload,
  SetType,
} from "../../lib/ipc";
import {
  displayDistanceNumber,
  displayWeightNumber,
  downloadOrShareTextFile,
  extractErrorMessage,
  formatDurationInput,
  parseDistanceToMeters,
  parseDurationInput,
  parseWeightToKg,
} from "../../lib/units";
import {
  buildImportedRoutinePayload,
  buildSharedRoutinePackage,
  decodeRoutineShareInput,
  encodeRoutineShareCode,
} from "../../lib/routineShare";
import {
  buildSaveRoutinePayload,
  PROGRAM_TEMPLATES,
  ProgramTemplate,
  WEEKDAYS,
} from "../../lib/programTemplates";
import { useSettingsStore } from "../../stores/useSettingsStore";
import { useSyncStore } from "../../stores/useSyncStore";
import { toast } from "../../stores/useToastStore";
import { ExercisePickerModal } from "../../components/ui/ExercisePickerModal";
import { ConfirmDialog } from "../../components/ui/ConfirmDialog";

const ROUTINE_SET_TYPE_CYCLE: SetType[] = ["normal", "warmup", "dropset", "failure"];
const ROUTINE_SET_TYPE_BADGE: Record<SetType, { label: string; cls: string }> = {
  normal: { label: "", cls: "bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300" },
  warmup: { label: "W", cls: "bg-amber-500/15 text-amber-500" },
  dropset: { label: "D", cls: "bg-violet-500/15 text-violet-400" },
  failure: { label: "F", cls: "bg-rose-500/15 text-rose-400" },
};

export function RoutinesView({
  onStartWorkout,
}: {
  onStartWorkout: (routineId: string, deload?: boolean) => void;
}) {
  const queryClient = useQueryClient();
  const settings = useSettingsStore((s) => s.settings);
  const saveSettings = useSettingsStore((s) => s.save);
  const [selectedFolder, setSelectedFolder] = useState<string | "all">("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [editingRoutine, setEditingRoutine] = useState<RoutineDetail | "new" | null>(
    null,
  );
  const [showTemplates, setShowTemplates] = useState(false);
  const [installingProgramId, setInstallingProgramId] = useState<string | null>(null);
  const [sharingRoutine, setSharingRoutine] = useState<{
    detail: RoutineDetail;
    code: string;
    copied: boolean;
  } | null>(null);
  const [showImportModal, setShowImportModal] = useState(false);
  const [importText, setImportText] = useState("");
  const [importError, setImportError] = useState<string | null>(null);
  const [importBusy, setImportBusy] = useState(false);
  const [newFolderName, setNewFolderName] = useState("");
  const [showFolderInput, setShowFolderInput] = useState(false);
  const [renamingFolder, setRenamingFolder] = useState<{
    id: string;
    name: string;
  } | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<{
    kind: "routine" | "folder";
    id: string;
    name: string;
  } | null>(null);

  const treeQuery = useQuery({
    queryKey: ["routines"],
    queryFn: ipc.listRoutineTree,
  });

  const createFolderMut = useMutation({
    mutationFn: (name: string) => ipc.upsertRoutineFolder(null, name),
    onSuccess: (_data, name) => {
      queryClient.invalidateQueries({ queryKey: ["routines"] });
      setNewFolderName("");
      setShowFolderInput(false);
      useSyncStore.getState().scheduleSync(queryClient);
      toast.success(`Folder "${name}" created`);
    },
  });

  const renameFolderMut = useMutation({
    mutationFn: ({ id, name }: { id: string; name: string }) =>
      ipc.upsertRoutineFolder(id, name),
    onSuccess: (_data, vars) => {
      queryClient.invalidateQueries({ queryKey: ["routines"] });
      setRenamingFolder(null);
      useSyncStore.getState().scheduleSync(queryClient);
      toast.success(`Folder renamed to "${vars.name}"`);
    },
  });

  const duplicateRoutineMut = useMutation({
    mutationFn: (routineId: string) => ipc.duplicateRoutine(routineId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["routines"] });
      queryClient.invalidateQueries({ queryKey: ["bootstrap"] });
      useSyncStore.getState().scheduleSync(queryClient);
      toast.success("Routine duplicated");
    },
  });

  const deleteFolderMut = useMutation({
    mutationFn: ipc.deleteRoutineFolder,
    onSuccess: () => {
      const deletedName = confirmDelete?.name;
      queryClient.invalidateQueries({ queryKey: ["routines"] });
      setSelectedFolder("all");
      setConfirmDelete(null);
      useSyncStore.getState().scheduleSync(queryClient);
      toast.info(deletedName ? `Folder "${deletedName}" deleted` : "Folder deleted");
    },
  });

  const deleteRoutineMut = useMutation({
    mutationFn: ipc.deleteRoutine,
    onSuccess: () => {
      const deletedName = confirmDelete?.name;
      queryClient.invalidateQueries({ queryKey: ["routines"] });
      queryClient.invalidateQueries({ queryKey: ["bootstrap"] });
      setConfirmDelete(null);
      useSyncStore.getState().scheduleSync(queryClient);
      toast.info(deletedName ? `Routine "${deletedName}" deleted` : "Routine deleted");
    },
  });

  const openEditorForId = async (routineId: string) => {
    const detail = await ipc.getRoutine(routineId);
    setEditingRoutine(detail);
  };

  const weeklySchedule = settings?.weeklySchedule ?? {};

  const toggleRoutineDay = async (
    routineId: string,
    routineName: string,
    dayIndex: number,
  ) => {
    if (!settings) return;
    const key = String(dayIndex);
    const current = weeklySchedule[key] ?? [];
    const wasScheduled = current.includes(routineId);
    const nextDayList = wasScheduled
      ? current.filter((id) => id !== routineId)
      : [...current, routineId];
    const nextSchedule: Record<string, string[]> = {
      ...weeklySchedule,
      [key]: nextDayList,
    };
    if (nextDayList.length === 0) {
      delete nextSchedule[key];
    }
    await saveSettings({ ...settings, weeklySchedule: nextSchedule });
    useSyncStore.getState().scheduleSync(queryClient);
    const dayLabel = WEEKDAYS.find((d) => d.dayIndex === dayIndex)?.short ?? "day";
    toast.info(
      wasScheduled
        ? `Removed "${routineName}" from ${dayLabel}`
        : `Scheduled "${routineName}" on ${dayLabel}`,
    );
  };

  const handleInstallProgram = async (program: ProgramTemplate) => {
    setInstallingProgramId(program.id);
    try {
      const folder = await ipc.upsertRoutineFolder(null, program.folderName);
      const nextSchedule: Record<string, string[]> = { ...weeklySchedule };
      for (const tpl of program.routines) {
        const saved = await ipc.saveRoutine(buildSaveRoutinePayload(tpl, folder.id));
        for (const dayIdx of tpl.defaultDays) {
          const key = String(dayIdx);
          const list = nextSchedule[key] ?? [];
          if (!list.includes(saved.id)) {
            nextSchedule[key] = [...list, saved.id];
          }
        }
      }
      if (settings) {
        await saveSettings({ ...settings, weeklySchedule: nextSchedule });
      }
      queryClient.invalidateQueries({ queryKey: ["routines"] });
      queryClient.invalidateQueries({ queryKey: ["bootstrap"] });
      setSelectedFolder(folder.id);
      setShowTemplates(false);
      useSyncStore.getState().scheduleSync(queryClient);
      toast.success(`Installed "${program.name}" (${program.routines.length} routines)`);
    } finally {
      setInstallingProgramId(null);
    }
  };

  const openShareForId = async (routineId: string) => {
    const detail = await ipc.getRoutine(routineId);
    const code = encodeRoutineShareCode(detail);
    setSharingRoutine({ detail, code, copied: false });
  };

  const handleImportRoutine = async () => {
    setImportError(null);
    setImportBusy(true);
    try {
      const pkg = decodeRoutineShareInput(importText);
      const catalog = await ipc.searchExercises({});
      const { payload, matchedCount, skippedNames } = buildImportedRoutinePayload(
        pkg,
        catalog,
        selectedFolder === "all" ? null : selectedFolder,
      );
      if (matchedCount === 0) {
        setImportError(
          `None of the exercises (${skippedNames.join(", ")}) matched your local catalog.`,
        );
        return;
      }
      await ipc.saveRoutine(payload);
      queryClient.invalidateQueries({ queryKey: ["routines"] });
      queryClient.invalidateQueries({ queryKey: ["bootstrap"] });
      useSyncStore.getState().scheduleSync(queryClient);
      setImportText("");
      setShowImportModal(false);
      toast.success(`Imported routine "${payload.name}"`);
    } catch (err) {
      setImportError(extractErrorMessage(err, "Could not import routine"));
    } finally {
      setImportBusy(false);
    }
  };

  const allRoutines = treeQuery.data?.routines ?? [];
  const routineById = useMemo(() => {
    const map = new Map<string, (typeof allRoutines)[number]>();
    for (const r of allRoutines) {
      map.set(r.id, r);
    }
    return map;
  }, [allRoutines]);

  const scheduledDaysCount = useMemo(() => {
    return WEEKDAYS.filter((d) => {
      const ids = weeklySchedule[String(d.dayIndex)] ?? [];
      return ids.some((id) => routineById.has(id));
    }).length;
  }, [weeklySchedule, routineById]);

  const todayDayIndex = new Date().getDay();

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
          useSyncStore.getState().scheduleSync(queryClient);
          toast.success("Routine saved");
        }}
      />
    );
  }

  const folders = treeQuery.data?.folders ?? [];
  const normalizedSearch = searchQuery.trim().toLowerCase();
  const routines = allRoutines.filter((r) => {
    if (selectedFolder !== "all" && r.folderId !== selectedFolder) return false;
    if (!normalizedSearch) return true;
    return (
      r.name.toLowerCase().includes(normalizedSearch) ||
      r.exerciseNames.some((ex) => ex.toLowerCase().includes(normalizedSearch))
    );
  });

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

        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={() => setShowTemplates(true)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-blue-500/40 bg-blue-500/10 px-3 py-2 text-sm font-medium text-blue-600 hover:bg-blue-500/20 dark:text-blue-400"
          >
            <Sparkles className="h-4 w-4" />
            Program Templates
          </button>
          <button
            onClick={() => {
              setImportError(null);
              setShowImportModal(true);
            }}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
          >
            <Upload className="h-4 w-4" />
            Import
          </button>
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

      {/* 7-Day Weekly Split Overview Strip */}
      {allRoutines.length > 0 && (
        <section className="rounded-xl border border-slate-200 bg-white p-3.5 dark:border-slate-800/80 dark:bg-[#131822]">
          <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <CalendarDays className="h-4 w-4 text-blue-500" />
              <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-300">
                Weekly Split
              </h2>
            </div>
            <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
              {scheduledDaysCount > 0
                ? `${scheduledDaysCount} training ${scheduledDaysCount === 1 ? "day" : "days"} / week`
                : "Assign days below to map your weekly split"}
            </span>
          </div>
          <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4 lg:grid-cols-7">
            {WEEKDAYS.map((day) => {
              const isToday = day.dayIndex === todayDayIndex;
              const scheduled = (weeklySchedule[String(day.dayIndex)] ?? [])
                .map((id) => routineById.get(id))
                .filter((r): r is NonNullable<typeof r> => Boolean(r));
              return (
                <div
                  key={day.dayIndex}
                  className={`flex min-h-[62px] flex-col rounded-lg border px-2.5 py-2 transition ${
                    isToday
                      ? "border-blue-500/60 bg-blue-500/[0.06] dark:bg-blue-500/10"
                      : "border-slate-100 bg-slate-50/70 dark:border-slate-800/70 dark:bg-[#0B0E14]/60"
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span
                      className={`text-[11px] font-bold uppercase tracking-wider ${
                        isToday
                          ? "text-blue-600 dark:text-blue-400"
                          : "text-slate-500 dark:text-slate-400"
                      }`}
                    >
                      {day.short}
                    </span>
                    {isToday && (
                      <span className="rounded bg-blue-600 px-1.5 py-0.5 text-[9px] font-bold uppercase text-white">
                        Today
                      </span>
                    )}
                  </div>
                  <div className="mt-1.5 flex flex-1 flex-col gap-1">
                    {scheduled.length === 0 ? (
                      <span className="text-[11px] text-slate-400 dark:text-slate-600">
                        Rest
                      </span>
                    ) : (
                      scheduled.map((r) => (
                        <button
                          key={r.id}
                          type="button"
                          onClick={() => onStartWorkout(r.id, false)}
                          title={`Start "${r.name}"`}
                          className="truncate rounded-md bg-blue-500/15 px-1.5 py-0.5 text-left text-[11px] font-medium text-blue-700 transition hover:bg-blue-600 hover:text-white dark:text-blue-300 dark:hover:bg-blue-600 dark:hover:text-white"
                        >
                          {r.name}
                        </button>
                      ))
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Folder Pills + Routine Search */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={() => setSelectedFolder("all")}
            className={`rounded-lg px-3 py-1.5 text-xs font-medium transition ${
              selectedFolder === "all"
                ? "bg-blue-600 text-white"
                : "bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300"
            }`}
          >
            All Routines ({allRoutines.length})
          </button>

        {folders.map((folder) =>
          renamingFolder?.id === folder.id ? (
            <form
              key={folder.id}
              onSubmit={(e) => {
                e.preventDefault();
                if (renamingFolder.name.trim()) {
                  renameFolderMut.mutate({
                    id: folder.id,
                    name: renamingFolder.name.trim(),
                  });
                }
              }}
              className="inline-flex items-center gap-1"
            >
              <input
                type="text"
                autoFocus
                value={renamingFolder.name}
                onChange={(e) =>
                  setRenamingFolder({ id: folder.id, name: e.target.value })
                }
                onKeyDown={(e) => {
                  if (e.key === "Escape") setRenamingFolder(null);
                }}
                className="w-36 rounded-lg border border-blue-500 bg-white px-2.5 py-1 text-xs text-slate-900 focus:outline-none dark:bg-[#131822] dark:text-slate-100"
              />
              <button
                type="submit"
                className="rounded-lg bg-blue-600 px-2 py-1 text-xs font-medium text-white"
              >
                Save
              </button>
              <button
                type="button"
                onClick={() => setRenamingFolder(null)}
                className="rounded-lg p-1 text-slate-400 hover:text-slate-600"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </form>
          ) : (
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
                title="Rename folder"
                onClick={() => setRenamingFolder({ id: folder.id, name: folder.name })}
                className="border-l border-slate-200 bg-slate-100 px-1.5 py-1.5 text-slate-400 hover:text-blue-500 dark:border-slate-700 dark:bg-slate-800"
              >
                <Edit3 className="h-3 w-3" />
              </button>
              <button
                title="Delete folder"
                onClick={() =>
                  setConfirmDelete({ kind: "folder", id: folder.id, name: folder.name })
                }
                className="rounded-r-lg border-l border-slate-200 bg-slate-100 px-1.5 py-1.5 text-slate-400 hover:text-rose-500 dark:border-slate-700 dark:bg-slate-800"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          ),
        )}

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

        {allRoutines.length > 0 && (
          <div className="relative w-full sm:w-64">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Filter routines or exercises..."
              className="w-full rounded-lg border border-slate-200 bg-white py-1.5 pl-8 pr-7 text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-500 focus:outline-none dark:border-slate-800 dark:bg-[#131822] dark:text-slate-100"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery("")}
                aria-label="Clear routine search"
                className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-0.5 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        )}
      </div>

      {/* Routine Cards Grid */}
      {routines.length === 0 ? (
        normalizedSearch ? (
          <div className="flex flex-1 flex-col items-center justify-center rounded-2xl border border-dashed border-slate-300 p-10 text-center dark:border-slate-800">
            <Search className="h-8 w-8 text-slate-400" />
            <h3 className="mt-3 text-base font-semibold text-slate-800 dark:text-slate-200">
              No routines match "{searchQuery.trim()}"
            </h3>
            <p className="mt-1 text-xs text-slate-500">
              Try a different keyword or switch back to All Routines.
            </p>
            <button
              type="button"
              onClick={() => {
                setSearchQuery("");
                setSelectedFolder("all");
              }}
              className="mt-4 inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              <X className="h-3.5 w-3.5" />
              Clear Search
            </button>
          </div>
        ) : (
        <div className="flex flex-1 flex-col items-center justify-center rounded-2xl border border-dashed border-slate-300 p-12 text-center dark:border-slate-800">
          <ClipboardList className="h-9 w-9 text-slate-400" />
          <h3 className="mt-3 text-base font-semibold text-slate-800 dark:text-slate-200">
            No routines yet
          </h3>
          <p className="mt-1 max-w-sm text-xs text-slate-500">
            Build reusable templates with target sets, rep ranges, and rest timers to speed up your training sessions.
          </p>
          <div className="mt-4 flex flex-wrap items-center justify-center gap-2.5">
            <button
              onClick={() => setShowTemplates(true)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-blue-500/40 bg-blue-500/10 px-4 py-2 text-sm font-medium text-blue-600 hover:bg-blue-500/20 dark:text-blue-400"
            >
              <Sparkles className="h-4 w-4" />
              Browse Starter Programs
            </button>
            <button
              onClick={() => setEditingRoutine("new")}
              className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-500"
            >
              <Plus className="h-4 w-4" />
              Create Custom Routine
            </button>
          </div>
        </div>
        )
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          {routines.map((routine) => {
            const estMinutes = Math.max(10, Math.round(routine.totalSets * 2.5));
            return (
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
                    <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-slate-500">
                      <span>
                        {routine.exerciseNames.length} exercises · {routine.totalSets} sets
                      </span>
                      <span className="inline-flex items-center gap-0.5 rounded-md bg-slate-100 px-1.5 py-0.5 text-[11px] font-medium text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                        <Clock className="h-3 w-3 text-blue-500" />
                        ~{estMinutes}m
                      </span>
                    </div>
                  </div>
                  <div className="flex items-center gap-1">
                    <button
                      onClick={() => void openShareForId(routine.id)}
                      className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-blue-500 dark:hover:bg-slate-800"
                      title="Share routine code or JSON"
                    >
                      <Share2 className="h-4 w-4" />
                    </button>
                    <button
                      onClick={() => duplicateRoutineMut.mutate(routine.id)}
                      disabled={duplicateRoutineMut.isPending}
                      className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-blue-500 dark:hover:bg-slate-800"
                      title="Duplicate routine"
                    >
                      <Copy className="h-4 w-4" />
                    </button>
                    <button
                      onClick={() => openEditorForId(routine.id)}
                      className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
                      title="Edit routine"
                    >
                      <Edit3 className="h-4 w-4" />
                    </button>
                    <button
                      onClick={() =>
                        setConfirmDelete({
                          kind: "routine",
                          id: routine.id,
                          name: routine.name,
                        })
                      }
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
                {/* Weekly Split Day Pills */}
                <div className="mt-4 flex items-center justify-between gap-1.5 border-t border-slate-100 pt-3 dark:border-slate-800/70">
                  <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                    Schedule
                  </span>
                  <div className="flex items-center gap-1">
                    {WEEKDAYS.map((d) => {
                      const activeDay = (weeklySchedule[String(d.dayIndex)] ?? []).includes(
                        routine.id,
                      );
                      return (
                        <button
                          key={d.dayIndex}
                          type="button"
                          onClick={() =>
                            void toggleRoutineDay(routine.id, routine.name, d.dayIndex)
                          }
                          title={`Schedule ${routine.name} on ${d.short}`}
                          className={`flex h-6 w-6 items-center justify-center rounded-md text-[10px] font-bold transition ${
                            activeDay
                              ? "bg-blue-600 text-white"
                              : "bg-slate-100 text-slate-500 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-400 dark:hover:bg-slate-700"
                          }`}
                        >
                          {d.letter}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              <div className="mt-4 flex items-center gap-2">
                <button
                  onClick={() => onStartWorkout(routine.id, false)}
                  className="inline-flex flex-1 items-center justify-center gap-2 rounded-lg bg-blue-600 px-3 py-2 text-sm font-medium text-white transition hover:bg-blue-500"
                >
                  <Play className="h-4 w-4" />
                  Start Workout
                </button>
                <button
                  type="button"
                  onClick={() => onStartWorkout(routine.id, true)}
                  title="Start as Deload session (−25% weight, −1 working set, RPE 6.5 target)"
                  className="shrink-0 rounded-lg border border-emerald-500/35 bg-emerald-500/10 px-2.5 py-2 text-xs font-semibold text-emerald-600 transition hover:bg-emerald-500/20 dark:text-emerald-400"
                >
                  Deload
                </button>
              </div>
            </div>
            );
          })}
        </div>
      )}

      {sharingRoutine && (
        <div
          onClick={() => setSharingRoutine(null)}
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 p-0 backdrop-blur-xs sm:items-center sm:p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="safe-bottom-sheet max-h-[90dvh] w-full max-w-lg overflow-y-auto rounded-t-2xl border border-slate-200 bg-white p-5 shadow-2xl sm:rounded-2xl dark:border-slate-800 dark:bg-[#131822]"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Share2 className="h-4 w-4 text-blue-500" />
                <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                  Share "{sharingRoutine.detail.name}"
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setSharingRoutine(null)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <p className="mt-1 text-xs text-slate-500">
              Send this share code to a friend or paste it into another IronLog profile via{" "}
              <strong>Routines → Import</strong>.
            </p>
            <textarea
              readOnly
              rows={4}
              value={sharingRoutine.code}
              onFocus={(e) => e.currentTarget.select()}
              className="mt-3 w-full rounded-xl border border-slate-200 bg-slate-50 p-3 font-mono text-[11px] text-slate-700 focus:outline-none dark:border-slate-700 dark:bg-[#0B0E14] dark:text-slate-300"
            />
            <div className="mt-4 flex flex-wrap items-center justify-end gap-2">
              <button
                type="button"
                onClick={async () => {
                  const pkg = buildSharedRoutinePackage(sharingRoutine.detail);
                  const slug = sharingRoutine.detail.name
                    .toLowerCase()
                    .replace(/[^a-z0-9]+/g, "-")
                    .replace(/(^-|-$)/g, "");
                  await downloadOrShareTextFile(
                    JSON.stringify(pkg, null, 2),
                    `${slug || "routine"}.ironlog-routine.json`,
                    "application/json",
                  );
                }}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                <Download className="h-3.5 w-3.5" />
                Share / Export .json
              </button>
              <button
                type="button"
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(sharingRoutine.code);
                    setSharingRoutine((prev) => (prev ? { ...prev, copied: true } : null));
                    toast.success("Routine share code copied to clipboard");
                    window.setTimeout(() => {
                      setSharingRoutine((prev) => (prev ? { ...prev, copied: false } : null));
                    }, 1800);
                  } catch {
                    // user can copy directly from textarea
                  }
                }}
                className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-blue-500"
              >
                {sharingRoutine.copied ? (
                  <>
                    <Check className="h-3.5 w-3.5" />
                    Copied!
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5" />
                    Copy Share Code
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {showImportModal && (
        <div
          onClick={() => !importBusy && setShowImportModal(false)}
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 p-0 backdrop-blur-xs sm:items-center sm:p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="safe-bottom-sheet max-h-[90dvh] w-full max-w-lg overflow-y-auto rounded-t-2xl border border-slate-200 bg-white p-5 shadow-2xl sm:rounded-2xl dark:border-slate-800 dark:bg-[#131822]"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Upload className="h-4 w-4 text-blue-500" />
                <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                  Import Shared Routine
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setShowImportModal(false)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <p className="mt-1 text-xs text-slate-500">
              Paste an <code className="font-mono">IRONLOG-R1:...</code> share code or load an
              exported <code className="font-mono">.json</code> routine file.
            </p>

            <div className="mt-3">
              <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-600 hover:border-blue-500/50 hover:text-blue-500 dark:border-slate-700 dark:bg-[#0B0E14] dark:text-slate-300">
                <Upload className="h-3.5 w-3.5" />
                Load .json File
                <input
                  type="file"
                  accept=".json,application/json"
                  className="hidden"
                  onChange={async (e) => {
                    const file = e.target.files?.[0];
                    if (!file) return;
                    const text = await file.text();
                    setImportText(text);
                    setImportError(null);
                  }}
                />
              </label>
            </div>

            <textarea
              rows={5}
              value={importText}
              onChange={(e) => {
                setImportText(e.target.value);
                setImportError(null);
              }}
              placeholder="Paste IRONLOG-R1:... share code or JSON here"
              className="mt-2.5 w-full rounded-xl border border-slate-200 bg-slate-50 p-3 font-mono text-[11px] text-slate-800 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-[#0B0E14] dark:text-slate-200"
            />

            {importError && (
              <p className="mt-2 text-xs font-medium text-rose-500">{importError}</p>
            )}

            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowImportModal(false)}
                className="rounded-lg border border-slate-200 px-3 py-2 text-xs font-medium text-slate-600 dark:border-slate-700 dark:text-slate-300"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={!importText.trim() || importBusy}
                onClick={() => void handleImportRoutine()}
                className="rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-500 disabled:opacity-50"
              >
                {importBusy ? "Importing..." : "Import Routine"}
              </button>
            </div>
          </div>
        </div>
      )}

      {showTemplates && (
        <div
          onClick={() => !installingProgramId && setShowTemplates(false)}
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 p-0 backdrop-blur-xs sm:items-center sm:p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="safe-bottom-sheet flex max-h-[90dvh] w-full max-w-2xl flex-col overflow-hidden rounded-t-2xl border border-slate-200 bg-white shadow-2xl sm:max-h-[85dvh] sm:rounded-2xl dark:border-slate-800 dark:bg-[#131822]"
          >
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4 dark:border-slate-800">
              <div>
                <h2 className="flex items-center gap-2 text-base font-semibold text-slate-900 dark:text-slate-100">
                  <Sparkles className="h-4 w-4 text-blue-500" />
                  Starter Program Templates
                </h2>
                <p className="mt-0.5 text-xs text-slate-500">
                  Install a complete split with folders, exercises, target sets, and weekly schedule in one click.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowTemplates(false)}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="grid flex-1 grid-cols-1 gap-3.5 overflow-y-auto p-5 sm:grid-cols-2">
              {PROGRAM_TEMPLATES.map((prog) => {
                const installing = installingProgramId === prog.id;
                return (
                  <div
                    key={prog.id}
                    className="flex flex-col justify-between rounded-xl border border-slate-200 bg-slate-50 p-4 dark:border-slate-800 dark:bg-[#0B0E14]"
                  >
                    <div>
                      <div className="flex items-center justify-between gap-2">
                        <span className="rounded-full bg-blue-500/15 px-2 py-0.5 text-[10px] font-semibold text-blue-500">
                          {prog.tag}
                        </span>
                        <span className="text-[11px] font-medium text-slate-500">
                          {prog.daysPerWeek}
                        </span>
                      </div>
                      <h3 className="mt-2 text-sm font-bold text-slate-900 dark:text-slate-100">
                        {prog.name}
                      </h3>
                      <p className="mt-1 text-xs leading-relaxed text-slate-500">
                        {prog.description}
                      </p>
                      <div className="mt-3 flex flex-wrap gap-1">
                        {prog.routines.map((rt) => (
                          <span
                            key={rt.name}
                            className="rounded-md bg-white px-2 py-0.5 text-[11px] font-medium text-slate-600 dark:bg-[#131822] dark:text-slate-300"
                          >
                            {rt.name}
                          </span>
                        ))}
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={installingProgramId !== null}
                      onClick={() => void handleInstallProgram(prog)}
                      className="mt-4 w-full rounded-lg bg-blue-600 py-2 text-xs font-semibold text-white hover:bg-blue-500 disabled:opacity-60"
                    >
                      {installing
                        ? "Installing..."
                        : `Install ${prog.routines.length} Routines`}
                    </button>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {confirmDelete && (
        <ConfirmDialog
          title={
            confirmDelete.kind === "routine" ? "Delete Routine?" : "Delete Folder?"
          }
          description={
            confirmDelete.kind === "routine"
              ? `Permanently delete the routine "${confirmDelete.name}"? Past completed workouts using this routine will not be affected.`
              : `Delete the folder "${confirmDelete.name}"? Routines inside it will be kept and moved out of the folder.`
          }
          confirmLabel={
            confirmDelete.kind === "routine" ? "Delete Routine" : "Delete Folder"
          }
          isPending={deleteRoutineMut.isPending || deleteFolderMut.isPending}
          onCancel={() => setConfirmDelete(null)}
          onConfirm={() => {
            if (confirmDelete.kind === "routine") {
              deleteRoutineMut.mutate(confirmDelete.id);
            } else {
              deleteFolderMut.mutate(confirmDelete.id);
            }
          }}
        />
      )}
    </div>
  );
}

interface DraftRoutineExercise {
  exerciseId: string;
  exerciseName: string;
  exerciseType: ExerciseType;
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
  const settings = useSettingsStore((s) => s.settings);
  const unit = settings?.units.weight ?? "kg";
  const distanceUnit = settings?.units.distance ?? "km";
  const [name, setName] = useState(initial?.name ?? "");
  const [folderId, setFolderId] = useState<string>(
    initial?.folderId ?? defaultFolderId ?? "",
  );
  const [notes, setNotes] = useState(initial?.notes ?? "");
  const [exercises, setExercises] = useState<DraftRoutineExercise[]>(
    initial?.exercises.map((e) => ({
      exerciseId: e.exerciseId,
      exerciseName: e.exerciseName,
      exerciseType: e.exerciseType,
      restSeconds: e.restSeconds,
      supersetId: e.supersetId,
      notes: e.notes,
      sets: e.sets,
    })) ?? [],
  );
  const [showPicker, setShowPicker] = useState(false);
  const [dragIdx, setDragIdx] = useState<number | null>(null);
  const [dragOverIdx, setDragOverIdx] = useState<number | null>(null);

  const saveMut = useMutation({
    mutationFn: (payload: SaveRoutinePayload) => ipc.saveRoutine(payload),
    onSuccess: onSaved,
  });

  const handleAddExercise = (ex: Exercise) => {
    const isDuration = ex.exerciseType === "duration";
    const isDistDur = ex.exerciseType === "distance_duration";
    setExercises((prev) => [
      ...prev,
      {
        exerciseId: ex.id,
        exerciseName: ex.name,
        exerciseType: ex.exerciseType,
        restSeconds: ex.defaultRestSec ?? 90,
        supersetId: null,
        notes: null,
        sets: [0, 1, 2].map((idx) => ({
          setIndex: idx,
          setType: "normal",
          targetWeightKg: null,
          targetRepsMin: isDuration || isDistDur ? null : 8,
          targetRepsMax: isDuration || isDistDur ? null : 12,
          targetDurationS: isDuration ? 60 : isDistDur ? 300 : null,
          targetDistanceM: isDistDur ? 1000 : null,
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

  const toggleSuperset = (idx: number) => {
    setExercises((prev) => {
      const next = prev.map((e) => ({ ...e }));
      const current = next[idx];
      if (!current) return prev;
      if (current.supersetId) {
        current.supersetId = null;
      } else if (idx + 1 < next.length) {
        const token = next[idx + 1].supersetId ?? `ss-${Date.now()}-${idx}`;
        current.supersetId = token;
        next[idx + 1].supersetId = token;
      } else if (idx > 0) {
        const token = next[idx - 1].supersetId ?? `ss-${Date.now()}-${idx}`;
        next[idx - 1].supersetId = token;
        current.supersetId = token;
      }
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
    if (!name.trim() || saveMut.isPending) return;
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

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "s") {
        e.preventDefault();
        handleSave();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  });

  const totalEditorSets = exercises.reduce((acc, ex) => acc + ex.sets.length, 0);
  const estEditorMinutes = useMemo(() => {
    if (totalEditorSets === 0) return 0;
    const totalSec = exercises.reduce((acc, ex) => {
      const rest = ex.restSeconds ?? 90;
      return acc + ex.sets.length * (45 + rest);
    }, 0);
    return Math.max(5, Math.round(totalSec / 60));
  }, [exercises, totalEditorSets]);

  return (
    <div className="mx-auto flex h-full max-w-4xl flex-col gap-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-xl font-semibold text-slate-900 dark:text-slate-100">
            {initial ? "Edit Routine" : "New Routine"}
          </h1>
          <p className="mt-0.5 flex items-center gap-1.5 text-xs text-slate-500">
            <span>
              {exercises.length} exercise{exercises.length === 1 ? "" : "s"} · {totalEditorSets}{" "}
              set{totalEditorSets === 1 ? "" : "s"}
            </span>
            {estEditorMinutes > 0 && (
              <span className="inline-flex items-center gap-0.5 rounded bg-slate-100 px-1.5 py-0.5 text-[11px] font-medium text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                <Clock className="h-3 w-3 text-blue-500" />~{estEditorMinutes}m
              </span>
            )}
          </p>
        </div>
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
            title="Save Routine (⌘S / Ctrl+S)"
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
            draggable
            onDragStart={(e) => {
              setDragIdx(exIdx);
              e.dataTransfer.effectAllowed = "move";
            }}
            onDragOver={(e) => {
              if (dragIdx === null || dragIdx === exIdx) return;
              e.preventDefault();
              e.dataTransfer.dropEffect = "move";
              if (dragOverIdx !== exIdx) setDragOverIdx(exIdx);
            }}
            onDragLeave={() => {
              if (dragOverIdx === exIdx) setDragOverIdx(null);
            }}
            onDrop={(e) => {
              e.preventDefault();
              if (dragIdx !== null && dragIdx !== exIdx) {
                setExercises((prev) => {
                  const next = [...prev];
                  const [moved] = next.splice(dragIdx, 1);
                  next.splice(exIdx, 0, moved);
                  return next;
                });
              }
              setDragIdx(null);
              setDragOverIdx(null);
            }}
            onDragEnd={() => {
              setDragIdx(null);
              setDragOverIdx(null);
            }}
            className={`rounded-xl border bg-white p-4 transition dark:bg-[#131822] ${
              dragIdx === exIdx ? "opacity-55" : ""
            } ${dragOverIdx === exIdx ? "ring-2 ring-blue-500" : ""} ${
              ex.supersetId
                ? "border-l-4 border-slate-200 border-l-violet-500 dark:border-slate-800 dark:border-l-violet-500"
                : "border-slate-200 dark:border-slate-800/80"
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span
                  title="Drag to reorder exercise"
                  className="cursor-grab text-slate-400 hover:text-slate-600 active:cursor-grabbing dark:text-slate-600 dark:hover:text-slate-300"
                >
                  <GripVertical className="h-4 w-4" />
                </span>
                <span className="font-semibold text-blue-600 dark:text-blue-400">
                  {ex.exerciseName}
                </span>
                {ex.supersetId && (
                  <span className="rounded bg-violet-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-violet-400">
                    Superset
                  </span>
                )}
              </div>
              <div className="flex items-center gap-1.5">
                <label className="flex items-center gap-1 text-xs text-slate-500">
                  Rest:
                  <input
                    type="number"
                    inputMode="numeric"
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
                  type="button"
                  onClick={() => toggleSuperset(exIdx)}
                  title={ex.supersetId ? "Unlink superset" : "Superset with adjacent exercise"}
                  className={`rounded p-1 ${
                    ex.supersetId
                      ? "bg-violet-500/15 text-violet-400"
                      : "text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
                  }`}
                >
                  <Link2 className="h-3.5 w-3.5" />
                </button>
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

            <input
              type="text"
              value={ex.notes ?? ""}
              onChange={(e) =>
                setExercises((prev) =>
                  prev.map((item, i) =>
                    i === exIdx ? { ...item, notes: e.target.value || null } : item,
                  ),
                )
              }
              placeholder="Exercise notes / form cues (carried into every workout)..."
              className="mt-2 w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs text-slate-700 placeholder:text-slate-400 focus:border-blue-500 focus:outline-none dark:border-slate-700/80 dark:bg-[#0B0E14] dark:text-slate-300"
            />

            <div className="mt-3 space-y-1.5">
              <div className="grid grid-cols-12 gap-2 px-1 text-[11px] font-medium uppercase text-slate-500">
                <div className="col-span-1 text-center">Set</div>
                {ex.exerciseType === "bodyweight_reps" ? (
                  <>
                    <div className="col-span-4">Min Reps</div>
                    <div className="col-span-4">Max Reps</div>
                  </>
                ) : ex.exerciseType === "duration" ? (
                  <div className="col-span-8">Target Time (s or m:ss)</div>
                ) : ex.exerciseType === "distance_duration" ? (
                  <>
                    <div className="col-span-4">Target ({distanceUnit})</div>
                    <div className="col-span-4">Target Time (m:ss)</div>
                  </>
                ) : (
                  <>
                    <div className="col-span-3">
                      {ex.exerciseType === "bodyweight_weighted"
                        ? `Target (+${unit})`
                        : ex.exerciseType === "bodyweight_assisted"
                          ? `Assist (-${unit})`
                          : `Target (${unit})`}
                    </div>
                    <div className="col-span-2">Min</div>
                    <div className="col-span-3">Max Reps</div>
                  </>
                )}
                <div className="col-span-2">RPE</div>
                <div className="col-span-1" />
              </div>

              {ex.sets.map((s, sIdx) => {
                const badge = ROUTINE_SET_TYPE_BADGE[s.setType] ?? ROUTINE_SET_TYPE_BADGE.normal;
                return (
                <div key={`${exIdx}-${sIdx}-${unit}-${distanceUnit}`} className="grid grid-cols-12 items-center gap-2">
                  <div className="col-span-1 text-center">
                    <button
                      type="button"
                      title="Click to cycle Normal / Warm-up / Drop / Failure"
                      onClick={() => {
                        const currIdx = ROUTINE_SET_TYPE_CYCLE.indexOf(s.setType);
                        const nextType =
                          ROUTINE_SET_TYPE_CYCLE[
                            (currIdx + 1) % ROUTINE_SET_TYPE_CYCLE.length
                          ];
                        updateSet(exIdx, sIdx, { setType: nextType });
                      }}
                      className={`inline-flex h-6 w-6 items-center justify-center rounded text-xs font-bold ${badge.cls}`}
                    >
                      {badge.label || sIdx + 1}
                    </button>
                  </div>
                  {ex.exerciseType === "bodyweight_reps" ? (
                    <>
                      <div className="col-span-4">
                        <input
                          type="number"
                          inputMode="numeric"
                          min={0}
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
                      <div className="col-span-4">
                        <input
                          type="number"
                          inputMode="numeric"
                          min={0}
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
                    </>
                  ) : ex.exerciseType === "duration" ? (
                    <div className="col-span-8">
                      <input
                        type="text"
                        inputMode="decimal"
                        defaultValue={formatDurationInput(s.targetDurationS)}
                        onBlur={(e) =>
                          updateSet(exIdx, sIdx, {
                            targetDurationS: parseDurationInput(e.target.value),
                          })
                        }
                        placeholder="e.g. 60 or 1:30"
                        className="w-full rounded-md border border-slate-200 bg-slate-50 px-2 py-1 text-xs dark:border-slate-700 dark:bg-[#0B0E14]"
                      />
                    </div>
                  ) : ex.exerciseType === "distance_duration" ? (
                    <>
                      <div className="col-span-4">
                        <input
                          type="number"
                          inputMode="decimal"
                          min={0}
                          step="0.1"
                          defaultValue={displayDistanceNumber(s.targetDistanceM, distanceUnit)}
                          onBlur={(e) =>
                            updateSet(exIdx, sIdx, {
                              targetDistanceM: parseDistanceToMeters(
                                e.target.value,
                                distanceUnit,
                              ),
                            })
                          }
                          placeholder="1.0"
                          className="w-full rounded-md border border-slate-200 bg-slate-50 px-2 py-1 text-xs dark:border-slate-700 dark:bg-[#0B0E14]"
                        />
                      </div>
                      <div className="col-span-4">
                        <input
                          type="text"
                          inputMode="decimal"
                          defaultValue={formatDurationInput(s.targetDurationS)}
                          onBlur={(e) =>
                            updateSet(exIdx, sIdx, {
                              targetDurationS: parseDurationInput(e.target.value),
                            })
                          }
                          placeholder="e.g. 5:00"
                          className="w-full rounded-md border border-slate-200 bg-slate-50 px-2 py-1 text-xs dark:border-slate-700 dark:bg-[#0B0E14]"
                        />
                      </div>
                    </>
                  ) : (
                    <>
                      <div className="col-span-3">
                        <input
                          type="number"
                          inputMode="decimal"
                          min={0}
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
                      <div className="col-span-2">
                        <input
                          type="number"
                          inputMode="numeric"
                          min={0}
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
                          inputMode="numeric"
                          min={0}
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
                    </>
                  )}
                  <div className="col-span-2">
                    <input
                      type="number"
                      inputMode="decimal"
                      min={5}
                      max={10}
                      step={0.5}
                      value={s.targetRpe ?? ""}
                      onChange={(e) => {
                        const raw = e.target.value;
                        if (!raw) {
                          updateSet(exIdx, sIdx, { targetRpe: null });
                        } else {
                          const num = Number(raw);
                          if (!Number.isNaN(num) && num >= 5 && num <= 10) {
                            updateSet(exIdx, sIdx, { targetRpe: num });
                          }
                        }
                      }}
                      placeholder="—"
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
                );
              })}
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
                                item.sets[item.sets.length - 1]?.targetRepsMin ??
                                (item.exerciseType === "duration" ||
                                item.exerciseType === "distance_duration"
                                  ? null
                                  : 8),
                              targetRepsMax:
                                item.sets[item.sets.length - 1]?.targetRepsMax ??
                                (item.exerciseType === "duration" ||
                                item.exerciseType === "distance_duration"
                                  ? null
                                  : 12),
                              targetDurationS:
                                item.sets[item.sets.length - 1]?.targetDurationS ??
                                (item.exerciseType === "duration" ? 60 : null),
                              targetDistanceM:
                                item.sets[item.sets.length - 1]?.targetDistanceM ?? null,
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
