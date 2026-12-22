import { useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  BarChart3,
  Calculator,
  ClipboardList,
  Cloud,
  Dumbbell,
  Keyboard,
  Moon,
  Play,
  Ruler,
  Search,
  Settings,
  Sun,
  Timer,
  User,
  Users,
} from "lucide-react";
import { Exercise, ipc } from "../../lib/ipc";
import { formatEquipment } from "../../lib/units";

type NavKey =
  | "logger"
  | "routines"
  | "exercises"
  | "analytics"
  | "measurements"
  | "profile"
  | "settings";

interface PaletteItem {
  id: string;
  group: string;
  label: string;
  sublabel?: string;
  icon: typeof Play;
  onSelect: () => void;
}

export function CommandPalette({
  onClose,
  onNavigate,
  onStartEmptyWorkout,
  onStartRoutine,
  onOpenPlateCalc,
  onOpenShortcuts,
  onToggleTheme,
  currentTheme,
  onStartRestTimer,
  onSyncNow,
  isCloudSignedIn,
  onPreviewExercise,
  onSwitchProfile,
}: {
  onClose: () => void;
  onNavigate: (nav: NavKey) => void;
  onStartEmptyWorkout: () => void;
  onStartRoutine: (routineId: string) => void;
  onOpenPlateCalc: () => void;
  onOpenShortcuts: () => void;
  onToggleTheme: () => void;
  currentTheme: "dark" | "light";
  onStartRestTimer: (seconds: number) => void;
  onSyncNow?: () => void;
  isCloudSignedIn?: boolean;
  onPreviewExercise: (exercise: Exercise) => void;
  onSwitchProfile: (profileId: string) => void;
}) {
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);

  const routinesQuery = useQuery({
    queryKey: ["routines"],
    queryFn: ipc.listRoutineTree,
  });

  const profilesQuery = useQuery({
    queryKey: ["profiles"],
    queryFn: ipc.listProfiles,
  });

  const exercisesQuery = useQuery({
    queryKey: ["exercises", "", "", ""],
    queryFn: () => ipc.searchExercises({}),
  });

  const items = useMemo<PaletteItem[]>(() => {
    const base: PaletteItem[] = [
      {
        id: "action-empty-workout",
        group: "Actions",
        label: "Start Empty Workout",
        sublabel: "Open Live Workout Logger immediately",
        icon: Play,
        onSelect: () => {
          onStartEmptyWorkout();
          onClose();
        },
      },
      {
        id: "action-plate-calc",
        group: "Tools",
        label: "Open Strength & Plate Calculator",
        sublabel: "Compute barbell plates, 1RM & % training zones",
        icon: Calculator,
        onSelect: () => {
          onClose();
          onOpenPlateCalc();
        },
      },
      {
        id: "action-toggle-theme",
        group: "Actions",
        label:
          currentTheme === "dark" ? "Switch to Light Mode" : "Switch to Dark Mode",
        sublabel: "Toggle app color theme immediately",
        icon: currentTheme === "dark" ? Sun : Moon,
        onSelect: () => {
          onToggleTheme();
          onClose();
        },
      },
      {
        id: "action-shortcuts",
        group: "Tools",
        label: "Keyboard Shortcuts Cheat Sheet",
        sublabel: "View global & workout hotkeys (?)",
        icon: Keyboard,
        onSelect: () => {
          onClose();
          onOpenShortcuts();
        },
      },
      ...(isCloudSignedIn && onSyncNow
        ? [
            {
              id: "action-sync-now",
              group: "Actions",
              label: "Sync Now with Supabase Cloud",
              sublabel: "Push & pull latest workouts, routines, and measurements",
              icon: Cloud,
              onSelect: () => {
                onSyncNow();
                onClose();
              },
            },
          ]
        : []),
      ...[60, 90, 120].map((sec) => ({
        id: `action-rest-${sec}`,
        group: "Rest Timer",
        label: `Start ${sec}s Rest Timer`,
        sublabel: `Launch countdown (${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, "0")})`,
        icon: Timer,
        onSelect: () => {
          onStartRestTimer(sec);
          onClose();
        },
      })),
      {
        id: "nav-logger",
        group: "Navigate",
        label: "Workout Logger & History",
        icon: Play,
        onSelect: () => {
          onNavigate("logger");
          onClose();
        },
      },
      {
        id: "nav-routines",
        group: "Navigate",
        label: "Routine Planner",
        icon: ClipboardList,
        onSelect: () => {
          onNavigate("routines");
          onClose();
        },
      },
      {
        id: "nav-exercises",
        group: "Navigate",
        label: "Exercise Library",
        icon: Dumbbell,
        onSelect: () => {
          onNavigate("exercises");
          onClose();
        },
      },
      {
        id: "nav-analytics",
        group: "Navigate",
        label: "Analytics & Progress",
        icon: BarChart3,
        onSelect: () => {
          onNavigate("analytics");
          onClose();
        },
      },
      {
        id: "nav-measurements",
        group: "Navigate",
        label: "Body Measurements & Photos",
        icon: Ruler,
        onSelect: () => {
          onNavigate("measurements");
          onClose();
        },
      },
      {
        id: "nav-profile",
        group: "Navigate",
        label: "Athlete Profile & Local Profiles",
        icon: User,
        onSelect: () => {
          onNavigate("profile");
          onClose();
        },
      },
      {
        id: "nav-settings",
        group: "Navigate",
        label: "Settings, Backups & CSV Import",
        icon: Settings,
        onSelect: () => {
          onNavigate("settings");
          onClose();
        },
      },
    ];

    const routineItems: PaletteItem[] = (routinesQuery.data?.routines ?? []).map(
      (r) => ({
        id: `routine-${r.id}`,
        group: "Launch Routine",
        label: r.name,
        sublabel: `${r.exerciseNames.length} exercises · ${r.totalSets} sets`,
        icon: Play,
        onSelect: () => {
          onStartRoutine(r.id);
          onClose();
        },
      }),
    );

    const profileItems: PaletteItem[] = (profilesQuery.data?.profiles ?? [])
      .filter((p) => p.id !== profilesQuery.data?.activeProfileId)
      .map((p) => ({
        id: `profile-${p.id}`,
        group: "Switch Profile",
        label: `Switch to ${p.name}`,
        sublabel: p.trainingGoal.replace("_", " "),
        icon: Users,
        onSelect: () => {
          onSwitchProfile(p.id);
          onClose();
        },
      }));

    const q = query.trim().toLowerCase();
    const exerciseItems: PaletteItem[] =
      q.length >= 2
        ? (exercisesQuery.data ?? [])
            .filter((ex) => ex.name.toLowerCase().includes(q))
            .slice(0, 8)
            .map((ex) => ({
              id: `exercise-${ex.id}`,
              group: "Form Guide",
              label: ex.name,
              sublabel: formatEquipment(ex.equipment),
              icon: Dumbbell,
              onSelect: () => {
                onClose();
                onPreviewExercise(ex);
              },
            }))
        : [];

    const all = [...base, ...routineItems, ...profileItems];
    if (!q) return all;
    const filteredBase = all.filter(
      (item) =>
        item.label.toLowerCase().includes(q) ||
        (item.sublabel?.toLowerCase().includes(q) ?? false) ||
        item.group.toLowerCase().includes(q),
    );
    return [...filteredBase, ...exerciseItems];
  }, [
    query,
    routinesQuery.data,
    profilesQuery.data,
    exercisesQuery.data,
    onClose,
    onNavigate,
    onStartEmptyWorkout,
    onStartRoutine,
    onOpenPlateCalc,
    onOpenShortcuts,
    onToggleTheme,
    currentTheme,
    onStartRestTimer,
    onSyncNow,
    isCloudSignedIn,
    onPreviewExercise,
    onSwitchProfile,
  ]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      } else if (e.key === "ArrowDown") {
        e.preventDefault();
        setActiveIndex((i) => (items.length ? (i + 1) % items.length : 0));
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        setActiveIndex((i) =>
          items.length ? (i - 1 + items.length) % items.length : 0,
        );
      } else if (e.key === "Enter" && items[activeIndex]) {
        e.preventDefault();
        items[activeIndex].onSelect();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [items, activeIndex, onClose]);

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/60 px-3 pt-[calc(env(safe-area-inset-top,0px)+1rem)] backdrop-blur-xs sm:px-4 sm:pt-24"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label="Quick Jump Command Palette"
        className="w-full max-w-lg overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-[#131822]"
      >
        <div className="flex items-center gap-3 border-b border-slate-200 px-4 py-3 dark:border-slate-800">
          <Search className="h-4 w-4 shrink-0 text-slate-400" />
          <input
            type="text"
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Jump to a view, exercise, plates, or profile..."
            className="w-full bg-transparent text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none dark:text-slate-100"
          />
          <kbd className="hidden rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-500 sm:inline-block dark:bg-slate-800">
            ESC
          </kbd>
        </div>

        <div className="max-h-[65dvh] overflow-y-auto p-2 sm:max-h-80">
          {items.length === 0 ? (
            <div className="p-6 text-center text-xs text-slate-500">
              No matching commands
            </div>
          ) : (
            items.map((item, idx) => {
              const Icon = item.icon;
              const active = idx === activeIndex;
              return (
                <button
                  key={item.id}
                  onMouseEnter={() => setActiveIndex(idx)}
                  onClick={item.onSelect}
                  className={`flex w-full items-center justify-between rounded-lg px-3 py-2 text-left text-sm transition ${
                    active
                      ? "bg-blue-600 text-white"
                      : "text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800"
                  }`}
                >
                  <span className="flex items-center gap-2.5">
                    <Icon className="h-4 w-4 opacity-80" />
                    <span>
                      <span className="font-medium">{item.label}</span>
                      {item.sublabel && (
                        <span
                          className={`ml-2 text-xs ${
                            active ? "text-blue-100" : "text-slate-400"
                          }`}
                        >
                          {item.sublabel}
                        </span>
                      )}
                    </span>
                  </span>
                  <span
                    className={`text-[10px] uppercase tracking-wider ${
                      active ? "text-blue-100" : "text-slate-400"
                    }`}
                  >
                    {item.group}
                  </span>
                </button>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
