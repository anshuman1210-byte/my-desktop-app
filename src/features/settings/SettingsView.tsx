import { useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertCircle,
  Calculator,
  Database as DbIcon,
  Download,
  FileSpreadsheet,
  HardDrive,
  Lock,
  Moon,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  Sun,
  Timer,
  Upload,
  Volume2,
} from "lucide-react";
import {
  AppSettings,
  BootstrapInfo,
  IntegrityReport,
  ipc,
  TimerSoundPreset,
} from "../../lib/ipc";
import { downloadOrShareTextFile, extractErrorMessage } from "../../lib/units";
import { loadSampleDemoData } from "../../lib/loadDemoData";
import { useSettingsStore } from "../../stores/useSettingsStore";
import { useSyncStore } from "../../stores/useSyncStore";
import { playTimerChime, useTimerStore } from "../../stores/useTimerStore";
import { toast } from "../../stores/useToastStore";
import { ConfirmDialog } from "../../components/ui/ConfirmDialog";
import { CloudSyncCard } from "./CloudSyncCard";

export function SettingsView({ bootstrap }: { bootstrap?: BootstrapInfo }) {
  const queryClient = useQueryClient();
  const { settings, save, hydrate: hydrateSettings } = useSettingsStore();
  const stopTimer = useTimerStore((s) => s.stop);
  const [confirmLoadDemoCurrent, setConfirmLoadDemoCurrent] = useState(false);
  const jsonInputRef = useRef<HTMLInputElement>(null);
  const csvInputRef = useRef<HTMLInputElement>(null);
  const [csvFormat, setCsvFormat] = useState<"hevy" | "strong">("hevy");
  const [strongWeightUnit, setStrongWeightUnit] = useState<"kg" | "lb">("kg");
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [integrityReport, setIntegrityReport] = useState<IntegrityReport | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [restoringBackupName, setRestoringBackupName] = useState<string | null>(null);
  const [confirmResetPrefs, setConfirmResetPrefs] = useState(false);
  const [backupPassphrase, setBackupPassphrase] = useState("");
  const [pendingEncryptedImport, setPendingEncryptedImport] = useState<{
    filename: string;
    content: string;
  } | null>(null);
  const [platesDraft, setPlatesDraft] = useState("");
  const [restDraft, setRestDraft] = useState("90");
  const [barWeightDraft, setBarWeightDraft] = useState("20");
  const [retentionDraft, setRetentionDraft] = useState("14");

  const activeWeightUnit = settings?.units.weight ?? "kg";
  useEffect(() => {
    if (!settings) return;
    const list =
      activeWeightUnit === "lb"
        ? settings.plateCalculator.availablePlatesLb
        : settings.plateCalculator.availablePlatesKg;
    setPlatesDraft(list.join(", "));
    setRestDraft(String(settings.logger.defaultRestSeconds));
    setBarWeightDraft(
      String(
        activeWeightUnit === "lb"
          ? settings.plateCalculator.barWeightLb
          : settings.plateCalculator.barWeightKg,
      ),
    );
    setRetentionDraft(String(settings.backup.retentionCount));
  }, [
    activeWeightUnit,
    settings?.plateCalculator.availablePlatesKg,
    settings?.plateCalculator.availablePlatesLb,
    settings?.plateCalculator.barWeightKg,
    settings?.plateCalculator.barWeightLb,
    settings?.logger.defaultRestSeconds,
    settings?.backup.retentionCount,
  ]);

  const saveAndSync = async (next: AppSettings, refreshAnalytics = false) => {
    await save(next);
    useSyncStore.getState().scheduleSync(queryClient);
    if (refreshAnalytics) {
      queryClient.invalidateQueries({ queryKey: ["analyticsOverview"] });
      queryClient.invalidateQueries({ queryKey: ["analyticsMuscles"] });
      queryClient.invalidateQueries({ queryKey: ["analyticsExerciseProgress"] });
      queryClient.invalidateQueries({ queryKey: ["analyticsPrLedger"] });
      queryClient.invalidateQueries({ queryKey: ["profileStats"] });
      queryClient.invalidateQueries({ queryKey: ["workoutHistory"] });
    }
  };

  const backupsQuery = useQuery({
    queryKey: ["backups"],
    queryFn: ipc.listBackups,
  });

  const invalidateAllData = () => {
    queryClient.invalidateQueries({ queryKey: ["bootstrap"] });
    queryClient.invalidateQueries({ queryKey: ["backups"] });
    queryClient.invalidateQueries({ queryKey: ["activeWorkout"] });
    queryClient.invalidateQueries({ queryKey: ["exercises"] });
    queryClient.invalidateQueries({ queryKey: ["routines"] });
    queryClient.invalidateQueries({ queryKey: ["workoutHistory"] });
    queryClient.invalidateQueries({ queryKey: ["analyticsOverview"] });
    queryClient.invalidateQueries({ queryKey: ["analyticsMuscles"] });
    queryClient.invalidateQueries({ queryKey: ["analyticsExerciseProgress"] });
    queryClient.invalidateQueries({ queryKey: ["analyticsPrLedger"] });
    queryClient.invalidateQueries({ queryKey: ["measurementMetrics"] });
    queryClient.invalidateQueries({ queryKey: ["measurementSeries"] });
    queryClient.invalidateQueries({ queryKey: ["progressPhotos"] });
    queryClient.invalidateQueries({ queryKey: ["profileStats"] });
  };

  const sqliteBackupMut = useMutation({
    mutationFn: ipc.createSqliteBackup,
    onSuccess: (info) => {
      setErrorMessage(null);
      setStatusMessage(`SQLite hot backup created: ${info.name}`);
      queryClient.invalidateQueries({ queryKey: ["backups"] });
    },
    onError: (err) => {
      setStatusMessage(null);
      setErrorMessage(extractErrorMessage(err, "Failed to create SQLite backup"));
    },
  });

  const loadDemoMut = useMutation({
    mutationFn: async (mode: "isolated_profile" | "current_profile") => {
      if (!settings) throw new Error("Settings not loaded yet");
      return loadSampleDemoData({
        mode,
        currentSettings: settings,
        hydrateSettings,
        stopTimer,
        queryClient,
      });
    },
    onSuccess: (res, mode) => {
      setConfirmLoadDemoCurrent(false);
      setErrorMessage(null);
      const details = `${res.summary.workoutsImported} workouts, ${res.summary.routinesImported} routines, ${res.summary.measurementsImported} measurements`;
      setStatusMessage(
        mode === "isolated_profile"
          ? `Loaded 8-week sample data into isolated "${res.profileName}" profile (${details}). Switch back to your main profile anytime in Profile.`
          : `Loaded 8-week sample data into "${res.profileName}" (${details}).`,
      );
      toast.success(`Demo data ready in ${res.profileName}`, details);
    },
    onError: (err) => {
      setConfirmLoadDemoCurrent(false);
      setStatusMessage(null);
      const msg = extractErrorMessage(err, "Failed to load sample demo data");
      setErrorMessage(msg);
      toast.error("Failed to load sample data", msg);
    },
  });

  const restoreBackupMut = useMutation({
    mutationFn: (backupName: string) => ipc.restoreSqliteBackup(backupName),
    onSuccess: (safetyName, backupName) => {
      setRestoringBackupName(null);
      setErrorMessage(null);
      setStatusMessage(
        `Restored database from ${backupName}. A safety snapshot of your previous state was saved as ${safetyName}.`,
      );
      invalidateAllData();
    },
    onError: (err) => {
      setRestoringBackupName(null);
      setStatusMessage(null);
      setErrorMessage(extractErrorMessage(err, "Failed to restore SQLite backup"));
    },
  });

  const exportJsonMut = useMutation({
    mutationFn: (passphrase?: string) => ipc.exportFullJson(passphrase),
    onSuccess: async (res, passphrase) => {
      const isEncrypted = Boolean(passphrase?.trim());
      const filename = isEncrypted
        ? `ironlog-backup-encrypted-${new Date().toISOString().slice(0, 10)}.json`
        : `ironlog-backup-${new Date().toISOString().slice(0, 10)}.json`;
      await downloadOrShareTextFile(res.jsonContent, filename, "application/json");
      setErrorMessage(null);
      setStatusMessage(
        `${isEncrypted ? "Encrypted & exported" : "Exported"} ${res.workoutCount} workouts, ${res.routineCount} routines, and ${res.measurementCount} measurements to JSON (saved to ${res.savedPath}).`,
      );
      if (isEncrypted) {
        setBackupPassphrase("");
      }
      queryClient.invalidateQueries({ queryKey: ["backups"] });
    },
    onError: (err) => {
      setStatusMessage(null);
      setErrorMessage(extractErrorMessage(err, "Failed to export JSON backup"));
    },
  });

  const exportCsvMut = useMutation({
    mutationFn: ipc.exportWorkoutsCsv,
    onSuccess: async (res) => {
      const filename = `ironlog-workouts-${new Date().toISOString().slice(0, 10)}.csv`;
      await downloadOrShareTextFile(
        res.csvContent,
        filename,
        "text/csv;charset=utf-8",
      );
      setErrorMessage(null);
      setStatusMessage(
        `Exported ${res.workoutCount} workouts (${res.rowCount} sets) to CSV (saved to ${res.savedPath}).`,
      );
      queryClient.invalidateQueries({ queryKey: ["backups"] });
    },
    onError: (err) => {
      setStatusMessage(null);
      setErrorMessage(extractErrorMessage(err, "Failed to export workouts CSV"));
    },
  });

  const importJsonMut = useMutation({
    mutationFn: async ({
      jsonContent,
      passphrase,
    }: {
      jsonContent: string;
      passphrase?: string;
    }) => ipc.importFullJson(jsonContent, passphrase),
    onSuccess: (sum) => {
      setErrorMessage(null);
      setPendingEncryptedImport(null);
      setBackupPassphrase("");
      const skippedNote =
        sum.workoutsSkipped > 0 ? ` (${sum.workoutsSkipped} duplicate skipped)` : "";
      setStatusMessage(
        `JSON import complete: ${sum.workoutsImported} workouts${skippedNote} (${sum.setsImported} sets), ${sum.routinesImported} routines, ${sum.measurementsImported} measurements.`,
      );
      invalidateAllData();
    },
    onError: (err) => {
      setStatusMessage(null);
      setErrorMessage(extractErrorMessage(err, "Failed to import JSON backup"));
    },
  });

  const handleSelectJsonImportFile = async (file: File) => {
    setErrorMessage(null);
    setStatusMessage(null);
    const text = await file.text();
    const looksEncrypted = text.includes('"ironlog-encrypted-v1"');
    if (looksEncrypted && !backupPassphrase.trim()) {
      setPendingEncryptedImport({ filename: file.name, content: text });
      setStatusMessage(
        `"${file.name}" is encrypted. Enter its passphrase below and click Decrypt & Import.`,
      );
      return;
    }
    importJsonMut.mutate({ jsonContent: text, passphrase: backupPassphrase });
  };

  const integrityMut = useMutation({
    mutationFn: (repair: boolean) => ipc.runDbIntegrityCheck(repair),
    onSuccess: (report, repair) => {
      setIntegrityReport(report);
      setErrorMessage(null);
      if (repair) {
        invalidateAllData();
        setStatusMessage(
          `Integrity check & repair complete (repaired ${report.repairedWorkouts} workouts, cleaned ${report.cleanedOrphanFiles} orphan files, optimized SQLite).`,
        );
      } else {
        setStatusMessage(
          report.sqliteIntegrityOk &&
            report.foreignKeyViolations === 0 &&
            report.mismatchedWorkoutTotals === 0
            ? "Database integrity check passed — all tables and totals are healthy."
            : "Database integrity check finished — review flagged items below or click Repair & Vacuum.",
        );
      }
    },
    onError: (err) => {
      setStatusMessage(null);
      setErrorMessage(extractErrorMessage(err, "Database integrity check failed"));
    },
  });

  const importCsvMut = useMutation({
    mutationFn: async (file: File) => {
      const text = await file.text();
      return ipc.importCsv(
        csvFormat,
        text,
        csvFormat === "strong" ? strongWeightUnit : null,
      );
    },
    onSuccess: (sum) => {
      setErrorMessage(null);
      const skippedNote =
        sum.workoutsSkipped > 0 ? `, ${sum.workoutsSkipped} duplicate skipped` : "";
      setStatusMessage(
        `${csvFormat.toUpperCase()} CSV imported: ${sum.workoutsImported} workouts${skippedNote}, ${sum.setsImported} sets, ${sum.customExercisesCreated} new custom exercises.`,
      );
      invalidateAllData();
    },
    onError: (err) => {
      setStatusMessage(null);
      setErrorMessage(extractErrorMessage(err, "Failed to import CSV file"));
    },
  });

  if (!settings) {
    return (
      <div className="text-sm text-slate-400">Loading settings from settings.json...</div>
    );
  }

  return (
    <div className="mx-auto max-w-3xl space-y-6 pb-10">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-slate-900 dark:text-slate-100">
          Settings & Data Portability
        </h1>
        <p className="mt-0.5 text-sm text-slate-500 dark:text-slate-400">
          Preferences are saved atomically to <code className="text-xs">settings.json</code>; backups stay 100% local ($0 server cost).
        </p>
      </div>

      {/* Sticky Section Quick-Jump Bar */}
      <div className="sticky top-0 z-10 -mx-1 flex gap-1.5 overflow-x-auto bg-slate-50/90 px-1 py-2 backdrop-blur-md dark:bg-[#0B0E14]/90">
        {(
          [
            { id: "settings-appearance", label: "Appearance" },
            { id: "settings-units", label: "Units" },
            { id: "settings-logger", label: "Logger & Timer" },
            { id: "settings-plates", label: "Plates" },
            { id: "settings-cloud", label: "Cloud Sync" },
            { id: "settings-backups", label: "Backups & Import" },
            { id: "settings-integrity", label: "SQLite Integrity" },
          ] as const
        ).map((sec) => (
          <button
            key={sec.id}
            type="button"
            onClick={() =>
              document
                .getElementById(sec.id)
                ?.scrollIntoView({ behavior: "smooth", block: "start" })
            }
            className="shrink-0 rounded-full border border-slate-200 bg-white px-3 py-1 text-xs font-medium text-slate-600 transition hover:border-blue-500/50 hover:text-blue-600 dark:border-slate-800 dark:bg-[#131822] dark:text-slate-300 dark:hover:text-blue-400"
          >
            {sec.label}
          </button>
        ))}
      </div>

      {statusMessage && (
        <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-xs font-medium text-emerald-500">
          {statusMessage}
        </div>
      )}

      {errorMessage && (
        <div className="flex items-start gap-2 rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-xs font-medium text-rose-500">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{errorMessage}</span>
        </div>
      )}

      {/* Appearance */}
      <section
        id="settings-appearance"
        className="scroll-mt-14 rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800/80 dark:bg-[#131822]"
      >
        <h2 className="text-sm font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
          Appearance
        </h2>
        <div className="mt-4 flex items-center justify-between">
          <div>
            <p className="text-sm font-medium text-slate-900 dark:text-slate-100">Theme</p>
            <p className="text-xs text-slate-500">Switch between dark and light mode</p>
          </div>
          <div className="flex gap-2">
            <button
              onClick={() => save({ ...settings, theme: "dark" })}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition ${
                settings.theme === "dark"
                  ? "bg-blue-600 text-white"
                  : "border border-slate-200 text-slate-600 dark:border-slate-700 dark:text-slate-300"
              }`}
            >
              <Moon className="h-3.5 w-3.5" />
              Dark
            </button>
            <button
              onClick={() => save({ ...settings, theme: "light" })}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition ${
                settings.theme === "light"
                  ? "bg-blue-600 text-white"
                  : "border border-slate-200 text-slate-600 dark:border-slate-700 dark:text-slate-300"
              }`}
            >
              <Sun className="h-3.5 w-3.5" />
              Light
            </button>
          </div>
        </div>
      </section>

      {/* Units & Analytics */}
      <section
        id="settings-units"
        className="scroll-mt-14 rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800/80 dark:bg-[#131822]"
      >
        <h2 className="text-sm font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
          Units & Analytics
        </h2>
        <div className="mt-4 space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
                Weight Unit
              </p>
              <p className="text-xs text-slate-500">
                Stored canonically in kg in SQLite; converted on display
              </p>
            </div>
            <div className="flex gap-1.5">
              {(["kg", "lb"] as const).map((unit) => (
                <button
                  key={unit}
                  onClick={() =>
                    save({ ...settings, units: { ...settings.units, weight: unit } })
                  }
                  className={`rounded-lg px-3 py-1.5 text-xs font-medium uppercase ${
                    settings.units.weight === unit
                      ? "bg-blue-600 text-white"
                      : "border border-slate-200 text-slate-600 dark:border-slate-700 dark:text-slate-300"
                  }`}
                >
                  {unit}
                </button>
              ))}
            </div>
          </div>

          <div className="flex items-center justify-between">
            <div>
              <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
                Body Measurement Unit
              </p>
              <p className="text-xs text-slate-500">Used for waist, chest, arms, and legs</p>
            </div>
            <div className="flex gap-1.5">
              {(["cm", "in"] as const).map((unit) => (
                <button
                  key={unit}
                  onClick={() =>
                    save({ ...settings, units: { ...settings.units, measurement: unit } })
                  }
                  className={`rounded-lg px-3 py-1.5 text-xs font-medium uppercase ${
                    settings.units.measurement === unit
                      ? "bg-blue-600 text-white"
                      : "border border-slate-200 text-slate-600 dark:border-slate-700 dark:text-slate-300"
                  }`}
                >
                  {unit}
                </button>
              ))}
            </div>
          </div>

          <div className="flex items-center justify-between">
            <div>
              <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
                Distance Unit
              </p>
              <p className="text-xs text-slate-500">
                Used for cardio and distance-based exercises
              </p>
            </div>
            <div className="flex gap-1.5">
              {(["km", "mi"] as const).map((unit) => (
                <button
                  key={unit}
                  onClick={() =>
                    save({ ...settings, units: { ...settings.units, distance: unit } })
                  }
                  className={`rounded-lg px-3 py-1.5 text-xs font-medium uppercase ${
                    settings.units.distance === unit
                      ? "bg-blue-600 text-white"
                      : "border border-slate-200 text-slate-600 dark:border-slate-700 dark:text-slate-300"
                  }`}
                >
                  {unit}
                </button>
              ))}
            </div>
          </div>

          <div className="flex items-center justify-between">
            <div>
              <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
                Estimated 1RM Formula
              </p>
              <p className="text-xs text-slate-500">
                Recalculates historical strength curves and e1RM PRs automatically
              </p>
            </div>
            <select
              value={settings.analytics.e1rmFormula}
              onChange={(e) =>
                void saveAndSync(
                  {
                    ...settings,
                    analytics: {
                      ...settings.analytics,
                      e1rmFormula: e.target.value as "epley" | "brzycki",
                    },
                  },
                  true,
                )
              }
              className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-900 dark:border-slate-700 dark:bg-[#0B0E14] dark:text-slate-100"
            >
              <option value="epley">Epley (Standard)</option>
              <option value="brzycki">Brzycki</option>
            </select>
          </div>

          <div className="flex items-center justify-between">
            <div>
              <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
                Week Starts On
              </p>
              <p className="text-xs text-slate-500">
                Controls weekly volume grouping, streaks, and weekly profile goals
              </p>
            </div>
            <div className="flex gap-1.5">
              {(["monday", "sunday"] as const).map((day) => (
                <button
                  key={day}
                  onClick={() =>
                    void saveAndSync(
                      {
                        ...settings,
                        analytics: { ...settings.analytics, weekStartsOn: day },
                      },
                      true,
                    )
                  }
                  className={`rounded-lg px-3 py-1.5 text-xs font-medium capitalize ${
                    settings.analytics.weekStartsOn === day
                      ? "bg-blue-600 text-white"
                      : "border border-slate-200 text-slate-600 dark:border-slate-700 dark:text-slate-300"
                  }`}
                >
                  {day}
                </button>
              ))}
            </div>
          </div>

          <div className="flex items-center justify-between">
            <div>
              <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
                Secondary Muscle Credit
              </p>
              <p className="text-xs text-slate-500">
                Fractional set credit assigned to secondary synergist muscles
              </p>
            </div>
            <select
              value={String(settings.analytics.secondaryMuscleFactor)}
              onChange={(e) =>
                void saveAndSync(
                  {
                    ...settings,
                    analytics: {
                      ...settings.analytics,
                      secondaryMuscleFactor: Number(e.target.value),
                    },
                  },
                  true,
                )
              }
              className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-900 dark:border-slate-700 dark:bg-[#0B0E14] dark:text-slate-100"
            >
              <option value="0">0.0× (Primary only)</option>
              <option value="0.25">0.25×</option>
              <option value="0.5">0.5× (Default)</option>
              <option value="0.75">0.75×</option>
              <option value="1">1.0× (Full credit)</option>
            </select>
          </div>
        </div>
      </section>

      {/* Workout Logger & Rest Timer */}
      <section
        id="settings-logger"
        className="scroll-mt-14 rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800/80 dark:bg-[#131822]"
      >
        <div className="flex items-center gap-2">
          <Timer className="h-4 w-4 text-blue-500" />
          <h2 className="text-sm font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            Workout Logger & Rest Timer
          </h2>
        </div>
        <div className="mt-4 space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
                Default Rest Timer (seconds)
              </p>
              <p className="text-xs text-slate-500">
                Fallback rest interval when an exercise has no override
              </p>
            </div>
            <input
              type="number"
              inputMode="numeric"
              min={15}
              max={600}
              step={15}
              value={restDraft}
              onChange={(e) => setRestDraft(e.target.value)}
              onBlur={() => {
                const clamped = Math.max(
                  15,
                  Math.min(600, Math.round(Number(restDraft) || 90)),
                );
                setRestDraft(String(clamped));
                if (clamped !== settings.logger.defaultRestSeconds) {
                  void saveAndSync({
                    ...settings,
                    logger: {
                      ...settings.logger,
                      defaultRestSeconds: clamped,
                    },
                  });
                }
              }}
              className="w-24 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-right text-base font-medium text-slate-900 md:text-xs dark:border-slate-700 dark:bg-[#0B0E14] dark:text-slate-100"
            />
          </div>

          <ToggleRow
            label="Auto-start rest timer"
            description="Start countdown automatically when you mark a set complete"
            checked={settings.logger.autoStartRestTimer}
            onChange={(checked) =>
              void saveAndSync({
                ...settings,
                logger: { ...settings.logger, autoStartRestTimer: checked },
              })
            }
          />

          <ToggleRow
            label="Timer chime sound"
            description="Play an audio chime & mobile vibration when rest time finishes"
            checked={settings.logger.timerSoundEnabled}
            onChange={(checked) =>
              void saveAndSync({
                ...settings,
                logger: { ...settings.logger, timerSoundEnabled: checked },
              })
            }
          />

          {settings.logger.timerSoundEnabled && (
            <div className="flex flex-wrap items-center justify-between gap-2 pl-2">
              <div>
                <p className="text-xs font-medium text-slate-700 dark:text-slate-300">
                  Rest Timer Alert Tone
                </p>
                <p className="text-[11px] text-slate-500">
                  Choose a synthesized sound preset and test it live
                </p>
              </div>
              <div className="flex items-center gap-2">
                <select
                  value={settings.logger.timerSoundPreset ?? "beep"}
                  onChange={(e) => {
                    const preset = e.target.value as TimerSoundPreset;
                    playTimerChime(preset);
                    void saveAndSync({
                      ...settings,
                      logger: { ...settings.logger, timerSoundPreset: preset },
                    });
                  }}
                  className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-slate-900 dark:border-slate-700 dark:bg-[#0B0E14] dark:text-slate-100"
                >
                  <option value="beep">Digital Beep</option>
                  <option value="bell">Boxing Bell</option>
                  <option value="chime">Soft Chime</option>
                  <option value="pulse">Triple Pulse</option>
                </select>
                <button
                  type="button"
                  onClick={() =>
                    playTimerChime(settings.logger.timerSoundPreset ?? "beep")
                  }
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:border-blue-500/60 hover:text-blue-500 dark:border-slate-700 dark:text-slate-300"
                >
                  <Volume2 className="h-3.5 w-3.5" />
                  Test
                </button>
              </div>
            </div>
          )}

          <ToggleRow
            label="Desktop notification when rest ends"
            description="Show a system notification when your rest countdown reaches zero"
            checked={settings.logger.timerDesktopNotification}
            onChange={(checked) => {
              if (
                checked &&
                typeof Notification !== "undefined" &&
                Notification.permission === "default"
              ) {
                void Notification.requestPermission();
              }
              void saveAndSync({
                ...settings,
                logger: { ...settings.logger, timerDesktopNotification: checked },
              });
            }}
          />

          <ToggleRow
            label="Show RPE column"
            description="Display the Rate of Perceived Exertion (5–10) input in set tables"
            checked={settings.logger.showRpeColumn}
            onChange={(checked) =>
              void saveAndSync({
                ...settings,
                logger: { ...settings.logger, showRpeColumn: checked },
              })
            }
          />

          <ToggleRow
            label="Keep screen awake during workout"
            description="Prevent your iPhone or Mac screen from sleeping while a workout session is active"
            checked={settings.logger.keepScreenAwake}
            onChange={(checked) =>
              void saveAndSync({
                ...settings,
                logger: { ...settings.logger, keepScreenAwake: checked },
              })
            }
          />
        </div>
      </section>

      {/* Barbell Plate Calculator */}
      <section
        id="settings-plates"
        className="scroll-mt-14 rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800/80 dark:bg-[#131822]"
      >
        <div className="flex items-center gap-2">
          <Calculator className="h-4 w-4 text-blue-500" />
          <h2 className="text-sm font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            Barbell Plate Calculator ({activeWeightUnit.toUpperCase()})
          </h2>
        </div>
        <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-12">
          <div className="sm:col-span-4">
            <label className="block text-xs font-medium text-slate-500">
              Bar Weight ({activeWeightUnit})
            </label>
            <input
              type="number"
              inputMode="decimal"
              min={0}
              step={activeWeightUnit === "lb" ? 5 : 2.5}
              value={barWeightDraft}
              onChange={(e) => setBarWeightDraft(e.target.value)}
              onBlur={() => {
                const parsed = Number(barWeightDraft);
                const val =
                  barWeightDraft.trim() === "" || Number.isNaN(parsed)
                    ? activeWeightUnit === "lb"
                      ? 45
                      : 20
                    : Math.max(0, parsed);
                setBarWeightDraft(String(val));
                void saveAndSync({
                  ...settings,
                  plateCalculator:
                    activeWeightUnit === "lb"
                      ? { ...settings.plateCalculator, barWeightLb: val }
                      : { ...settings.plateCalculator, barWeightKg: val },
                });
              }}
              className="mt-1 w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-base font-medium text-slate-900 md:text-xs dark:border-slate-700 dark:bg-[#0B0E14] dark:text-slate-100"
            />
          </div>
          <div className="sm:col-span-8">
            <label className="block text-xs font-medium text-slate-500">
              Available Plates per Side (comma-separated {activeWeightUnit})
            </label>
            <input
              type="text"
              value={platesDraft}
              onChange={(e) => setPlatesDraft(e.target.value)}
              onBlur={() => {
                const parsed = platesDraft
                  .split(",")
                  .map((s) => Number(s.trim()))
                  .filter((n) => !Number.isNaN(n) && n > 0)
                  .sort((a, b) => b - a);
                if (parsed.length === 0) return;
                void saveAndSync({
                  ...settings,
                  plateCalculator:
                    activeWeightUnit === "lb"
                      ? { ...settings.plateCalculator, availablePlatesLb: parsed }
                      : { ...settings.plateCalculator, availablePlatesKg: parsed },
                });
              }}
              placeholder={
                activeWeightUnit === "lb"
                  ? "45, 35, 25, 10, 5, 2.5"
                  : "25, 20, 15, 10, 5, 2.5, 1.25"
              }
              className="mt-1 w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-base font-medium text-slate-900 md:text-xs dark:border-slate-700 dark:bg-[#0B0E14] dark:text-slate-100"
            />
          </div>
        </div>
      </section>

      {/* Cloud Sync (Supabase) */}
      <div id="settings-cloud" className="scroll-mt-14">
        <CloudSyncCard />
      </div>

      {/* Backups & Importers */}
      <section
        id="settings-backups"
        className="scroll-mt-14 rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800/80 dark:bg-[#131822]"
      >
        <div className="flex items-center gap-2">
          <HardDrive className="h-4 w-4 text-blue-500" />
          <h2 className="text-sm font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            Zero-Cost Backups & Migration
          </h2>
        </div>

        <div className="mt-4 space-y-3 border-b border-slate-100 pb-4 dark:border-slate-800/70">
          <ToggleRow
            label="Automatic SQLite backups"
            description="Automatically snapshot your database after finishing a workout and when IronLog exits"
            checked={settings.backup.autoBackupOnClose}
            onChange={(checked) =>
              void saveAndSync({
                ...settings,
                backup: { ...settings.backup, autoBackupOnClose: checked },
              })
            }
          />
          <div className="flex items-center justify-between">
            <div>
              <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
                Backup Retention Count
              </p>
              <p className="text-xs text-slate-500">
                Maximum number of rolling SQLite snapshots kept locally
              </p>
            </div>
            <input
              type="number"
              inputMode="numeric"
              min={1}
              max={100}
              value={retentionDraft}
              onChange={(e) => setRetentionDraft(e.target.value)}
              onBlur={() => {
                const clamped = Math.max(
                  1,
                  Math.min(100, Math.round(Number(retentionDraft) || 14)),
                );
                setRetentionDraft(String(clamped));
                if (clamped !== settings.backup.retentionCount) {
                  void saveAndSync({
                    ...settings,
                    backup: {
                      ...settings.backup,
                      retentionCount: clamped,
                    },
                  });
                }
              }}
              className="w-20 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-right text-base font-medium text-slate-900 md:text-xs dark:border-slate-700 dark:bg-[#0B0E14] dark:text-slate-100"
            />
          </div>
        </div>

        <div className="mt-4 rounded-lg border border-slate-200 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-[#0B0E14]">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-800 dark:text-slate-100">
                <Lock className="h-3.5 w-3.5 text-blue-500" />
                Backup Encryption Passphrase (Optional)
              </div>
              <p className="mt-0.5 text-[11px] text-slate-500">
                Enter 8+ chars to encrypt JSON exports with PBKDF2-SHA256 + Encrypt-then-MAC, or
                leave blank for plain SHA-256-verified JSON.
              </p>
            </div>
            <div className="flex items-center gap-2">
              <input
                type="password"
                value={backupPassphrase}
                onChange={(e) => setBackupPassphrase(e.target.value)}
                placeholder="Optional passphrase (8+ chars)"
                autoComplete="new-password"
                className="w-56 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-[#131822] dark:text-slate-100"
              />
              {pendingEncryptedImport && (
                <button
                  type="button"
                  disabled={importJsonMut.isPending || !backupPassphrase.trim()}
                  onClick={() =>
                    importJsonMut.mutate({
                      jsonContent: pendingEncryptedImport.content,
                      passphrase: backupPassphrase,
                    })
                  }
                  className="inline-flex items-center gap-1 rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-500 disabled:opacity-60"
                >
                  <Lock className="h-3.5 w-3.5" />
                  Decrypt &amp; Import
                </button>
              )}
            </div>
          </div>
        </div>

        <div className="mt-4 flex flex-wrap gap-2.5">
          <button
            onClick={() => sqliteBackupMut.mutate()}
            disabled={sqliteBackupMut.isPending}
            className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-blue-500"
          >
            <DbIcon className="h-3.5 w-3.5" />
            Create SQLite Backup
          </button>

          <button
            onClick={() => exportJsonMut.mutate(backupPassphrase)}
            disabled={exportJsonMut.isPending}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            {backupPassphrase.trim() ? (
              <Lock className="h-3.5 w-3.5 text-blue-500" />
            ) : (
              <Download className="h-3.5 w-3.5" />
            )}
            {backupPassphrase.trim() ? "Export Encrypted JSON" : "Export Full JSON"}
          </button>

          <button
            onClick={() => exportCsvMut.mutate()}
            disabled={exportCsvMut.isPending}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            <FileSpreadsheet className="h-3.5 w-3.5" />
            Export Workouts CSV
          </button>

          <input
            ref={jsonInputRef}
            type="file"
            accept=".json,application/json"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void handleSelectJsonImportFile(f);
              e.target.value = "";
            }}
          />
          <button
            onClick={() => jsonInputRef.current?.click()}
            disabled={importJsonMut.isPending}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            <Upload className="h-3.5 w-3.5" />
            Import JSON Backup
          </button>
        </div>

        {/* 8-Week Sample Demo Dataset */}
        <div className="mt-5 rounded-lg border border-emerald-500/30 bg-emerald-500/5 p-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-900 dark:text-slate-100">
                <Sparkles className="h-4 w-4 text-emerald-500" />
                Explore With 8-Week Sample Demo Data
              </div>
              <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                Populates 32 workouts (Push/Pull/Legs + 5K Run &amp; Row), 4 scheduled routines, PR progression, and 8 weeks of body measurements so every chart, heatmap, and strength standard lights up.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={loadDemoMut.isPending || !settings}
                onClick={() => loadDemoMut.mutate("isolated_profile")}
                className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-50"
              >
                <Sparkles className="h-3.5 w-3.5" />
                {loadDemoMut.isPending ? "Loading..." : "Open Demo Athlete Profile"}
              </button>
              <button
                type="button"
                disabled={loadDemoMut.isPending || !settings}
                onClick={() => setConfirmLoadDemoCurrent(true)}
                className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                Add to Current Profile
              </button>
            </div>
          </div>
        </div>

        {/* Hevy / Strong CSV Importer */}
        <div className="mt-5 rounded-lg border border-slate-200 bg-slate-50 p-4 dark:border-slate-800 dark:bg-[#0B0E14]">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-900 dark:text-slate-100">
                <FileSpreadsheet className="h-4 w-4 text-emerald-500" />
                Import Workout History from Hevy or Strong CSV
              </div>
              <p className="mt-0.5 text-[11px] text-slate-500">
                Auto-matches exercises against your catalog and recalculates all Personal Records.
              </p>
            </div>

            <div className="flex items-center gap-2">
              <select
                value={csvFormat}
                onChange={(e) => setCsvFormat(e.target.value as "hevy" | "strong")}
                className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium dark:border-slate-700 dark:bg-[#131822]"
              >
                <option value="hevy">Hevy CSV</option>
                <option value="strong">Strong CSV</option>
              </select>
              {csvFormat === "strong" && (
                <select
                  value={strongWeightUnit}
                  onChange={(e) => setStrongWeightUnit(e.target.value as "kg" | "lb")}
                  title="Weight unit used in your Strong CSV export"
                  className="rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs font-medium uppercase dark:border-slate-700 dark:bg-[#131822]"
                >
                  <option value="kg">kg</option>
                  <option value="lb">lb</option>
                </select>
              )}
              <input
                ref={csvInputRef}
                type="file"
                accept=".csv,text/csv"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) importCsvMut.mutate(f);
                  e.target.value = "";
                }}
              />
              <button
                onClick={() => csvInputRef.current?.click()}
                disabled={importCsvMut.isPending}
                className="rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500"
              >
                {importCsvMut.isPending ? "Importing..." : "Select CSV"}
              </button>
            </div>
          </div>
        </div>

        {/* Local Backups List */}
        {(backupsQuery.data ?? []).length > 0 && (
          <div className="mt-4">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              Recent Local Backups ({backupsQuery.data?.length})
            </div>
            <ul className="mt-2 divide-y divide-slate-100 text-xs dark:divide-slate-800/70">
              {(backupsQuery.data ?? []).slice(0, 8).map((b) => (
                <li key={b.name} className="flex items-center justify-between gap-3 py-1.5">
                  <span className="truncate font-mono text-slate-700 dark:text-slate-300">
                    {b.name}
                  </span>
                  <div className="flex shrink-0 items-center gap-3">
                    <span className="text-slate-500">
                      {(b.sizeBytes / 1024).toFixed(1)} KB · {b.kind.toUpperCase()}
                    </span>
                    {b.kind === "sqlite" && (
                      <button
                        type="button"
                        disabled={restoreBackupMut.isPending}
                        onClick={() => setRestoringBackupName(b.name)}
                        className="inline-flex items-center gap-1 rounded-md border border-slate-200 px-2 py-1 text-[11px] font-medium text-slate-600 transition hover:border-blue-500/50 hover:text-blue-500 dark:border-slate-700 dark:text-slate-300"
                      >
                        <RotateCcw className="h-3 w-3" />
                        Restore
                      </button>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          </div>
        )}
      </section>

      {/* Local Storage Diagnostics & Data Integrity */}
      <section
        id="settings-integrity"
        className="scroll-mt-14 rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800/80 dark:bg-[#131822]"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-4 w-4 text-emerald-500" />
            <h2 className="text-sm font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Local SQLite Storage &amp; Integrity
            </h2>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={integrityMut.isPending}
              onClick={() => integrityMut.mutate(false)}
              className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:border-blue-500/60 hover:text-blue-500 disabled:opacity-50 dark:border-slate-700 dark:text-slate-200"
            >
              {integrityMut.isPending ? "Checking..." : "Run Integrity Check"}
            </button>
            <button
              type="button"
              disabled={integrityMut.isPending}
              onClick={() => integrityMut.mutate(true)}
              className="rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-50"
            >
              Repair &amp; Vacuum
            </button>
          </div>
        </div>

        {integrityReport && (
          <div className="mt-3 grid grid-cols-2 gap-2 rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs sm:grid-cols-4 dark:border-slate-800 dark:bg-[#0B0E14]">
            <div>
              <div className="text-[10px] uppercase text-slate-500">SQLite B-Tree</div>
              <div
                className={`mt-0.5 font-semibold ${
                  integrityReport.sqliteIntegrityOk ? "text-emerald-500" : "text-rose-500"
                }`}
              >
                {integrityReport.sqliteIntegrityOk ? "Healthy (OK)" : "Issue Detected"}
              </div>
            </div>
            <div>
              <div className="text-[10px] uppercase text-slate-500">Foreign Keys</div>
              <div
                className={`mt-0.5 font-semibold ${
                  integrityReport.foreignKeyViolations === 0
                    ? "text-emerald-500"
                    : "text-rose-500"
                }`}
              >
                {integrityReport.foreignKeyViolations === 0
                  ? "0 violations"
                  : `${integrityReport.foreignKeyViolations} violation(s)`}
              </div>
            </div>
            <div>
              <div className="text-[10px] uppercase text-slate-500">Workout Totals</div>
              <div
                className={`mt-0.5 font-semibold ${
                  integrityReport.mismatchedWorkoutTotals === 0
                    ? "text-emerald-500"
                    : "text-amber-500"
                }`}
              >
                {integrityReport.mismatchedWorkoutTotals === 0
                  ? "All synced"
                  : `${integrityReport.mismatchedWorkoutTotals} drifted`}
              </div>
            </div>
            <div>
              <div className="text-[10px] uppercase text-slate-500">Photo Files</div>
              <div
                className={`mt-0.5 font-semibold ${
                  integrityReport.missingPhotoFiles === 0 &&
                  integrityReport.orphanedPhotoFiles === 0
                    ? "text-emerald-500"
                    : "text-amber-500"
                }`}
              >
                {integrityReport.missingPhotoFiles === 0 &&
                integrityReport.orphanedPhotoFiles === 0
                  ? "Clean"
                  : `${integrityReport.missingPhotoFiles} missing · ${integrityReport.orphanedPhotoFiles} orphan`}
              </div>
            </div>
          </div>
        )}
        {bootstrap ? (
          <div className="mt-3 space-y-2 text-xs text-slate-600 dark:text-slate-300">
            <p className="break-all font-mono text-[11px] text-slate-500 dark:text-slate-400">
              {bootstrap.dbPath}
            </p>
            <div className="grid grid-cols-2 gap-3 pt-2 sm:grid-cols-4">
              <StatTile label="Exercises" value={bootstrap.exerciseCount} />
              <StatTile label="Muscle Groups" value={bootstrap.muscleGroupCount} />
              <StatTile label="Routines" value={bootstrap.routineCount} />
              <StatTile label="Workouts" value={bootstrap.workoutCount} />
            </div>
          </div>
        ) : (
          <p className="mt-2 text-xs text-slate-400">Initializing database info...</p>
        )}

        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-4 dark:border-slate-800/80">
          <div>
            <p className="text-xs font-medium text-slate-700 dark:text-slate-300">
              Reset Display &amp; Logger Preferences
            </p>
            <p className="text-[11px] text-slate-500">
              Restores default theme, units, rest timer, and barbell plates without affecting workouts, routines, or Cloud Sync.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setConfirmResetPrefs(true)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-600 transition hover:border-rose-500/50 hover:text-rose-500 dark:border-slate-700 dark:text-slate-300"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Reset to Defaults
          </button>
        </div>
      </section>

      {confirmResetPrefs && (
        <ConfirmDialog
          title="Reset Preferences to Defaults?"
          description="This resets theme, units, analytics formula, rest timer, and barbell plate calculator settings to factory defaults. All workouts, routines, measurements, photos, and Cloud Sync settings remain completely untouched."
          confirmLabel="Reset Preferences"
          tone="primary"
          onCancel={() => setConfirmResetPrefs(false)}
          onConfirm={() => {
            const next: AppSettings = {
              ...settings,
              theme: "dark",
              units: { weight: "kg", distance: "km", measurement: "cm" },
              analytics: {
                e1rmFormula: "epley",
                secondaryMuscleFactor: 0.5,
                weekStartsOn: "monday",
              },
              logger: {
                defaultRestSeconds: 90,
                autoStartRestTimer: true,
                timerSoundEnabled: true,
                timerDesktopNotification: true,
                showRpeColumn: true,
                keepScreenAwake: false,
                previousSetMode: "overall",
                timerSoundPreset: "beep",
              },
              plateCalculator: {
                barWeightKg: 20,
                availablePlatesKg: [25, 20, 15, 10, 5, 2.5, 1.25],
                barWeightLb: 45,
                availablePlatesLb: [45, 35, 25, 10, 5, 2.5],
              },
            };
            void save(next);
            useSyncStore.getState().scheduleSync(queryClient);
            setConfirmResetPrefs(false);
            toast.success("Preferences reset to factory defaults");
          }}
        />
      )}

      {confirmLoadDemoCurrent && (
        <ConfirmDialog
          title="Add 8-Week Sample Data to Current Profile?"
          description="This will import 32 sample workouts, 4 routines, and 80 body measurements directly into your currently active profile (a pre-import SQLite safety backup is created automatically). If you want to keep your personal history separate, cancel and click 'Open Demo Athlete Profile' instead."
          confirmLabel="Add Sample Data"
          tone="primary"
          isPending={loadDemoMut.isPending}
          onCancel={() => setConfirmLoadDemoCurrent(false)}
          onConfirm={() => loadDemoMut.mutate("current_profile")}
        />
      )}

      {restoringBackupName && (
        <ConfirmDialog
          title="Restore SQLite Backup?"
          description={`Replace the current profile database with "${restoringBackupName}"? A safety snapshot of your current database will be saved automatically before restoring.`}
          confirmLabel="Restore Backup"
          tone="primary"
          isPending={restoreBackupMut.isPending}
          onCancel={() => setRestoringBackupName(null)}
          onConfirm={() => restoreBackupMut.mutate(restoringBackupName)}
        />
      )}
    </div>
  );
}

function ToggleRow({
  label,
  description,
  checked,
  onChange,
}: {
  label: string;
  description: string;
  checked: boolean;
  onChange: (next: boolean) => void;
}) {
  return (
    <div className="flex items-center justify-between gap-4">
      <div>
        <p className="text-sm font-medium text-slate-900 dark:text-slate-100">{label}</p>
        <p className="text-xs text-slate-500">{description}</p>
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        onClick={() => onChange(!checked)}
        className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors ${
          checked ? "bg-blue-600" : "bg-slate-300 dark:bg-slate-700"
        }`}
      >
        <span
          className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow-sm transition ${
            checked ? "translate-x-5" : "translate-x-0"
          }`}
        />
      </button>
    </div>
  );
}

function StatTile({ label, value }: { label: string; value: number }) {
  return (
    <div className="rounded-lg border border-slate-100 bg-slate-50 p-3 dark:border-slate-800 dark:bg-[#0B0E14]">
      <div className="text-lg font-semibold text-slate-900 dark:text-slate-100">{value}</div>
      <div className="text-[11px] text-slate-500">{label}</div>
    </div>
  );
}
