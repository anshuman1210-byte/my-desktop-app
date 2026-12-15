import { lazy, Suspense, useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Activity,
  BarChart3,
  ChevronDown,
  ClipboardList,
  Cloud,
  CloudOff,
  Database,
  Dumbbell,
  Keyboard,
  Moon,
  Pause,
  Play,
  RefreshCw,
  Ruler,
  Search,
  Settings,
  Sun,
  Timer,
  User,
  WifiOff,
} from "lucide-react";
import { Exercise, ipc } from "./lib/ipc";
import { formatDuration, initialsFor } from "./lib/units";
import { useSettingsStore } from "./stores/useSettingsStore";
import { useSyncStore } from "./stores/useSyncStore";
import { useTimerStore } from "./stores/useTimerStore";
import { CommandPalette } from "./components/ui/CommandPalette";
import { PlateCalcModal } from "./components/ui/PlateCalcModal";
import { ExerciseFormModal } from "./components/ui/ExerciseFormModal";
import { ShortcutsModal } from "./components/ui/ShortcutsModal";
import { ToastViewport } from "./components/ui/ToastViewport";
import { ViewSkeleton } from "./components/ui/ViewSkeleton";
import { toast } from "./stores/useToastStore";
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

const MOBILE_TABS: { key: NavKey; label: string; icon: typeof Dumbbell }[] = [
  { key: "logger", label: "Log", icon: Play },
  { key: "routines", label: "Routines", icon: ClipboardList },
  { key: "exercises", label: "Exercises", icon: Dumbbell },
  { key: "analytics", label: "Stats", icon: BarChart3 },
  { key: "measurements", label: "Body", icon: Ruler },
];

