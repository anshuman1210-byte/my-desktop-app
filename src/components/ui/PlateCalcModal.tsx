import { useEffect, useState } from "react";
import { Calculator, X } from "lucide-react";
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

export function PlateCalcModal({
  initialWeight,
  onClose,
}: {
  initialWeight?: number;
  onClose: () => void;
}) {
  const settings = useSettingsStore((s) => s.settings);
  const unit = settings?.units.weight ?? "kg";
  const barWeight =
    unit === "lb"
      ? (settings?.plateCalculator.barWeightLb ?? 45)
      : (settings?.plateCalculator.barWeightKg ?? 20);
  const plates =
    unit === "lb"
      ? (settings?.plateCalculator.availablePlatesLb ?? [45, 35, 25, 10, 5, 2.5])
      : (settings?.plateCalculator.availablePlatesKg ?? [25, 20, 15, 10, 5, 2.5, 1.25]);

  const [target, setTarget] = useState(
    String(initialWeight ?? (unit === "lb" ? 135 : 60)),
  );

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

  const parsed = Number(target) || 0;
  const result = calculatePlates(parsed, barWeight, plates);

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl dark:border-slate-800 dark:bg-[#131822]"
      >
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Calculator className="h-4 w-4 text-blue-500" />
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Barbell Plate Calculator
            </h2>
          </div>
          <button
            onClick={onClose}
            className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="mt-4">
          <label className="block text-xs font-medium text-slate-500">
            Target Total Weight ({unit}) · Bar: {barWeight} {unit}
          </label>
          <input
            type="number"
            min={0}
            step={unit === "lb" ? 5 : 2.5}
            value={target}
            onChange={(e) => setTarget(e.target.value)}
            className="mt-1.5 w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-lg font-semibold text-slate-900 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-[#0B0E14] dark:text-slate-100"
          />
        </div>

        {/* Visual Barbell Sleeve */}
        <div className="mt-6 flex min-h-24 items-center justify-center rounded-xl bg-slate-100 px-4 py-4 dark:bg-[#0B0E14]">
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
            Loaded: <strong>{result.achievableTotal} {unit}</strong>
          </span>
        </div>
        {result.remainder > 0 && (
          <p className="mt-1.5 text-[11px] text-amber-500">
            Closest achievable load is {result.remainder} {unit} below target with your configured plates.
          </p>
        )}
      </div>
    </div>
  );
}
