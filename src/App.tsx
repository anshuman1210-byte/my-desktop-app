import { lazy, Suspense, useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Activity,
  BarChart3,
  ChevronDown,
  ClipboardList,
  Database,
  Dumbbell,
  Play,
  Ruler,
  Search,
  Settings,
  Timer,
  User,
} from "lucide-react";
import { Exercise, ipc } from "./lib/ipc";
import { formatDuration, initialsFor } from "./lib/units";
import { useSettingsStore } from "./stores/useSettingsStore";
import { useTimerStore } from "./stores/useTimerStore";
import { CommandPalette } from "./components/ui/CommandPalette";
import { PlateCalcModal } from "./components/ui/PlateCalcModal";
import { ExerciseFormModal } from "./components/ui/ExerciseFormModal";
import { LoggerView } from "./features/logger/LoggerView";

const RoutinesView = lazy(() =>
  import("./features/routines/RoutinesView").then((m) => ({ default: m.RoutinesView })),
);
const ExercisesView = lazy(() =>
  import("./features/exercises/ExercisesView").then((m) => ({
    default: m.ExercisesView,
  })),
);
const AnalyticsView = lazy(() =>
  import("./features/analytics/AnalyticsView").then((m) => ({
    default: m.AnalyticsView,
  })),
);
const MeasurementsView = lazy(() =>
  import("./features/measurements/MeasurementsView").then((m) => ({
    default: m.MeasurementsView,
  })),
);
const ProfileView = lazy(() =>
  import("./features/profiles/ProfileView").then((m) => ({ default: m.ProfileView })),
);
const SettingsView = lazy(() =>
  import("./features/settings/SettingsView").then((m) => ({ default: m.SettingsView })),
);

type NavKey =
  | "logger"
  | "routines"
  | "exercises"
  | "analytics"
  | "measurements"
  | "profile"
  | "settings";

const NAV_ITEMS: { key: NavKey; label: string; icon: typeof Dumbbell }[] = [
  { key: "logger", label: "Workout Logger", icon: Play },
  { key: "routines", label: "Routines", icon: ClipboardList },
  { key: "exercises", label: "Exercises", icon: Dumbbell },
  { key: "analytics", label: "Analytics", icon: BarChart3 },
  { key: "measurements", label: "Measurements", icon: Ruler },
  { key: "profile", label: "Profile", icon: User },
  { key: "settings", label: "Settings", icon: Settings },
];