export default function App() {
  const queryClient = useQueryClient();
  const [activeNav, setActiveNav] = useState<NavKey>("logger");
  const [showPalette, setShowPalette] = useState(false);
  const [showShortcuts, setShowShortcuts] = useState(false);
  const [showGlobalPlateCalc, setShowGlobalPlateCalc] = useState(false);
  const [paletteExercise, setPaletteExercise] = useState<Exercise | null>(null);
  const [showProfileMenu, setShowProfileMenu] = useState(false);
  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator === "undefined" ? true : navigator.onLine,
  );
  const hydrateSettings = useSettingsStore((s) => s.hydrate);
  const theme = useSettingsStore((s) => s.settings?.theme ?? "dark");
  const timerSoundEnabled = useSettingsStore(
    (s) => s.settings?.logger.timerSoundEnabled ?? true,
  );
  const timerSoundPreset = useSettingsStore(
    (s) => s.settings?.logger.timerSoundPreset ?? "beep",
  );
  const timerDesktopNotification = useSettingsStore(
    (s) => s.settings?.logger.timerDesktopNotification ?? true,
  );
  const keepScreenAwake = useSettingsStore(
    (s) => s.settings?.logger.keepScreenAwake ?? false,
  );
  const timer = useTimerStore();
  const syncConfig = useSyncStore((s) => s.config);
  const syncStatus = useSyncStore((s) => s.status);
  const syncHasPending = useSyncStore((s) => s.hasPendingChanges);
  const syncLastError = useSyncStore((s) => s.lastError);
  const hydrateSync = useSyncStore((s) => s.hydrate);
  const syncNow = useSyncStore((s) => s.syncNow);
  const syncInBackground = useSyncStore((s) => s.syncInBackground);
  const isCloudSignedIn = Boolean(
    syncConfig?.accessToken && syncConfig?.userId && syncConfig?.supabaseUrl,
  );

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
    mutationFn: (opts?: { routineId?: string; deload?: boolean }) =>
      ipc.startWorkout(opts?.routineId ?? null, null, opts?.deload ?? false),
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
      void syncInBackground(queryClient);
      const next = res.registry.profiles.find((p) => p.id === res.registry.activeProfileId);
      if (next) {
        toast.info(`Switched to ${next.name}`, "Profile data loaded");
      }
    },
  });

  // Hydrate Cloud Sync config and auto-sync on launch + app foreground resume
  useEffect(() => {
    void hydrateSync().then((cfg) => {
      if (cfg.autoSync && cfg.accessToken && cfg.userId && cfg.supabaseUrl) {
        void syncInBackground(queryClient);
      }
    });
  }, [hydrateSync, syncInBackground, queryClient]);

  useEffect(() => {
    const onVisibility = () => {
      if (document.visibilityState === "visible") {
        void syncInBackground(queryClient, 30_000);
      }
    };
    const onOnline = () => {
      setIsOnline(true);
      if (isCloudSignedIn) {
        toast.info("Back online", "Syncing latest local changes with Supabase...");
      }
      void syncInBackground(queryClient);
    };
    const onOffline = () => {
      setIsOnline(false);
    };
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
    };
  }, [syncInBackground, queryClient, isCloudSignedIn]);

  useEffect(() => {
    if (bootstrapQuery.data?.settings) {
      hydrateSettings(bootstrapQuery.data.settings);
    }
  }, [bootstrapQuery.data, hydrateSettings]);

  useEffect(() => {
    if (!timer.isRunning) return;
    const id = window.setInterval(
      () => timer.tick(timerSoundEnabled, timerDesktopNotification, timerSoundPreset),
      500,
    );
    return () => window.clearInterval(id);
  }, [timer.isRunning, timer.tick, timerSoundEnabled, timerDesktopNotification, timerSoundPreset]);

  const toggleTheme = () => {
    const current = useSettingsStore.getState().settings;
    if (!current) return;
    const nextTheme = current.theme === "dark" ? "light" : "dark";
    void useSettingsStore.getState().save({ ...current, theme: nextTheme });
    useSyncStore.getState().scheduleSync(queryClient);
    toast.info(nextTheme === "dark" ? "Switched to Dark Mode" : "Switched to Light Mode");
  };

  useEffect(() => {
    const isEditable = (target: EventTarget | null): boolean => {
      if (!(target instanceof HTMLElement)) return false;
      const tag = target.tagName;
      return (
        tag === "INPUT" ||
        tag === "TEXTAREA" ||
        tag === "SELECT" ||
        target.isContentEditable
      );
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setShowShortcuts(false);
        setShowPalette((open) => !open);
        return;
      }
      if (e.metaKey || e.ctrlKey || e.altKey || isEditable(e.target)) return;
      if (e.key === "?") {
        e.preventDefault();
        setShowPalette(false);
        setShowShortcuts((open) => !open);
        return;
      }
      if (
        !showPalette &&
        !showShortcuts &&
        !showGlobalPlateCalc &&
        !paletteExercise &&
        e.key >= "1" &&
        e.key <= String(NAV_ITEMS.length)
      ) {
        const idx = Number(e.key) - 1;
        if (NAV_ITEMS[idx]) {
          setActiveNav(NAV_ITEMS[idx].key);
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [showPalette, showShortcuts, showGlobalPlateCalc, paletteExercise]);

  const activeWorkout = activeWorkoutQuery.data;

  // Reflect live rest timer countdown, active workout, or current tab in window title
  useEffect(() => {
    const navLabel = NAV_ITEMS.find((n) => n.key === activeNav)?.label ?? "IronLog";
    if (timer.isRunning) {
      const prefix = timer.isPaused ? "⏸" : "⏱";
      const context = activeWorkout ? ` · ${activeWorkout.title}` : "";
      document.title = `${prefix} ${formatDuration(timer.remainingSeconds)}${context} — IronLog`;
    } else if (activeWorkout) {
      document.title = `● ${activeWorkout.title} — IronLog`;
    } else {
      document.title = `${navLabel} — IronLog`;
    }
  }, [
    activeNav,
    activeWorkout,
    timer.isRunning,
    timer.isPaused,
    timer.remainingSeconds,
  ]);

  // Keep screen awake during active workouts when enabled (Screen Wake Lock API)
  useEffect(() => {
    if (!activeWorkout || !keepScreenAwake) return;
    const nav = navigator as Navigator & {
      wakeLock?: { request: (type: "screen") => Promise<{ release: () => Promise<void> }> };
    };
    if (!nav.wakeLock) return;

    let sentinel: { release: () => Promise<void> } | null = null;
    let cancelled = false;

    const acquire = async () => {
      try {
        if (!cancelled && document.visibilityState === "visible") {
          sentinel = await nav.wakeLock!.request("screen");
        }
      } catch {
        // Ignore unsupported/power-saver rejections
      }
    };

    void acquire();
    const onVis = () => {
      if (document.visibilityState === "visible") {
        void acquire();
      }
    };
    document.addEventListener("visibilitychange", onVis);
    return () => {
      cancelled = true;
      document.removeEventListener("visibilitychange", onVis);
      void sentinel?.release().catch(() => {});
    };
  }, [activeWorkout, keepScreenAwake]);
  const registry = profilesQuery.data;
  const activeProfile = registry?.profiles.find(
    (p) => p.id === registry.activeProfileId,
  );

  return (
    <div className="flex h-dvh flex-col overflow-hidden bg-slate-50 text-slate-900 md:flex-row dark:bg-[#0B0E14] dark:text-slate-100">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-50 focus:rounded-lg focus:bg-blue-600 focus:px-3 focus:py-2 focus:text-xs focus:font-semibold focus:text-white focus:shadow-lg"
      >
        Skip to main content
      </a>
      {/* Desktop Sidebar */}
      <aside className="hidden w-60 shrink-0 flex-col border-r border-slate-200 bg-white md:flex dark:border-slate-800/80 dark:bg-[#0F131C]">
        <div className="flex items-center justify-between gap-2 px-4 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-blue-600 text-white shadow-sm">
              <Activity className="h-4 w-4" />
            </div>
            <div>
              <div className="text-sm font-bold tracking-tight">IronLog</div>
              <div className="text-[11px] text-slate-500">Local-First Tracker</div>
            </div>
          </div>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={toggleTheme}
              title={theme === "dark" ? "Switch to Light Mode" : "Switch to Dark Mode"}
              aria-label={theme === "dark" ? "Switch to Light Mode" : "Switch to Dark Mode"}
              className="rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-amber-500 dark:hover:bg-slate-800 dark:hover:text-amber-400"
            >
              {theme === "dark" ? (
                <Sun className="h-4 w-4" />
              ) : (
                <Moon className="h-4 w-4" />
              )}
            </button>
            <button
              type="button"
              onClick={() => setShowShortcuts(true)}
              title="Keyboard Shortcuts (?)"
              aria-label="Keyboard Shortcuts"
              className="rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
            >
              <Keyboard className="h-4 w-4" />
            </button>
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
                type="button"
                aria-current={active ? "page" : undefined}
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

        {/* SQLite & Cloud Sync Status Footer */}
        <div className="border-t border-slate-200 px-4 py-3 dark:border-slate-800/80">
          <div className="flex items-center justify-between gap-2 text-xs">
            <span className="flex items-center gap-2">
              <Database
                className={`h-3.5 w-3.5 ${
                  bootstrapQuery.isSuccess ? "text-emerald-500" : "text-amber-500"
                }`}
              />
              <span className="font-medium text-slate-700 dark:text-slate-300">
                {bootstrapQuery.isSuccess ? "SQLite WAL Ready" : "Connecting..."}
              </span>
            </span>
            <button
              type="button"
              onClick={() => {
                if (isCloudSignedIn) {
                  void syncNow(queryClient, { silent: true });
                } else {
                  setActiveNav("settings");
                }
              }}
              title={
                isCloudSignedIn
                  ? syncLastError
                    ? `Cloud sync error: ${syncLastError} (click to retry)`
                    : syncStatus === "syncing"
                      ? "Syncing with Supabase..."
                      : "Cloud Sync connected — click to Sync Now"
                  : "Set up Supabase Cloud Sync in Settings"
              }
              className={`inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[10px] font-medium transition ${
                syncStatus === "syncing"
                  ? "bg-blue-500/15 text-blue-500"
                  : syncStatus === "error"
                    ? "bg-rose-500/15 text-rose-500"
                    : syncHasPending && isCloudSignedIn
                      ? "bg-amber-500/15 text-amber-500"
                      : isCloudSignedIn
                        ? "bg-emerald-500/10 text-emerald-500 hover:bg-emerald-500/20"
                        : "text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
              }`}
            >
              {syncStatus === "syncing" ? (
                <RefreshCw className="h-3 w-3 animate-spin" />
              ) : isCloudSignedIn ? (
                <Cloud className="h-3 w-3" />
              ) : (
                <CloudOff className="h-3 w-3" />
              )}
              {syncStatus === "syncing"
                ? "Sync"
                : syncStatus === "error"
                  ? "Retry"
                  : syncHasPending && isCloudSignedIn
                    ? "Pending"
                    : isCloudSignedIn
                      ? "Synced"
                      : "Cloud"}
            </button>
          </div>
          {bootstrapQuery.data && (
            <p className="mt-1 text-[11px] text-slate-500">
              {bootstrapQuery.data.exerciseCount} exercises ·{" "}
              {bootstrapQuery.data.workoutCount} workouts
            </p>
          )}
        </div>
      </aside>

      {/* Main Content + Mobile Top/Bottom Bars + Persistent Mini-Bar */}
      <div className="relative flex min-h-0 flex-1 flex-col overflow-hidden">
        {/* Mobile Top Bar */}
        <header className="safe-top flex shrink-0 items-center justify-between border-b border-slate-200 bg-white px-4 pb-2.5 md:hidden dark:border-slate-800/80 dark:bg-[#0F131C]">
          <div className="flex items-center gap-2">
            <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-blue-600 text-white shadow-sm">
              <Activity className="h-3.5 w-3.5" />
            </div>
            <span className="text-sm font-bold tracking-tight">IronLog</span>
          </div>
          <div className="flex items-center gap-1.5">
            {isCloudSignedIn && (
              <button
                type="button"
                onClick={() => void syncNow(queryClient, { silent: true })}
                aria-label="Sync Now"
                title={syncLastError ?? "Sync with Supabase"}
                className={`flex h-9 w-9 items-center justify-center rounded-lg border transition ${
                  syncStatus === "error"
                    ? "border-rose-500/40 bg-rose-500/10 text-rose-500"
                    : syncStatus === "syncing"
                      ? "border-blue-500/40 bg-blue-500/10 text-blue-500"
                      : "border-slate-200 bg-slate-50 text-emerald-500 dark:border-slate-800 dark:bg-[#0B0E14]"
                }`}
              >
                {syncStatus === "syncing" ? (
                  <RefreshCw className="h-4 w-4 animate-spin" />
                ) : (
                  <Cloud className="h-4 w-4" />
                )}
              </button>
            )}
            <button
              type="button"
              onClick={() => setShowPalette(true)}
              aria-label="Quick Jump"
              className="flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 bg-slate-50 text-slate-600 active:bg-slate-200 dark:border-slate-800 dark:bg-[#0B0E14] dark:text-slate-300"
            >
              <Search className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={toggleTheme}
              aria-label={theme === "dark" ? "Switch to Light Mode" : "Switch to Dark Mode"}
              className="flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 bg-slate-50 text-slate-600 active:bg-slate-200 dark:border-slate-800 dark:bg-[#0B0E14] dark:text-amber-400"
            >
              {theme === "dark" ? (
                <Sun className="h-4 w-4" />
              ) : (
                <Moon className="h-4 w-4" />
              )}
            </button>
            <button
              type="button"
              onClick={() => setActiveNav("profile")}
              aria-label="Profile"
              className={`flex h-9 items-center gap-1.5 rounded-lg border px-2 transition ${
                activeNav === "profile"
                  ? "border-blue-500 bg-blue-600/10 text-blue-500 ring-2 ring-blue-500/20"
                  : "border-slate-200 bg-slate-50 text-slate-700 dark:border-slate-800 dark:bg-[#0B0E14] dark:text-slate-200"
              }`}
            >
              {activeProfile ? (
                <span
                  className="flex h-5 w-5 shrink-0 items-center justify-center rounded text-[9px] font-bold text-white"
                  style={{ backgroundColor: activeProfile.avatarColor }}
                >
                  {initialsFor(activeProfile.name)}
                </span>
              ) : (
                <User className="h-4 w-4" />
              )}
              <span className="max-w-[72px] truncate text-xs font-semibold">
                {activeProfile?.name ?? "Profile"}
              </span>
            </button>
            <button
              type="button"
              onClick={() => setActiveNav("settings")}
              aria-label="Settings"
              className={`flex h-9 w-9 items-center justify-center rounded-lg border transition ${
                activeNav === "settings"
                  ? "border-blue-500 bg-blue-600/10 text-blue-500"
                  : "border-slate-200 bg-slate-50 text-slate-600 dark:border-slate-800 dark:bg-[#0B0E14] dark:text-slate-300"
              }`}
            >
              <Settings className="h-4 w-4" />
            </button>
          </div>
        </header>

        {!isOnline && (
          <div
            role="status"
            className="flex shrink-0 items-center justify-center gap-2 border-b border-amber-500/30 bg-amber-500/10 px-4 py-1.5 text-[11px] font-medium text-amber-700 dark:text-amber-300"
          >
            <WifiOff className="h-3.5 w-3.5 shrink-0" />
            <span>
              Offline mode — all workouts are saved locally to SQLite
              {isCloudSignedIn ? " and will sync when reconnected." : "."}
            </span>
          </div>
        )}

        <main
          id="main-content"
          tabIndex={-1}
          className="flex-1 overflow-y-auto p-3.5 focus:outline-none sm:p-5 md:p-6"
        >
          <Suspense fallback={<ViewSkeleton />}>
            {activeNav === "logger" && <LoggerView />}
            {activeNav === "routines" && (
              <RoutinesView
                onStartWorkout={(routineId, deload) =>
                  startWorkoutMut.mutate({ routineId, deload })
                }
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
          <div className="flex shrink-0 items-center justify-between gap-2 border-t border-slate-200 bg-white/95 px-4 py-2.5 shadow-lg backdrop-blur-md md:px-6 md:py-3 dark:border-slate-800 dark:bg-[#131822]/95">
            <div className="flex min-w-0 items-center gap-2.5">
              <span className="h-2.5 w-2.5 shrink-0 animate-pulse rounded-full bg-emerald-500" />
              <span className="truncate text-sm font-semibold text-slate-900 dark:text-slate-100">
                {activeWorkout.title}
              </span>
              {timer.isRunning && (
                <div className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-blue-500/30 bg-blue-500/10 px-2 py-0.5 text-xs font-semibold text-blue-500">
                  <Timer className="h-3.5 w-3.5" />
                  <span className="font-mono">
                    {formatDuration(timer.remainingSeconds)}
                    {timer.isPaused ? " (Paused)" : ""}
                  </span>
                  <button
                    type="button"
                    onClick={() => timer.togglePause()}
                    className="rounded bg-blue-500/15 p-0.5 hover:bg-blue-500/25"
                    title={timer.isPaused ? "Resume rest timer" : "Pause rest timer"}
                    aria-label={timer.isPaused ? "Resume rest timer" : "Pause rest timer"}
                  >
                    {timer.isPaused ? (
                      <Play className="h-3 w-3" />
                    ) : (
                      <Pause className="h-3 w-3" />
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => timer.adjust(15)}
                    className="rounded bg-blue-500/15 px-1 text-[10px] hover:bg-blue-500/25"
                    title="Add 15s rest"
                  >
                    +15s
                  </button>
                  <button
                    type="button"
                    onClick={() => timer.stop()}
                    className="rounded bg-blue-600 px-1.5 text-[10px] text-white hover:bg-blue-500"
                    title="Skip rest timer"
                  >
                    Skip
                  </button>
                </div>
              )}
            </div>
            <button
              onClick={() => setActiveNav("logger")}
              className="shrink-0 rounded-lg bg-blue-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-blue-500 md:py-1.5"
            >
              Resume
            </button>
          </div>
        )}

        {/* Mobile Bottom Tab Bar */}
        <nav
          aria-label="Primary Navigation"
          className="safe-bottom flex shrink-0 items-center justify-around border-t border-slate-200 bg-white px-1 pt-1.5 md:hidden dark:border-slate-800/80 dark:bg-[#0F131C]"
        >
          {MOBILE_TABS.map(({ key, label, icon: Icon }) => {
            const active = activeNav === key;
            return (
              <button
                key={key}
                type="button"
                aria-current={active ? "page" : undefined}
                onClick={() => setActiveNav(key)}
                className={`relative flex min-w-0 flex-1 flex-col items-center justify-center gap-0.5 rounded-lg py-1.5 text-[11px] font-medium transition ${
                  active
                    ? "text-blue-600 dark:text-blue-400"
                    : "text-slate-500 dark:text-slate-400"
                }`}
              >
                <span className="relative">
                  <Icon className="h-5 w-5" />
                  {key === "logger" && activeWorkout && (
                    <span className="absolute -right-1.5 -top-0.5 h-2 w-2 rounded-full bg-emerald-500" />
                  )}
                </span>
                <span className="truncate">{label}</span>
              </button>
            );
          })}
        </nav>
      </div>

      {showPalette && (
        <CommandPalette
          onClose={() => setShowPalette(false)}
          onNavigate={setActiveNav}
          onStartEmptyWorkout={() => startWorkoutMut.mutate(undefined)}
          onStartRoutine={(routineId) => startWorkoutMut.mutate({ routineId })}
          onOpenPlateCalc={() => setShowGlobalPlateCalc(true)}
          onOpenShortcuts={() => setShowShortcuts(true)}
          onToggleTheme={toggleTheme}
          currentTheme={theme}
          onStartRestTimer={(sec) => {
            timer.start(sec, "Quick Rest");
            toast.info(`Rest timer started (${sec}s)`);
          }}
          isCloudSignedIn={isCloudSignedIn}
          onSyncNow={() => {
            void syncNow(queryClient, { silent: false });
          }}
          onPreviewExercise={(ex) => setPaletteExercise(ex)}
          onSwitchProfile={(profileId) => switchProfileMut.mutate(profileId)}
        />
      )}

      {showGlobalPlateCalc && (
        <PlateCalcModal onClose={() => setShowGlobalPlateCalc(false)} />
      )}

      {showShortcuts && (
        <ShortcutsModal onClose={() => setShowShortcuts(false)} />
      )}

      {paletteExercise && (
        <ExerciseFormModal
          exercise={paletteExercise}
          onClose={() => setPaletteExercise(null)}
        />
      )}

      <ToastViewport />
    </div>
  );
}
