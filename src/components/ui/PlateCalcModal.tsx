import { useEffect, useState } from "react";
import { Calculator, Dumbbell, Flame, X } from "lucide-react";
import { calculatePlates } from "../../lib/units";
import { useSettingsStore } from "../../stores/useSettingsStore";

const PLATE_COLORS: Record<number, string> = {
  25: "bg-red-600 h-16",
  45: "bg-blue-600 h-16",
  20: "bg-blue-600 h-15",
  35: "bg-amber-500 h-14",
  15: "bg-amber-500 h-14",
  10: "bg-emerald-600 h-12",
  5: "bg-slate-200 text-slate-900 h-10",
  2.5: "bg-slate-700 h-8",
  1.25: "bg-slate-500 h-7",
};

const TRAINING_ZONES: { pct: number; label: string; reps: string }[] = [
  { pct: 95, label: "Peak Strength", reps: "1–2 reps" },
  { pct: 90, label: "Heavy Strength", reps: "2–3 reps" },
  { pct: 85, label: "Strength", reps: "4–5 reps" },
  { pct: 80, label: "Strength / Hypertrophy", reps: "6–8 reps" },
  { pct: 75, label: "Hypertrophy", reps: "8–10 reps" },
  { pct: 70, label: "Volume / Technique", reps: "10–12 reps" },
  { pct: 60, label: "Speed / Warm-up", reps: "12–15+ reps" },
];

