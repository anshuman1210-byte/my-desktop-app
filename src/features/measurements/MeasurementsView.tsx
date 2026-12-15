import { useMemo, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  ArrowLeftRight,
  Camera,
  Columns2,
  Download,
  Eye,
  EyeOff,
  ImagePlus,
  Lock,
  Minus,
  Plus,
  Ruler,
  SlidersHorizontal,
  Trash2,
  TrendingDown,
  TrendingUp,
} from "lucide-react";
import { ipc, MeasurementMetric, ProgressPhoto } from "../../lib/ipc";
import {
  cmToIn,
  downloadOrShareTextFile,
  inToCm,
  kgToLb,
  lbToKg,
  todayLocalIsoDate,
} from "../../lib/units";
import { useSettingsStore } from "../../stores/useSettingsStore";
import { useSyncStore } from "../../stores/useSyncStore";
import { toast } from "../../stores/useToastStore";
import { ConfirmDialog } from "../../components/ui/ConfirmDialog";

const RANGES: { label: string; days: number | null }[] = [
  { label: "30D", days: 30 },
  { label: "90D", days: 90 },
  { label: "6M", days: 180 },
  { label: "1Y", days: 365 },
  { label: "ALL", days: null },
];

export function MeasurementsView() {
  const [tab, setTab] = useState<"metrics" | "photos">("metrics");

  return (
    <div className="mx-auto flex h-full max-w-6xl flex-col gap-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900 dark:text-slate-100">
            Body Measurements & Progress
          </h1>
          <p className="mt-0.5 text-sm text-slate-500 dark:text-slate-400">
            Track body weight with 7-day EMA smoothing, circumferences, and private local progress photos.
          </p>
        </div>

        <div className="flex rounded-lg border border-slate-200 bg-white p-1 dark:border-slate-800 dark:bg-[#131822]">
          <button
            onClick={() => setTab("metrics")}
            className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition ${
              tab === "metrics"
                ? "bg-blue-600 text-white"
                : "text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200"
            }`}
          >
            <Ruler className="h-3.5 w-3.5" />
            Body Metrics
          </button>
          <button
            onClick={() => setTab("photos")}
            className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition ${
              tab === "photos"
                ? "bg-blue-600 text-white"
                : "text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200"
            }`}
          >
            <Camera className="h-3.5 w-3.5" />
            Progress Photos
          </button>
        </div>
      </div>

      {tab === "metrics" ? <MetricsPanel /> : <PhotosPanel />}
    </div>
  );
}