export default function App() {
  const queryClient = useQueryClient();
  const [activeNav, setActiveNav] = useState<NavKey>("logger");
  const [showPalette, setShowPalette] = useState(false);
  const [showGlobalPlateCalc, setShowGlobalPlateCalc] = useState(false);
  const [paletteExercise, setPaletteExercise] = useState<Exercise | null>(null);
  const [showProfileMenu, setShowProfileMenu] = useState(false);
  const hydrateSettings = useSettingsStore((s) => s.hydrate);
  const timerSoundEnabled = useSettingsStore(
    (s) => s.settings?.logger.timerSoundEnabled ?? true,
  );
  const timerDesktopNotification = useSettingsStore(
    (s) => s.settings?.logger.timerDesktopNotification ?? true,
  );
  const timer = useTimerStore();

  const bootstrapQuery = useQuery({
    queryKey: ["bootstrap"],
    queryFn: ipc.getBootstrapInfo,
  });

  const profilesQuery = useQuery({
    queryKey: ["profiles"],
    queryFn: ipc.listProfiles,
  });

  const activeWorkoutQuery = useQuery({
    queryKey: ["activeWorkout"],
    queryFn: ipc.getActiveWorkout,
  });

  const startWorkoutMut = useMutation({
    mutationFn: (routineId?: string) => ipc.startWorkout(routineId ?? null, null),
    onSuccess: (workout) => {
      queryClient.setQueryData(["activeWorkout"], workout);
      setActiveNav("logger");
    },
  });

  const switchProfileMut = useMutation({
    mutationFn: (profileId: string) => ipc.switchProfile(profileId),
    onSuccess: (res) => {
      timer.stop();
      hydrateSettings(res.settings);
      setShowProfileMenu(false);
      queryClient.clear();
      queryClient.invalidateQueries();
    },
  });

  useEffect(() => {
    if (bootstrapQuery.data?.settings) {
      hydrateSettings(bootstrapQuery.data.settings);
    }
  }, [bootstrapQuery.data, hydrateSettings]);

  useEffect(() => {
    if (!timer.isRunning) return;
    const id = window.setInterval(
      () => timer.tick(timerSoundEnabled, timerDesktopNotification),
      500,
    );
    return () => window.clearInterval(id);
  }, [timer.isRunning, timer.tick, timerSoundEnabled, timerDesktopNotification]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setShowPalette((open) => !open);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const activeWorkout = activeWorkoutQuery.data;
  const registry = profilesQuery.data;
  const activeProfile = registry?.profiles.find(
    (p) => p.id === registry.activeProfileId,
  );

  return (
    <div className="flex h-screen overflow-hidden bg-slate-50 text-slate-900 dark:bg-[#0B0E14] dark:text-slate-100">
      {/* Sidebar */}
      <aside className="flex w-60 shrink-0 flex-col border-r border-slate-200 bg-white dark:border-slate-800/80 dark:bg-[#0F131C]">
        <div className="flex items-center gap-2.5 px-5 py-5">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-blue-600 text-white shadow-sm">
            <Activity className="h-4 w-4" />
          </div>
          <div>
            <div className="text-sm font-bold tracking-tight">IronLog</div>
            <div className="text-[11px] text-slate-500">Local-First Tracker</div>
          </div>
        </div>

        {/* Quick Command Palette Trigger */}
        <div className="px-3 pb-2">
          <button
            onClick={() => setShowPalette(true)}
            className="flex w-full items-center justify-between rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs text-slate-500 transition hover:border-blue-500/40 dark:border-slate-800 dark:bg-[#0B0E14]"
          >
            <span className="flex items-center gap-2">
              <Search className="h-3.5 w-3.5" />
              Quick Jump...
            </span>
            <kbd className="rounded bg-slate-200/70 px-1.5 py-0.5 text-[10px] font-medium dark:bg-slate-800">
              ⌘K
            </kbd>
          </button>
        </div>

        <nav className="flex-1 space-y-1 px-3 py-2">
          {NAV_ITEMS.map(({ key, label, icon: Icon }) => {
            const active = activeNav === key;
            return (
              <button
                key={key}
                onClick={() => setActiveNav(key)}
                className={`flex w-full items-center justify-between rounded-lg px-3 py-2 text-sm font-medium transition ${
                  active
                    ? "bg-blue-600/10 text-blue-600 dark:bg-blue-500/15 dark:text-blue-400"
                    : "text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800/60 dark:hover:text-slate-200"
                }`}
              >
                <span className="flex items-center gap-2.5">
                  <Icon className="h-4 w-4" />
                  {label}
                </span>
                {key === "logger" && activeWorkout && (
                  <span className="h-2 w-2 rounded-full bg-emerald-500" />
                )}
              </button>
            );
          })}
        </nav>

        {/* Active Profile Switcher */}
        {activeProfile && registry && (
          <div className="relative border-t border-slate-200 px-3 py-2.5 dark:border-slate-800/80">
            <button
              onClick={() => setShowProfileMenu((v) => !v)}
              className="flex w-full items-center justify-between rounded-lg px-2 py-1.5 text-left transition hover:bg-slate-100 dark:hover:bg-slate-800/70"
            >
              <div className="flex min-w-0 items-center gap-2.5">
                <div
                  className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-[11px] font-bold text-white"
                  style={{ backgroundColor: activeProfile.avatarColor }}
                >
                  {initialsFor(activeProfile.name)}
                </div>
                <div className="min-w-0">
                  <div className="truncate text-xs font-semibold text-slate-900 dark:text-slate-100">
                    {activeProfile.name}
                  </div>
                  <div className="truncate text-[10px] capitalize text-slate-500">
                    {activeProfile.trainingGoal.replace("_", " ")}
                  </div>
                </div>
              </div>
              <ChevronDown className="h-3.5 w-3.5 shrink-0 text-slate-400" />
            </button>

            {showProfileMenu && (
              <div className="absolute bottom-full left-3 right-3 z-30 mb-1.5 overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl dark:border-slate-800 dark:bg-[#131822]">
                <div className="max-h-48 overflow-y-auto p-1">
                  {registry.profiles.map((p) => (
                    <button
                      key={p.id}
                      onClick={() => {
                        if (p.id === registry.activeProfileId) {
                          setShowProfileMenu(false);
                          setActiveNav("profile");
                        } else {
                          switchProfileMut.mutate(p.id);
                        }
                      }}
                      className="flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-left text-xs hover:bg-slate-100 dark:hover:bg-slate-800"
                    >
                      <span className="flex items-center gap-2">
                        <span
                          className="flex h-5 w-5 items-center justify-center rounded text-[9px] font-bold text-white"
                          style={{ backgroundColor: p.avatarColor }}
                        >
                          {initialsFor(p.name)}
                        </span>
                        <span className="font-medium text-slate-900 dark:text-slate-100">
                          {p.name}
                        </span>
                      </span>
                      {p.id === registry.activeProfileId && (
                        <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                      )}
                    </button>
                  ))}
                </div>
                <button
                  onClick={() => {
                    setShowProfileMenu(false);
                    setActiveNav("profile");
                  }}
                  className="w-full border-t border-slate-200 px-3 py-2 text-left text-[11px] font-medium text-blue-500 hover:bg-slate-50 dark:border-slate-800 dark:hover:bg-slate-800/50"
                >
                  Manage Profiles...
                </button>
              </div>
            )}
          </div>
        )}

        {/* SQLite Status Footer */}
        <div className="border-t border-slate-200 px-4 py-3 dark:border-slate-800/80">
          <div className="flex items-center gap-2 text-xs">
            <Database
              className={`h-3.5 w-3.5 ${
                bootstrapQuery.isSuccess ? "text-emerald-500" : "text-amber-500"
              }`}
            />
            <span className="font-medium text-slate-700 dark:text-slate-300">
              {bootstrapQuery.isSuccess ? "SQLite WAL Ready" : "Connecting..."}
            </span>
          </div>
          {bootstrapQuery.data && (
            <p className="mt-1 text-[11px] text-slate-500">
              {bootstrapQuery.data.exerciseCount} exercises ·{" "}
              {bootstrapQuery.data.workoutCount} workouts
            </p>
          )}
        </div>
      </aside>

      {/* Main Content + Persistent Mini-Bar */}
      <div className="relative flex flex-1 flex-col overflow-hidden">
        <main className="flex-1 overflow-y-auto p-6">
          <Suspense
            fallback={
              <div className="flex h-40 items-center justify-center text-xs text-slate-400">
                Loading view...
              </div>
            }
          >
            {activeNav === "logger" && <LoggerView />}
            {activeNav === "routines" && (
              <RoutinesView
                onStartWorkout={(routineId) => startWorkoutMut.mutate(routineId)}
              />
            )}
            {activeNav === "exercises" && <ExercisesView />}
            {activeNav === "analytics" && <AnalyticsView />}
            {activeNav === "measurements" && <MeasurementsView />}
            {activeNav === "profile" && <ProfileView />}
            {activeNav === "settings" && <SettingsView bootstrap={bootstrapQuery.data} />}
          </Suspense>
        </main>

        {activeWorkout && activeNav !== "logger" && (
          <div className="flex items-center justify-between border-t border-slate-200 bg-white px-6 py-3 shadow-lg dark:border-slate-800 dark:bg-[#131822]">
            <div className="flex items-center gap-3">
              <span className="h-2.5 w-2.5 animate-pulse rounded-full bg-emerald-500" />
              <span className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                {activeWorkout.title}
              </span>
              {timer.isRunning && (
                <span className="inline-flex items-center gap-1 rounded-md bg-blue-500/15 px-2 py-0.5 text-xs font-medium text-blue-500">
                  <Timer className="h-3.5 w-3.5" />
                  {formatDuration(timer.remainingSeconds)}
                </span>
              )}
            </div>
            <button
              onClick={() => setActiveNav("logger")}
              className="rounded-lg bg-blue-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-blue-500"
            >
              Resume Workout
            </button>
          </div>
        )}
      </div>

      {showPalette && (
        <CommandPalette
          onClose={() => setShowPalette(false)}
          onNavigate={setActiveNav}
          onStartEmptyWorkout={() => startWorkoutMut.mutate(undefined)}
          onStartRoutine={(routineId) => startWorkoutMut.mutate(routineId)}
          onOpenPlateCalc={() => setShowGlobalPlateCalc(true)}
          onPreviewExercise={(ex) => setPaletteExercise(ex)}
          onSwitchProfile={(profileId) => switchProfileMut.mutate(profileId)}
        />
      )}

      {showGlobalPlateCalc && (
        <PlateCalcModal onClose={() => setShowGlobalPlateCalc(false)} />
      )}

      {paletteExercise && (
        <ExerciseFormModal
          exercise={paletteExercise}
          onClose={() => setPaletteExercise(null)}
        />
      )}
    </div>
  );
}