export function PlateCalcModal({
  initialWeight,
  onClose,
}: {
  initialWeight?: number;
  onClose: () => void;
}) {
  const settings = useSettingsStore((s) => s.settings);
  const unit = settings?.units.weight ?? "kg";
  const defaultBar =
    unit === "lb"
      ? (settings?.plateCalculator.barWeightLb ?? 45)
      : (settings?.plateCalculator.barWeightKg ?? 20);
  const plates =
    unit === "lb"
      ? (settings?.plateCalculator.availablePlatesLb ?? [45, 35, 25, 10, 5, 2.5])
      : (settings?.plateCalculator.availablePlatesKg ?? [25, 20, 15, 10, 5, 2.5, 1.25]);

  const [tab, setTab] = useState<"plates" | "oneRm">("plates");
  const [barWeight, setBarWeight] = useState<number>(defaultBar);
  const [target, setTarget] = useState(
    String(initialWeight ?? (unit === "lb" ? 135 : 60)),
  );
  const [rmWeight, setRmWeight] = useState(
    String(initialWeight ?? (unit === "lb" ? 185 : 80)),
  );
  const [rmReps, setRmReps] = useState("5");

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const step = unit === "lb" ? 5 : 2.5;
  const barPresets = unit === "lb" ? [45, 35, 25] : [20, 15, 10];
  const parsed = Number(target) || 0;
  const result = calculatePlates(parsed, barWeight, plates);

  const parsedRmWeight = Math.max(0, Number(rmWeight) || 0);
  const parsedRmReps = Math.max(1, Math.min(20, Math.round(Number(rmReps) || 1)));
  const epley1Rm =
    parsedRmReps <= 1
      ? parsedRmWeight
      : Math.round(parsedRmWeight * (1 + parsedRmReps / 30) * 10) / 10;
  const brzycki1Rm =
    parsedRmReps <= 1
      ? parsedRmWeight
      : parsedRmReps <= 12
        ? Math.round((parsedRmWeight * (36 / (37 - parsedRmReps))) * 10) / 10
        : null;

  const roundToStep = (val: number) => Math.round(val / step) * step;

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 p-0 backdrop-blur-xs sm:items-center sm:p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label="Strength Calculator"
        className="safe-bottom-sheet max-h-[90dvh] w-full max-w-md overflow-y-auto rounded-t-2xl border border-slate-200 bg-white p-5 shadow-2xl sm:rounded-2xl sm:p-6 dark:border-slate-800 dark:bg-[#131822]"
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Calculator className="h-4 w-4 text-blue-500" />
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Strength Calculator
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close calculator"
            className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Mode Switcher */}
        <div className="mt-3 grid grid-cols-2 rounded-lg border border-slate-200 bg-slate-50 p-1 dark:border-slate-800 dark:bg-[#0B0E14]">
          <button
            type="button"
            onClick={() => setTab("plates")}
            className={`inline-flex items-center justify-center gap-1.5 rounded-md py-1.5 text-xs font-semibold transition ${
              tab === "plates"
                ? "bg-blue-600 text-white shadow-xs"
                : "text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200"
            }`}
          >
            <Dumbbell className="h-3.5 w-3.5" />
            Barbell Plates
          </button>
          <button
            type="button"
            onClick={() => setTab("oneRm")}
            className={`inline-flex items-center justify-center gap-1.5 rounded-md py-1.5 text-xs font-semibold transition ${
              tab === "oneRm"
                ? "bg-blue-600 text-white shadow-xs"
                : "text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200"
            }`}
          >
            <Flame className="h-3.5 w-3.5" />
            1RM &amp; % Zones
          </button>
        </div>

        {tab === "plates" ? (
          <>
            <div className="mt-4">
              <div className="flex items-center justify-between text-xs font-medium text-slate-500">
                <span>Target Total Weight ({unit})</span>
                <div className="flex items-center gap-1">
                  <span className="text-[11px]">Bar:</span>
                  {barPresets.map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setBarWeight(preset)}
                      className={`rounded px-1.5 py-0.5 text-[10px] font-semibold transition ${
                        barWeight === preset
                          ? "bg-blue-600 text-white"
                          : "bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300"
                      }`}
                    >
                      {preset}
                      {unit}
                    </button>
                  ))}
                </div>
              </div>
              <div className="mt-1.5 flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setTarget(String(Math.max(barWeight, parsed - step * 2)))}
                  className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:bg-[#0B0E14] dark:text-slate-300"
                >
                  −{step * 2}
                </button>
                <input
                  type="number"
                  inputMode="decimal"
                  min={0}
                  step={step}
                  value={target}
                  onChange={(e) => setTarget(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-center text-lg font-semibold text-slate-900 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-[#0B0E14] dark:text-slate-100"
                />
                <button
                  type="button"
                  onClick={() => setTarget(String(parsed + step * 2))}
                  className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:bg-[#0B0E14] dark:text-slate-300"
                >
                  +{step * 2}
                </button>
              </div>
            </div>

            {/* Visual Barbell Sleeve */}
            <div className="mt-5 flex min-h-24 items-center justify-center rounded-xl bg-slate-100 px-4 py-4 dark:bg-[#0B0E14]">
              <div className="h-2.5 w-10 rounded-l bg-slate-400 dark:bg-slate-600" />
              <div className="h-7 w-2 rounded-xs bg-slate-500" />
              <div className="flex items-center gap-1 px-1">
                {result.perSide.length === 0 ? (
                  <span className="px-3 text-xs text-slate-500">Empty bar</span>
                ) : (
                  result.perSide.map((p, idx) => (
                    <div
                      key={`${p}-${idx}`}
                      className={`flex w-7 items-center justify-center rounded-xs text-[10px] font-bold text-white shadow-sm ${
                        PLATE_COLORS[p] ?? "bg-indigo-600 h-11"
                      }`}
                    >
                      {p}
                    </div>
                  ))
                )}
              </div>
              <div className="h-2.5 w-12 rounded-r bg-slate-400 dark:bg-slate-600" />
            </div>

            <div className="mt-4 flex items-center justify-between text-xs text-slate-600 dark:text-slate-300">
              <span>
                Per side:{" "}
                <strong>
                  {result.perSide.length > 0
                    ? result.perSide.map((p) => `${p}${unit}`).join(" + ")
                    : "None"}
                </strong>
              </span>
              <span>
                Loaded:{" "}
                <strong>
                  {result.achievableTotal} {unit}
                </strong>
              </span>
            </div>
            {result.remainder > 0 && (
              <p className="mt-1.5 text-[11px] text-amber-500">
                Closest achievable load is {result.remainder} {unit} below target with your configured plates.
              </p>
            )}
          </>
        ) : (
          <div className="mt-4 space-y-4">
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-500">
                  Weight ({unit})
                </label>
                <input
                  type="number"
                  inputMode="decimal"
                  min={0}
                  step={step}
                  value={rmWeight}
                  onChange={(e) => setRmWeight(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-base font-semibold text-slate-900 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-[#0B0E14] dark:text-slate-100"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-500">
                  Reps (1–20)
                </label>
                <input
                  type="number"
                  inputMode="numeric"
                  min={1}
                  max={20}
                  value={rmReps}
                  onChange={(e) => setRmReps(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-base font-semibold text-slate-900 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-[#0B0E14] dark:text-slate-100"
                />
              </div>
            </div>

            <div className="flex items-center justify-between rounded-xl border border-blue-500/30 bg-blue-500/10 px-4 py-3">
              <div>
                <div className="text-[11px] font-semibold uppercase tracking-wider text-blue-600 dark:text-blue-400">
                  Estimated 1RM (Epley)
                </div>
                <div className="text-2xl font-bold text-slate-900 dark:text-white">
                  {epley1Rm} {unit}
                </div>
              </div>
              {brzycki1Rm !== null && (
                <div className="text-right">
                  <div className="text-[10px] font-medium uppercase text-slate-500">
                    Brzycki
                  </div>
                  <div className="text-sm font-semibold text-slate-700 dark:text-slate-300">
                    {brzycki1Rm} {unit}
                  </div>
                </div>
              )}
            </div>

            <div className="max-h-56 space-y-1 overflow-y-auto pr-0.5">
              {TRAINING_ZONES.map((z) => {
                const load = roundToStep((epley1Rm * z.pct) / 100);
                return (
                  <button
                    key={z.pct}
                    type="button"
                    onClick={() => {
                      setTarget(String(load));
                      setTab("plates");
                    }}
                    title="Click to load this weight in the Plate Calculator"
                    className="flex w-full items-center justify-between rounded-lg bg-slate-50 px-3 py-2 text-left text-xs transition hover:bg-blue-500/10 dark:bg-[#0B0E14] dark:hover:bg-blue-500/15"
                  >
                    <div className="flex items-center gap-2.5">
                      <span className="w-9 font-mono font-bold text-blue-600 dark:text-blue-400">
                        {z.pct}%
                      </span>
                      <div>
                        <div className="font-medium text-slate-800 dark:text-slate-200">
                          {z.label}
                        </div>
                        <div className="text-[10px] text-slate-500">{z.reps}</div>
                      </div>
                    </div>
                    <span className="font-mono text-sm font-semibold text-slate-900 dark:text-slate-100">
                      {load} {unit}
                    </span>
                  </button>
                );
              })}
            </div>
            <p className="text-center text-[10px] text-slate-500">
              Tap any training zone row to load its target weight into the Barbell Plate Calculator.
            </p>
          </div>
        )}
      </div>
    </div>
  );
}