function MetricsPanel() {
  const queryClient = useQueryClient();
  const settings = useSettingsStore((s) => s.settings);
  const weightUnit = settings?.units.weight ?? "kg";
  const lengthUnit = settings?.units.measurement ?? "cm";

  const [selectedMetricId, setSelectedMetricId] = useState("body_weight");
  const [days, setDays] = useState<number | null>(90);
  const [inputValue, setInputValue] = useState("");
  const [inputDate, setInputDate] = useState(() => todayLocalIsoDate());
  const [inputNotes, setInputNotes] = useState("");
  const [showNewMetric, setShowNewMetric] = useState(false);
  const [newMetricName, setNewMetricName] = useState("");
  const [newMetricUnit, setNewMetricUnit] = useState("bpm");
  const [deletingMetric, setDeletingMetric] = useState<MeasurementMetric | null>(null);

  const metricsQuery = useQuery({
    queryKey: ["measurementMetrics"],
    queryFn: ipc.listMeasurementMetrics,
  });

  const seriesQuery = useQuery({
    queryKey: ["measurementSeries", selectedMetricId, days],
    queryFn: () => ipc.getMeasurementSeries(selectedMetricId, days),
    enabled: !!selectedMetricId,
  });

  const selectedMetric = useMemo(
    () => (metricsQuery.data ?? []).find((m) => m.id === selectedMetricId),
    [metricsQuery.data, selectedMetricId],
  );

  const unitLabelFor = (m?: MeasurementMetric) => {
    if (!m) return "";
    if (m.unitCategory === "weight") return weightUnit;
    if (m.unitCategory === "length") return lengthUnit;
    if (m.unitCategory === "percentage") return "%";
    return m.customUnit ?? "";
  };

  const toDisplay = (val: number, m?: MeasurementMetric) => {
    if (!m) return val;
    if (m.unitCategory === "weight" && weightUnit === "lb") return kgToLb(val);
    if (m.unitCategory === "length" && lengthUnit === "in") return cmToIn(val);
    return Math.round(val * 10) / 10;
  };

  const toCanonical = (val: number, m?: MeasurementMetric) => {
    if (!m) return val;
    if (m.unitCategory === "weight" && weightUnit === "lb") return lbToKg(val);
    if (m.unitCategory === "length" && lengthUnit === "in") return inToCm(val);
    return val;
  };

  const logMut = useMutation({
    mutationFn: () => {
      const parsed = Number(inputValue);
      const isoDate = `${inputDate}T12:00:00Z`;
      return ipc.logMeasurement({
        metricId: selectedMetricId,
        valueCanonical: toCanonical(parsed, selectedMetric),
        recordedAt: isoDate,
        notes: inputNotes.trim() || null,
      });
    },
    onSuccess: () => {
      const loggedVal = inputValue;
      setInputValue("");
      setInputNotes("");
      queryClient.invalidateQueries({ queryKey: ["measurementMetrics"] });
      queryClient.invalidateQueries({ queryKey: ["measurementSeries"] });
      useSyncStore.getState().scheduleSync(queryClient);
      toast.success(
        `Logged ${selectedMetric?.name ?? "measurement"}: ${loggedVal} ${unitLabelFor(selectedMetric)}`.trim(),
      );
    },
  });

  const deleteMut = useMutation({
    mutationFn: ipc.deleteMeasurement,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["measurementMetrics"] });
      queryClient.invalidateQueries({ queryKey: ["measurementSeries"] });
      useSyncStore.getState().scheduleSync(queryClient);
      toast.info("Measurement entry deleted");
    },
  });

  const createMetricMut = useMutation({
    mutationFn: () =>
      ipc.createMeasurementMetric({
        name: newMetricName.trim(),
        unitCategory: "custom",
        customUnit: newMetricUnit.trim() || null,
      }),
    onSuccess: (created) => {
      queryClient.invalidateQueries({ queryKey: ["measurementMetrics"] });
      setSelectedMetricId(created.id);
      setNewMetricName("");
      setShowNewMetric(false);
      useSyncStore.getState().scheduleSync(queryClient);
      toast.success(`Custom metric "${created.name}" created`);
    },
  });

  const deleteMetricMut = useMutation({
    mutationFn: (metricId: string) => ipc.deleteMeasurementMetric(metricId),
    onSuccess: (_res, deletedId) => {
      const deletedName = deletingMetric?.name;
      setDeletingMetric(null);
      if (selectedMetricId === deletedId) {
        setSelectedMetricId("body_weight");
      }
      queryClient.invalidateQueries({ queryKey: ["measurementMetrics"] });
      queryClient.invalidateQueries({ queryKey: ["measurementSeries"] });
      useSyncStore.getState().scheduleSync(queryClient);
      toast.info(deletedName ? `Deleted metric "${deletedName}"` : "Custom metric deleted");
    },
  });

  const unitLabel = unitLabelFor(selectedMetric);
  const series = seriesQuery.data;

  const chartData = useMemo(
    () =>
      (series?.points ?? []).map((p) => ({
        date: p.dateLabel.slice(5),
        raw: toDisplay(p.valueCanonical, selectedMetric),
        ema7: toDisplay(p.ema7Canonical, selectedMetric),
      })),
    [series, selectedMetric, weightUnit, lengthUnit],
  );

  return (
    <div className="grid flex-1 grid-cols-1 gap-5 overflow-hidden lg:grid-cols-12">
      {/* Left Metric Selector */}
      <div className="flex flex-col rounded-xl border border-slate-200 bg-white lg:col-span-4 dark:border-slate-800/80 dark:bg-[#131822]">
        <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3 dark:border-slate-800">
          <span className="text-xs font-semibold uppercase tracking-wider text-slate-500">
            Metrics
          </span>
          <button
            onClick={() => setShowNewMetric((v) => !v)}
            className="inline-flex items-center gap-1 text-xs font-medium text-blue-500 hover:text-blue-400"
          >
            <Plus className="h-3.5 w-3.5" />
            Custom
          </button>
        </div>

        {showNewMetric && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (newMetricName.trim()) createMetricMut.mutate();
            }}
            className="space-y-2 border-b border-slate-200 p-3 dark:border-slate-800"
          >
            <input
              type="text"
              value={newMetricName}
              onChange={(e) => setNewMetricName(e.target.value)}
              placeholder="Metric name (e.g. Resting HR)"
              className="w-full rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-[#0B0E14]"
            />
            <div className="flex gap-2">
              <input
                type="text"
                value={newMetricUnit}
                onChange={(e) => setNewMetricUnit(e.target.value)}
                placeholder="Unit (e.g. bpm)"
                className="flex-1 rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-[#0B0E14]"
              />
              <button
                type="submit"
                className="rounded-md bg-blue-600 px-3 py-1.5 text-xs font-medium text-white"
              >
                Add
              </button>
            </div>
          </form>
        )}

        <div className="flex-1 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800/70">
          {(metricsQuery.data ?? []).map((m) => {
            const active = m.id === selectedMetricId;
            return (
              <div
                key={m.id}
                onClick={() => setSelectedMetricId(m.id)}
                className={`flex w-full cursor-pointer items-center justify-between gap-2 px-4 py-2.5 text-left transition ${
                  active
                    ? "bg-blue-600/10 text-blue-600 dark:bg-blue-500/15 dark:text-blue-400"
                    : "hover:bg-slate-50 dark:hover:bg-slate-800/50"
                }`}
              >
                <span className="truncate text-sm font-medium">{m.name}</span>
                <div className="flex shrink-0 items-center gap-1.5">
                  <span className="text-xs text-slate-500">
                    {m.latestValueCanonical !== null
                      ? `${toDisplay(m.latestValueCanonical, m)} ${unitLabelFor(m)}`
                      : "—"}
                  </span>
                  {!m.isBuiltin && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setDeletingMetric(m);
                      }}
                      title="Delete custom metric"
                      className="rounded p-1 text-slate-400 hover:text-rose-500"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Right Detail & Trend Panel */}
      <div className="space-y-5 overflow-y-auto pr-1 lg:col-span-8">
        {/* Quick Log Bar */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (Number(inputValue) > 0) logMut.mutate();
          }}
          className="grid grid-cols-1 gap-3 rounded-xl border border-slate-200 bg-white p-4 sm:grid-cols-12 dark:border-slate-800/80 dark:bg-[#131822]"
        >
          <div className="sm:col-span-3">
            <label className="block text-[11px] font-medium text-slate-500">
              {selectedMetric?.name ?? "Value"} ({unitLabel})
            </label>
            <input
              type="number"
              step="0.1"
              required
              value={inputValue}
              onChange={(e) => setInputValue(e.target.value)}
              placeholder="0.0"
              className="mt-1 w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-sm font-medium dark:border-slate-700 dark:bg-[#0B0E14]"
            />
          </div>
          <div className="sm:col-span-3">
            <label className="block text-[11px] font-medium text-slate-500">Date</label>
            <input
              type="date"
              value={inputDate}
              onChange={(e) => setInputDate(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-sm dark:border-slate-700 dark:bg-[#0B0E14]"
            />
          </div>
          <div className="sm:col-span-4">
            <label className="block text-[11px] font-medium text-slate-500">
              Notes (optional)
            </label>
            <input
              type="text"
              value={inputNotes}
              onChange={(e) => setInputNotes(e.target.value)}
              placeholder="e.g. Morning fasted"
              className="mt-1 w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-sm dark:border-slate-700 dark:bg-[#0B0E14]"
            />
          </div>
          <div className="flex items-end sm:col-span-2">
            <button
              type="submit"
              disabled={logMut.isPending}
              className="w-full rounded-lg bg-blue-600 py-2 text-xs font-semibold text-white hover:bg-blue-500 disabled:opacity-50"
            >
              Log Entry
            </button>
          </div>
        </form>

        {/* Chart Card */}
        <section className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800/80 dark:bg-[#131822]">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                {selectedMetric?.name} Trend (Raw vs 7-Day EMA)
              </h2>
              {series?.latestValue !== null && series?.latestValue !== undefined && (() => {
                const points = series.points ?? [];
                const firstVal = points.length > 0 ? points[0].valueCanonical : null;
                const latestEma = points.length > 0 ? points[points.length - 1].ema7Canonical : null;
                const deltaPct =
                  series.deltaFromStart !== null && firstVal && firstVal !== 0
                    ? Math.round((series.deltaFromStart / firstVal) * 1000) / 10
                    : null;
                const delta = series.deltaFromStart;
                const activeRangeLabel = RANGES.find((r) => r.days === days)?.label ?? "ALL";
                return (
                  <div className="mt-2 flex flex-wrap items-center gap-2 text-xs">
                    <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2.5 py-0.5 text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                      Latest:
                      <strong className="text-slate-900 dark:text-slate-100">
                        {toDisplay(series.latestValue, selectedMetric)} {unitLabel}
                      </strong>
                    </span>
                    {latestEma !== null && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-blue-500/10 px-2.5 py-0.5 text-blue-600 dark:text-blue-400">
                        7d EMA:
                        <strong>
                          {toDisplay(latestEma, selectedMetric)} {unitLabel}
                        </strong>
                      </span>
                    )}
                    {delta !== null && (
                      <span
                        className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 font-semibold ${
                          delta > 0
                            ? "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400"
                            : delta < 0
                              ? "bg-blue-500/15 text-blue-600 dark:text-blue-400"
                              : "bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400"
                        }`}
                      >
                        {delta > 0 ? (
                          <TrendingUp className="h-3 w-3" />
                        ) : delta < 0 ? (
                          <TrendingDown className="h-3 w-3" />
                        ) : (
                          <Minus className="h-3 w-3" />
                        )}
                        {delta > 0 ? "+" : ""}
                        {toDisplay(delta, selectedMetric)} {unitLabel}
                        {deltaPct !== null && (
                          <span className="opacity-80">
                            ({deltaPct > 0 ? "+" : ""}
                            {deltaPct}%)
                          </span>
                        )}
                        <span className="text-[10px] font-normal opacity-75">
                          · {activeRangeLabel}
                        </span>
                      </span>
                    )}
                  </div>
                );
              })()}
            </div>

            <div className="flex gap-1">
              {RANGES.map((r) => (
                <button
                  key={r.label}
                  onClick={() => setDays(r.days)}
                  className={`rounded-md px-2.5 py-1 text-[11px] font-semibold ${
                    days === r.days
                      ? "bg-blue-600 text-white"
                      : "text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
                  }`}
                >
                  {r.label}
                </button>
              ))}
            </div>
          </div>

          <div className="mt-4 h-56">
            {chartData.length === 0 ? (
              <div className="flex h-full items-center justify-center rounded-lg border border-dashed border-slate-200 text-xs text-slate-500 dark:border-slate-800">
                Log entries above to see your trendline and 7-day EMA curve.
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={chartData}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#1E293B" vertical={false} />
                  <XAxis dataKey="date" stroke="#64748B" fontSize={11} />
                  <YAxis stroke="#64748B" fontSize={11} domain={["auto", "auto"]} />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: "#0F172A",
                      borderColor: "#1E293B",
                      borderRadius: "0.5rem",
                      fontSize: "12px",
                    }}
                  />
                  <Line
                    type="monotone"
                    dataKey="raw"
                    name={`Raw (${unitLabel})`}
                    stroke="#64748B"
                    strokeWidth={1.5}
                    dot={{ r: 3 }}
                  />
                  <Line
                    type="monotone"
                    dataKey="ema7"
                    name={`7-Day EMA (${unitLabel})`}
                    stroke="#3B82F6"
                    strokeWidth={2.5}
                    dot={false}
                  />
                </LineChart>
              </ResponsiveContainer>
            )}
          </div>

          {chartData.length > 0 && (() => {
            const vals = chartData.map((d) => d.raw);
            const minVal = Math.min(...vals);
            const maxVal = Math.max(...vals);
            const avgVal =
              Math.round((vals.reduce((a, b) => a + b, 0) / vals.length) * 10) / 10;
            return (
              <div className="mt-4 grid grid-cols-3 gap-2 border-t border-slate-100 pt-3 text-center dark:border-slate-800/80">
                <div className="rounded-lg bg-slate-50 px-2.5 py-2 dark:bg-[#0B0E14]">
                  <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                    Min
                  </div>
                  <div className="mt-0.5 font-mono text-xs font-bold text-slate-900 dark:text-slate-100">
                    {minVal} {unitLabel}
                  </div>
                </div>
                <div className="rounded-lg bg-slate-50 px-2.5 py-2 dark:bg-[#0B0E14]">
                  <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                    Average
                  </div>
                  <div className="mt-0.5 font-mono text-xs font-bold text-blue-600 dark:text-blue-400">
                    {avgVal} {unitLabel}
                  </div>
                </div>
                <div className="rounded-lg bg-slate-50 px-2.5 py-2 dark:bg-[#0B0E14]">
                  <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                    Max
                  </div>
                  <div className="mt-0.5 font-mono text-xs font-bold text-slate-900 dark:text-slate-100">
                    {maxVal} {unitLabel}
                  </div>
                </div>
              </div>
            );
          })()}
        </section>

        {/* Entries Table */}
        {(series?.points.length ?? 0) > 0 && (
          <section className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800/80 dark:bg-[#131822]">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                Logged Entries ({series?.points.length ?? 0})
              </h3>
              <button
                type="button"
                onClick={async () => {
                  const pts = series?.points ?? [];
                  const csvCell = (val: string) => {
                    const safe = /^[=+\-@\t\r]/.test(val) ? `'${val}` : val;
                    return `"${safe.replace(/"/g, '""')}"`;
                  };
                  const header = [
                    "Date",
                    `${selectedMetric?.name ?? "Metric"} (${unitLabel})`,
                    `7-Day EMA (${unitLabel})`,
                    "Notes",
                  ];
                  const rows = pts.map((p) => [
                    p.dateLabel,
                    String(toDisplay(p.valueCanonical, selectedMetric)),
                    String(toDisplay(p.ema7Canonical, selectedMetric)),
                    p.notes ?? "",
                  ]);
                  const csv = [header, ...rows]
                    .map((r) => r.map(csvCell).join(","))
                    .join("\n");
                  const slug = (selectedMetric?.name ?? "metric")
                    .toLowerCase()
                    .replace(/[^a-z0-9]+/g, "-")
                    .replace(/(^-|-$)/g, "");
                  await downloadOrShareTextFile(
                    csv,
                    `ironlog-${slug || "measurement"}-${todayLocalIsoDate()}.csv`,
                    "text/csv",
                  );
                  toast.success(`Exported ${pts.length} ${selectedMetric?.name ?? ""} entries to CSV`.trim());
                }}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-2.5 py-1 text-[11px] font-medium text-slate-600 transition hover:border-blue-500/50 hover:text-blue-500 dark:border-slate-700 dark:text-slate-300"
              >
                <Download className="h-3 w-3" />
                Export CSV
              </button>
            </div>
            <div className="mt-3 divide-y divide-slate-100 dark:divide-slate-800/70">
              {[...(series?.points ?? [])].reverse().map((p) => (
                <div
                  key={p.id}
                  className="flex items-center justify-between py-2 text-xs"
                >
                  <div className="flex items-center gap-3">
                    <span className="font-mono text-slate-500">{p.dateLabel}</span>
                    <span className="font-semibold text-slate-900 dark:text-slate-100">
                      {toDisplay(p.valueCanonical, selectedMetric)} {unitLabel}
                    </span>
                    <span className="text-[11px] text-blue-400">
                      EMA: {toDisplay(p.ema7Canonical, selectedMetric)}
                    </span>
                    {p.notes && <span className="text-slate-500">· {p.notes}</span>}
                  </div>
                  <button
                    onClick={() => deleteMut.mutate(p.id)}
                    className="rounded p-1 text-slate-400 hover:text-rose-500"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}
            </div>
          </section>
        )}
      </div>

      {deletingMetric && (
        <ConfirmDialog
          title="Delete Custom Metric?"
          description={`Permanently delete "${deletingMetric.name}" and all ${deletingMetric.entryCount} logged entries for it?`}
          confirmLabel="Delete Metric"
          isPending={deleteMetricMut.isPending}
          onCancel={() => setDeletingMetric(null)}
          onConfirm={() => deleteMetricMut.mutate(deletingMetric.id)}
        />
      )}
    </div>
  );
}

function renderScaledJpegBase64(
  img: HTMLImageElement,
  maxDim: number,
  quality: number,
): string {
  const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(img.width * scale));
  canvas.height = Math.max(1, Math.round(img.height * scale));
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    throw new Error("Canvas unavailable");
  }
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  const dataUrl = canvas.toDataURL("image/jpeg", quality);
  return dataUrl.split(",")[1] ?? "";
}

async function compressImageWithThumb(
  file: File,
): Promise<{ base64: string; thumbBase64: string; mime: string }> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      try {
        const base64 = renderScaledJpegBase64(img, 1280, 0.82);
        const thumbBase64 = renderScaledJpegBase64(img, 320, 0.72);
        URL.revokeObjectURL(url);
        resolve({ base64, thumbBase64, mime: "image/jpeg" });
      } catch (err) {
        URL.revokeObjectURL(url);
        reject(err instanceof Error ? err : new Error("Failed to compress image"));
      }
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("Failed to read image"));
    };
    img.src = url;
  });
}

