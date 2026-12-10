import { useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Database as DbIcon,
  Download,
  FileSpreadsheet,
  HardDrive,
  Moon,
  Sun,
  Upload,
} from "lucide-react";
import { BootstrapInfo, ipc } from "../../lib/ipc";
import { useSettingsStore } from "../../stores/useSettingsStore";

export function SettingsView({ bootstrap }: { bootstrap?: BootstrapInfo }) {
  const queryClient = useQueryClient();
  const { settings, save } = useSettingsStore();
  const jsonInputRef = useRef<HTMLInputElement>(null);
  const csvInputRef = useRef<HTMLInputElement>(null);
  const [csvFormat, setCsvFormat] = useState<"hevy" | "strong">("hevy");
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const backupsQuery = useQuery({
    queryKey: ["backups"],
    queryFn: ipc.listBackups,
  });

  const invalidateAllData = () => {
    queryClient.invalidateQueries({ queryKey: ["bootstrap"] });
    queryClient.invalidateQueries({ queryKey: ["backups"] });
    queryClient.invalidateQueries({ queryKey: ["exercises"] });
    queryClient.invalidateQueries({ queryKey: ["routines"] });
    queryClient.invalidateQueries({ queryKey: ["workoutHistory"] });
    queryClient.invalidateQueries({ queryKey: ["analyticsOverview"] });
    queryClient.invalidateQueries({ queryKey: ["analyticsMuscles"] });
    queryClient.invalidateQueries({ queryKey: ["analyticsPrLedger"] });
    queryClient.invalidateQueries({ queryKey: ["measurementMetrics"] });
  };

  const sqliteBackupMut = useMutation({
    mutationFn: ipc.createSqliteBackup,
    onSuccess: (info) => {
      setStatusMessage(`SQLite hot backup created: ${info.name}`);
      queryClient.invalidateQueries({ queryKey: ["backups"] });
    },
  });

  const exportJsonMut = useMutation({
    mutationFn: ipc.exportFullJson,
    onSuccess: (res) => {
      // Trigger local file download in addition to saving inside $APPDATA/backups/
      const blob = new Blob([res.jsonContent], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `ironlog-backup-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
      setStatusMessage(
        `Exported ${res.workoutCount} workouts, ${res.routineCount} routines, and ${res.measurementCount} measurements to JSON.`,
      );
      queryClient.invalidateQueries({ queryKey: ["backups"] });
    },
  });

  const importJsonMut = useMutation({
    mutationFn: async (file: File) => {
      const text = await file.text();
      return ipc.importFullJson(text);
    },
    onSuccess: (sum) => {
      setStatusMessage(
        `JSON import complete: ${sum.workoutsImported} workouts (${sum.setsImported} sets), ${sum.routinesImported} routines, ${sum.measurementsImported} measurements.`,
      );
      invalidateAllData();
    },
  });

  const importCsvMut = useMutation({
    mutationFn: async (file: File) => {
      const text = await file.text();
      return ipc.importCsv(csvFormat, text);
    },
    onSuccess: (sum) => {
      setStatusMessage(
        `${csvFormat.toUpperCase()} CSV imported: ${sum.workoutsImported} workouts, ${sum.setsImported} sets, ${sum.customExercisesCreated} new custom exercises.`,
      );
      invalidateAllData();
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

      {statusMessage && (
        <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-xs font-medium text-emerald-500">
          {statusMessage}
        </div>
      )}

      {/* Appearance */}
      <section className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800/80 dark:bg-[#131822]">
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
      <section className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800/80 dark:bg-[#131822]">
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
                Estimated 1RM Formula
              </p>
              <p className="text-xs text-slate-500">
                Used for strength curves and e1RM personal records
              </p>
            </div>
            <select
              value={settings.analytics.e1rmFormula}
              onChange={(e) =>
                save({
                  ...settings,
                  analytics: {
                    ...settings.analytics,
                    e1rmFormula: e.target.value as "epley" | "brzycki",
                  },
                })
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
                Default Rest Timer (seconds)
              </p>
              <p className="text-xs text-slate-500">
                Fallback rest interval when an exercise has no override
              </p>
            </div>
            <input
              type="number"
              min={15}
              max={600}
              step={15}
              value={settings.logger.defaultRestSeconds}
              onChange={(e) =>
                save({
                  ...settings,
                  logger: {
                    ...settings.logger,
                    defaultRestSeconds: Math.max(15, Number(e.target.value) || 90),
                  },
                })
              }
              className="w-24 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-right text-xs font-medium text-slate-900 dark:border-slate-700 dark:bg-[#0B0E14] dark:text-slate-100"
            />
          </div>
        </div>
      </section>

      {/* Backups & Importers */}
      <section className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800/80 dark:bg-[#131822]">
        <div className="flex items-center gap-2">
          <HardDrive className="h-4 w-4 text-blue-500" />
          <h2 className="text-sm font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            Zero-Cost Backups & Migration
          </h2>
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
            onClick={() => exportJsonMut.mutate()}
            disabled={exportJsonMut.isPending}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            <Download className="h-3.5 w-3.5" />
            Export Full JSON
          </button>

          <input
            ref={jsonInputRef}
            type="file"
            accept=".json,application/json"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) importJsonMut.mutate(f);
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
              {(backupsQuery.data ?? []).slice(0, 6).map((b) => (
                <li key={b.name} className="flex items-center justify-between py-1.5">
                  <span className="font-mono text-slate-700 dark:text-slate-300">{b.name}</span>
                  <span className="text-slate-500">
                    {(b.sizeBytes / 1024).toFixed(1)} KB · {b.kind.toUpperCase()}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </section>

      {/* Local Storage Diagnostics */}
      <section className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800/80 dark:bg-[#131822]">
        <div className="flex items-center gap-2">
          <DbIcon className="h-4 w-4 text-emerald-500" />
          <h2 className="text-sm font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            Local SQLite Storage ($0 Server Cost)
          </h2>
        </div>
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
      </section>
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
