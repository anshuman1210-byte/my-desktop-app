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
import { Camera, Columns2, Plus, Ruler, Trash2 } from "lucide-react";
import { ipc, MeasurementMetric, ProgressPhoto } from "../../lib/ipc";
import { cmToIn, inToCm, kgToLb, lbToKg } from "../../lib/units";
import { useSettingsStore } from "../../stores/useSettingsStore";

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
  const [inputDate, setInputDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [inputNotes, setInputNotes] = useState("");
  const [showNewMetric, setShowNewMetric] = useState(false);
  const [newMetricName, setNewMetricName] = useState("");
  const [newMetricUnit, setNewMetricUnit] = useState("bpm");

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
      setInputValue("");
      setInputNotes("");
      queryClient.invalidateQueries({ queryKey: ["measurementMetrics"] });
      queryClient.invalidateQueries({ queryKey: ["measurementSeries"] });
    },
  });

  const deleteMut = useMutation({
    mutationFn: ipc.deleteMeasurement,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["measurementMetrics"] });
      queryClient.invalidateQueries({ queryKey: ["measurementSeries"] });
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
              <button
                key={m.id}
                onClick={() => setSelectedMetricId(m.id)}
                className={`flex w-full items-center justify-between px-4 py-2.5 text-left transition ${
                  active
                    ? "bg-blue-600/10 text-blue-600 dark:bg-blue-500/15 dark:text-blue-400"
                    : "hover:bg-slate-50 dark:hover:bg-slate-800/50"
                }`}
              >
                <span className="text-sm font-medium">{m.name}</span>
                <span className="text-xs text-slate-500">
                  {m.latestValueCanonical !== null
                    ? `${toDisplay(m.latestValueCanonical, m)} ${unitLabelFor(m)}`
                    : "—"}
                </span>
              </button>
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
              {series?.latestValue !== null && series?.latestValue !== undefined && (
                <div className="mt-1 flex flex-wrap gap-4 text-xs text-slate-500">
                  <span>
                    Latest:{" "}
                    <strong className="text-slate-900 dark:text-slate-100">
                      {toDisplay(series.latestValue, selectedMetric)} {unitLabel}
                    </strong>
                  </span>
                  {series.deltaFromStart !== null && (
                    <span>
                      Change:{" "}
                      <strong
                        className={
                          series.deltaFromStart >= 0 ? "text-emerald-500" : "text-blue-400"
                        }
                      >
                        {series.deltaFromStart >= 0 ? "+" : ""}
                        {toDisplay(series.deltaFromStart, selectedMetric)} {unitLabel}
                      </strong>
                    </span>
                  )}
                </div>
              )}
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
        </section>

        {/* Entries Table */}
        {(series?.points.length ?? 0) > 0 && (
          <section className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800/80 dark:bg-[#131822]">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
              Logged Entries
            </h3>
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
    </div>
  );
}

async function compressImageToBase64(file: File): Promise<{ base64: string; mime: string }> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      const maxDim = 1280;
      const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
      const canvas = document.createElement("canvas");
      canvas.width = Math.round(img.width * scale);
      canvas.height = Math.round(img.height * scale);
      const ctx = canvas.getContext("2d");
      if (!ctx) {
        URL.revokeObjectURL(url);
        reject(new Error("Canvas unavailable"));
        return;
      }
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      const dataUrl = canvas.toDataURL("image/jpeg", 0.82);
      URL.revokeObjectURL(url);
      resolve({
        base64: dataUrl.split(",")[1] ?? "",
        mime: "image/jpeg",
      });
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
  const [pose, setPose] = useState<"front" | "side" | "back" | "other">("front");
  const [date, setDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [compareIds, setCompareIds] = useState<[string | null, string | null]>([
    null,
    null,
  ]);

  const photosQuery = useQuery({
    queryKey: ["progressPhotos"],
    queryFn: ipc.listPhotos,
  });

  const savePhotoMut = useMutation({
    mutationFn: async (file: File) => {
      const { base64, mime } = await compressImageToBase64(file);
      return ipc.savePhotoBase64({
        dataBase64: base64,
        mimeType: mime,
        pose,
        recordedAt: `${date}T12:00:00Z`,
        notes: null,
      });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["progressPhotos"] });
    },
  });

  const deletePhotoMut = useMutation({
    mutationFn: ipc.deletePhoto,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["progressPhotos"] });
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

        <div>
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
            onClick={() => fileRef.current?.click()}
            disabled={savePhotoMut.isPending}
            className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-blue-500"
          >
            <Camera className="h-4 w-4" />
            {savePhotoMut.isPending ? "Saving Locally..." : "Add Local Photo"}
          </button>
        </div>
      </div>

      {/* Side-by-side Compare Panel */}
      {(leftPhoto || rightPhoto) && (
        <div className="rounded-xl border border-blue-500/30 bg-white p-4 dark:bg-[#131822]">
          <div className="mb-3 flex items-center justify-between">
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-blue-500">
              <Columns2 className="h-4 w-4" />
              Side-by-Side Comparison
            </span>
            <button
              onClick={() => setCompareIds([null, null])}
              className="text-xs text-slate-500 hover:text-slate-300"
            >
              Clear
            </button>
          </div>
          <div className="grid grid-cols-2 gap-4">
            {[leftPhoto, rightPhoto].map((p, idx) => (
              <div
                key={idx}
                className="flex flex-col items-center rounded-lg bg-slate-100 p-2 dark:bg-[#0B0E14]"
              >
                {p ? (
                  <>
                    <img
                      src={p.dataUrl}
                      alt={p.pose}
                      className="max-h-80 rounded object-contain"
                    />
                    <span className="mt-2 text-xs text-slate-500">
                      {p.recordedAt.slice(0, 10)} · {p.pose}
                    </span>
                  </>
                ) : (
                  <div className="flex h-60 items-center text-xs text-slate-500">
                    Click another photo below to compare
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Gallery */}
      {photos.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-300 p-12 text-center text-sm text-slate-500 dark:border-slate-800">
          No progress photos yet. Photos are compressed and stored strictly on your local disk—never uploaded.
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
                  className="block aspect-[3/4] w-full overflow-hidden bg-slate-950"
                >
                  <img
                    src={p.dataUrl}
                    alt={p.pose}
                    className="h-full w-full object-cover transition hover:scale-105"
                  />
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
                    onClick={() => deletePhotoMut.mutate(p.id)}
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
    </div>
  );
}