function PhotosPanel() {
  const queryClient = useQueryClient();
  const fileRef = useRef<HTMLInputElement>(null);
  const cameraRef = useRef<HTMLInputElement>(null);
  const [pose, setPose] = useState<"front" | "side" | "back" | "other">("front");
  const [date, setDate] = useState(() => todayLocalIsoDate());
  const [compareIds, setCompareIds] = useState<[string | null, string | null]>([
    null,
    null,
  ]);
  const [compareMode, setCompareMode] = useState<"side" | "slider">("side");
  const [sliderPct, setSliderPct] = useState(50);
  const [deletingPhoto, setDeletingPhoto] = useState<ProgressPhoto | null>(null);
  const [privacyBlur, setPrivacyBlur] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem("ironlog_photos_privacy_blur");
      return saved === null ? true : saved === "true";
    } catch {
      return true;
    }
  });

  const togglePrivacyBlur = () => {
    setPrivacyBlur((prev) => {
      const next = !prev;
      try {
        localStorage.setItem("ironlog_photos_privacy_blur", String(next));
      } catch {
        // ignore storage restrictions
      }
      return next;
    });
  };

  const photosQuery = useQuery({
    queryKey: ["progressPhotos"],
    queryFn: ipc.listPhotos,
  });

  const savePhotoMut = useMutation({
    mutationFn: async (file: File) => {
      const { base64, thumbBase64, mime } = await compressImageWithThumb(file);
      return ipc.savePhotoBase64({
        dataBase64: base64,
        thumbBase64,
        mimeType: mime,
        pose,
        recordedAt: `${date}T12:00:00Z`,
        notes: null,
      });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["progressPhotos"] });
      useSyncStore.getState().scheduleSync(queryClient);
      toast.success("Progress photo saved locally (EXIF stripped)");
    },
  });

  const deletePhotoMut = useMutation({
    mutationFn: ipc.deletePhoto,
    onSuccess: (_res, deletedId) => {
      setCompareIds(([l, r]) => [
        l === deletedId ? null : l,
        r === deletedId ? null : r,
      ]);
      setDeletingPhoto(null);
      queryClient.invalidateQueries({ queryKey: ["progressPhotos"] });
      useSyncStore.getState().scheduleSync(queryClient);
      toast.info("Progress photo deleted");
    },
  });

  const photos = photosQuery.data ?? [];
  const leftPhoto = photos.find((p) => p.id === compareIds[0]) ?? null;
  const rightPhoto = photos.find((p) => p.id === compareIds[1]) ?? null;

  const toggleCompare = (p: ProgressPhoto) => {
    setCompareIds(([l, r]) => {
      if (l === p.id) return [null, r];
      if (r === p.id) return [l, null];
      if (!l) return [p.id, r];
      return [l, p.id];
    });
  };

  return (
    <div className="space-y-5 overflow-y-auto pb-8">
      {/* Upload Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800/80 dark:bg-[#131822]">
        <div className="flex flex-wrap items-center gap-3">
          <select
            value={pose}
            onChange={(e) => setPose(e.target.value as "front" | "side" | "back" | "other")}
            className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-medium dark:border-slate-700 dark:bg-[#0B0E14]"
          >
            <option value="front">Front Pose</option>
            <option value="side">Side Pose</option>
            <option value="back">Back Pose</option>
            <option value="other">Other</option>
          </select>
          <input
            type="date"
            value={date}
            onChange={(e) => setDate(e.target.value)}
            className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs dark:border-slate-700 dark:bg-[#0B0E14]"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <input
            ref={cameraRef}
            type="file"
            accept="image/*"
            capture="environment"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) savePhotoMut.mutate(f);
              e.target.value = "";
            }}
          />
          <input
            ref={fileRef}
            type="file"
            accept="image/*"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) savePhotoMut.mutate(f);
              e.target.value = "";
            }}
          />
          <button
            type="button"
            onClick={togglePrivacyBlur}
            title={
              privacyBlur
                ? "Reveal progress photos"
                : "Blur progress photos for screen privacy"
            }
            className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-semibold transition ${
              privacyBlur
                ? "border-amber-500/40 bg-amber-500/10 text-amber-600 hover:bg-amber-500/20 dark:text-amber-400"
                : "border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:bg-[#0B0E14] dark:text-slate-300"
            }`}
          >
            {privacyBlur ? (
              <>
                <Eye className="h-3.5 w-3.5" />
                Reveal Photos
              </>
            ) : (
              <>
                <EyeOff className="h-3.5 w-3.5" />
                Hide Photos
              </>
            )}
          </button>
          <button
            type="button"
            onClick={() => cameraRef.current?.click()}
            disabled={savePhotoMut.isPending}
            className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-blue-500 md:hidden"
          >
            <Camera className="h-4 w-4" />
            {savePhotoMut.isPending ? "Saving..." : "Take Photo"}
          </button>
          <button
            type="button"
            onClick={() => fileRef.current?.click()}
            disabled={savePhotoMut.isPending}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 md:border-transparent md:bg-blue-600 md:text-white md:hover:bg-blue-500 dark:border-slate-700 dark:bg-[#0B0E14] dark:text-slate-200 md:dark:bg-blue-600 md:dark:text-white"
          >
            <ImagePlus className="h-4 w-4" />
            {savePhotoMut.isPending ? "Saving..." : "Upload Photo"}
          </button>
        </div>
      </div>

      {/* Side-by-side & Drag Slider Compare Panel */}
      {(leftPhoto || rightPhoto) && (
        <div className="rounded-xl border border-blue-500/30 bg-white p-4 dark:bg-[#131822]">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-blue-500">
              {compareMode === "slider" && leftPhoto && rightPhoto ? (
                <SlidersHorizontal className="h-4 w-4" />
              ) : (
                <Columns2 className="h-4 w-4" />
              )}
              {compareMode === "slider" && leftPhoto && rightPhoto
                ? "Before / After Slider"
                : "Side-by-Side Comparison"}
            </span>
            <div className="flex flex-wrap items-center gap-2">
              {leftPhoto && rightPhoto && (
                <>
                  <div className="inline-flex items-center rounded-lg border border-slate-200 bg-slate-50 p-0.5 dark:border-slate-700 dark:bg-[#0B0E14]">
                    <button
                      type="button"
                      onClick={() => setCompareMode("side")}
                      className={`inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-semibold transition ${
                        compareMode === "side"
                          ? "bg-blue-600 text-white"
                          : "text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200"
                      }`}
                    >
                      <Columns2 className="h-3 w-3" />
                      Side-by-Side
                    </button>
                    <button
                      type="button"
                      onClick={() => setCompareMode("slider")}
                      className={`inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-semibold transition ${
                        compareMode === "slider"
                          ? "bg-blue-600 text-white"
                          : "text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200"
                      }`}
                    >
                      <SlidersHorizontal className="h-3 w-3" />
                      Drag Slider
                    </button>
                  </div>
                  <button
                    type="button"
                    onClick={() => setCompareIds(([l, r]) => [r, l])}
                    title="Swap Before and After photos"
                    className="inline-flex items-center gap-1 rounded-md border border-slate-200 px-2 py-1 text-[11px] font-medium text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                  >
                    <ArrowLeftRight className="h-3 w-3" />
                    Swap
                  </button>
                </>
              )}
              <button
                type="button"
                onClick={() => setCompareIds([null, null])}
                className="text-xs text-slate-500 hover:text-slate-300"
              >
                Clear
              </button>
            </div>
          </div>

          {compareMode === "slider" && leftPhoto && rightPhoto ? (
            <BeforeAfterSlider
              beforePhoto={leftPhoto}
              afterPhoto={rightPhoto}
              blurred={privacyBlur}
              sliderPct={sliderPct}
              onChangePct={setSliderPct}
            />
          ) : (
            <div className="grid grid-cols-2 gap-4">
              {[leftPhoto, rightPhoto].map((p, idx) => (
                <ComparePhotoSlot
                  key={p?.id ?? `empty-${idx}`}
                  photo={p}
                  blurred={privacyBlur}
                />
              ))}
            </div>
          )}
        </div>
      )}

      {/* Gallery */}
      {photos.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-300 p-12 text-center text-sm text-slate-500 dark:border-slate-800">
          No progress photos yet. EXIF/GPS metadata is stripped automatically before saving, and images are verified with SHA-256 checksums.
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">
          {photos.map((p) => {
            const selected = compareIds.includes(p.id);
            return (
              <div
                key={p.id}
                className={`overflow-hidden rounded-xl border bg-white dark:bg-[#131822] ${
                  selected
                    ? "border-blue-500 ring-2 ring-blue-500/30"
                    : "border-slate-200 dark:border-slate-800"
                }`}
              >
                <button
                  type="button"
                  onClick={() => toggleCompare(p)}
                  className="relative block aspect-[3/4] w-full overflow-hidden bg-slate-950"
                >
                  <img
                    src={p.thumbDataUrl}
                    alt={p.pose}
                    loading="lazy"
                    className={`h-full w-full object-cover transition ${
                      privacyBlur
                        ? "scale-110 blur-2xl brightness-75"
                        : "hover:scale-105"
                    }`}
                  />
                  {privacyBlur && (
                    <span className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-1 text-white/85">
                      <Lock className="h-5 w-5" />
                      <span className="text-[10px] font-semibold uppercase tracking-wider">
                        Privacy Blur
                      </span>
                    </span>
                  )}
                </button>
                <div className="flex items-center justify-between px-3 py-2 text-xs">
                  <div>
                    <div className="font-medium capitalize text-slate-900 dark:text-slate-100">
                      {p.pose}
                    </div>
                    <div className="text-[11px] text-slate-500">
                      {p.recordedAt.slice(0, 10)}
                    </div>
                  </div>
                  <button
                    onClick={() => setDeletingPhoto(p)}
                    title="Delete photo"
                    className="rounded p-1 text-slate-400 hover:text-rose-500"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {deletingPhoto && (
        <ConfirmDialog
          title="Delete Progress Photo?"
          description={`Permanently delete this ${deletingPhoto.pose} photo from ${deletingPhoto.recordedAt.slice(0, 10)}? The file will be removed from local disk.`}
          confirmLabel="Delete Photo"
          isPending={deletePhotoMut.isPending}
          onCancel={() => setDeletingPhoto(null)}
          onConfirm={() => deletePhotoMut.mutate(deletingPhoto.id)}
        />
      )}
    </div>
  );
}

function ComparePhotoSlot({
  photo,
  blurred,
}: {
  photo: ProgressPhoto | null;
  blurred: boolean;
}) {
  const fullQuery = useQuery({
    queryKey: ["progressPhotoFull", photo?.id],
    queryFn: () => ipc.getPhotoFull(photo!.id),
    enabled: !!photo,
    staleTime: 5 * 60 * 1000,
  });

  return (
    <div className="flex flex-col items-center rounded-lg bg-slate-100 p-2 dark:bg-[#0B0E14]">
      {photo ? (
        <>
          <div className="relative overflow-hidden rounded">
            <img
              src={fullQuery.data ?? photo.thumbDataUrl}
              alt={photo.pose}
              className={`max-h-80 rounded object-contain transition ${
                blurred ? "scale-105 blur-2xl brightness-75" : ""
              }`}
            />
            {blurred && (
              <span className="pointer-events-none absolute inset-0 flex items-center justify-center text-white/85">
                <Lock className="h-6 w-6" />
              </span>
            )}
          </div>
          <span className="mt-2 text-xs text-slate-500">
            {photo.recordedAt.slice(0, 10)} · {photo.pose}
          </span>
        </>
      ) : (
        <div className="flex h-60 items-center text-xs text-slate-500">
          Click another photo below to compare
        </div>
      )}
    </div>
  );
}

function BeforeAfterSlider({
  beforePhoto,
  afterPhoto,
  blurred,
  sliderPct,
  onChangePct,
}: {
  beforePhoto: ProgressPhoto;
  afterPhoto: ProgressPhoto;
  blurred: boolean;
  sliderPct: number;
  onChangePct: (next: number) => void;
}) {
  const beforeFullQuery = useQuery({
    queryKey: ["progressPhotoFull", beforePhoto.id],
    queryFn: () => ipc.getPhotoFull(beforePhoto.id),
    staleTime: 5 * 60 * 1000,
  });
  const afterFullQuery = useQuery({
    queryKey: ["progressPhotoFull", afterPhoto.id],
    queryFn: () => ipc.getPhotoFull(afterPhoto.id),
    staleTime: 5 * 60 * 1000,
  });

  const beforeSrc = beforeFullQuery.data ?? beforePhoto.thumbDataUrl;
  const afterSrc = afterFullQuery.data ?? afterPhoto.thumbDataUrl;
  const imgCls = `h-full w-full select-none object-cover transition ${
    blurred ? "scale-105 blur-2xl brightness-75" : ""
  }`;

  return (
    <div className="flex flex-col items-center">
      <div className="relative aspect-[3/4] w-full max-w-md overflow-hidden rounded-xl bg-slate-950 shadow-inner">
        {/* After layer (right side / base) */}
        <img
          src={afterSrc}
          alt={`After (${afterPhoto.pose})`}
          draggable={false}
          className={imgCls}
        />

        {/* Before layer (left side, clipped smoothly) */}
        <div
          className="pointer-events-none absolute inset-0"
          style={{ clipPath: `inset(0 ${100 - sliderPct}% 0 0)` }}
        >
          <img
            src={beforeSrc}
            alt={`Before (${beforePhoto.pose})`}
            draggable={false}
            className={imgCls}
          />
        </div>

        {/* Date badges */}
        <span className="pointer-events-none absolute left-2.5 top-2.5 rounded-md bg-black/65 px-2 py-0.5 text-[11px] font-semibold text-white backdrop-blur-xs">
          Before · {beforePhoto.recordedAt.slice(0, 10)}
        </span>
        <span className="pointer-events-none absolute right-2.5 top-2.5 rounded-md bg-black/65 px-2 py-0.5 text-[11px] font-semibold text-white backdrop-blur-xs">
          After · {afterPhoto.recordedAt.slice(0, 10)}
        </span>

        {/* Privacy Blur Overlay */}
        {blurred && (
          <span className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-1 text-white/90">
            <Lock className="h-6 w-6" />
            <span className="text-[11px] font-semibold uppercase tracking-wider">
              Privacy Blur Active
            </span>
          </span>
        )}

        {/* Vertical divider + handle */}
        <div
          className="pointer-events-none absolute inset-y-0 z-10 w-0.5 bg-white/90 shadow-[0_0_8px_rgba(0,0,0,0.65)]"
          style={{ left: `${sliderPct}%` }}
        >
          <div className="absolute left-1/2 top-1/2 flex h-8 w-8 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border-2 border-white bg-blue-600 text-white shadow-lg">
            <ArrowLeftRight className="h-4 w-4" />
          </div>
        </div>

        {/* Full-area accessible range control for mouse, touch, and keyboard */}
        <input
          type="range"
          min={0}
          max={100}
          value={sliderPct}
          onChange={(e) => onChangePct(Number(e.target.value))}
          aria-label="Before and after comparison split position"
          className="absolute inset-0 z-20 h-full w-full cursor-ew-resize opacity-0"
        />
      </div>
      <p className="mt-2 text-[11px] text-slate-500">
        Drag across the photo (or use arrow keys) to compare {beforePhoto.recordedAt.slice(0, 10)} vs{" "}
        {afterPhoto.recordedAt.slice(0, 10)}.
      </p>
    </div>
  );
}
