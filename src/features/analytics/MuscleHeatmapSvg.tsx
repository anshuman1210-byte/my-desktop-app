import { useMemo, useState } from "react";
import { MuscleVolume } from "../../lib/ipc";
import { useSettingsStore } from "../../stores/useSettingsStore";

function heatColor(sets: number, maxSets: number, isDark: boolean): string {
  if (sets <= 0 || maxSets <= 0) return isDark ? "#1E293B" : "#CBD5E1";
  const ratio = sets / maxSets;
  if (ratio >= 0.75) return "#1D4ED8"; // High focus - deepest electric blue
  if (ratio >= 0.5) return "#2563EB"; // Medium-high
  if (ratio >= 0.25) return "#60A5FA"; // Moderate
  return "#93C5FD"; // Light activation
}

export function MuscleHeatmapSvg({ muscles }: { muscles: MuscleVolume[] }) {
  const theme = useSettingsStore((s) => s.settings?.theme ?? "dark");
  const isDark = theme === "dark";
  const headFill = isDark ? "#334155" : "#94A3B8";
  const [hovered, setHovered] = useState<MuscleVolume | null>(null);
  const [pinned, setPinned] = useState<MuscleVolume | null>(null);

  const byId = useMemo(() => {
    const m = new Map<string, MuscleVolume>();
    for (const item of muscles) m.set(item.muscleId, item);
    return m;
  }, [muscles]);

  const maxSets = useMemo(
    () => Math.max(1, ...muscles.map((m) => m.effectiveSets)),
    [muscles],
  );

  const fillFor = (id: string) =>
    heatColor(byId.get(id)?.effectiveSets ?? 0, maxSets, isDark);

  const activeMuscle = hovered ?? pinned;

  const togglePin = (id: string) => {
    const found = byId.get(id) ?? null;
    setPinned((prev) => (prev?.muscleId === found?.muscleId ? null : found));
  };

  const bind = (id: string) => {
    const item = byId.get(id);
    const isPinned = pinned?.muscleId === id;
    const label = item
      ? `${item.muscleName}: ${item.effectiveSets} effective sets`
      : id.replace(/_/g, " ");
    return {
      fill: fillFor(id),
      stroke: isPinned ? (isDark ? "#F8FAFC" : "#0F172A") : "transparent",
      strokeWidth: isPinned ? 1.8 : 0,
      role: "button" as const,
      tabIndex: 0,
      "aria-label": label,
      className: "cursor-pointer transition-opacity hover:opacity-80 focus:outline-none",
      onMouseEnter: () => setHovered(item ?? null),
      onMouseLeave: () => setHovered(null),
      onFocus: () => setHovered(item ?? null),
      onBlur: () => setHovered(null),
      onClick: () => togglePin(id),
      onKeyDown: (e: React.KeyboardEvent<SVGElement>) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          togglePin(id);
        }
      },
    };
  };

  const legendSwatches = [
    { label: "None", color: isDark ? "#1E293B" : "#CBD5E1" },
    { label: "Low", color: "#93C5FD" },
    { label: "Med", color: "#60A5FA" },
    { label: "High", color: "#2563EB" },
    { label: "Peak", color: "#1D4ED8" },
  ];

  return (
    <div className="flex flex-col items-center">
      <div className="grid w-full grid-cols-2 gap-4">
        {/* Anterior View */}
        <div className="flex flex-col items-center">
          <span className="mb-1 text-[11px] font-medium uppercase tracking-wider text-slate-500">
            Front
          </span>
          <svg viewBox="0 0 160 280" className="h-60 w-auto">
            {/* Head */}
            <circle cx="80" cy="24" r="14" fill={headFill} />
            {/* Shoulders / Front & Side Delts */}
            <ellipse cx="47" cy="60" rx="11" ry="12" {...bind("front_delts")} />
            <ellipse cx="113" cy="60" rx="11" ry="12" {...bind("front_delts")} />
            <ellipse cx="38" cy="65" rx="6" ry="10" {...bind("side_delts")} />
            <ellipse cx="122" cy="65" rx="6" ry="10" {...bind("side_delts")} />
            {/* Chest */}
            <rect x="55" y="52" width="23" height="24" rx="6" {...bind("chest")} />
            <rect x="82" y="52" width="23" height="24" rx="6" {...bind("chest")} />
            {/* Biceps */}
            <rect x="33" y="76" width="12" height="30" rx="5" {...bind("biceps")} />
            <rect x="115" y="76" width="12" height="30" rx="5" {...bind("biceps")} />
            {/* Forearms */}
            <rect x="29" y="109" width="11" height="30" rx="5" {...bind("forearms")} />
            <rect x="120" y="109" width="11" height="30" rx="5" {...bind("forearms")} />
            {/* Abs & Obliques */}
            <rect x="65" y="80" width="30" height="46" rx="6" {...bind("abs")} />
            <rect x="53" y="82" width="10" height="40" rx="4" {...bind("obliques")} />
            <rect x="97" y="82" width="10" height="40" rx="4" {...bind("obliques")} />
            {/* Quads & Adductors */}
            <rect x="54" y="136" width="20" height="62" rx="8" {...bind("quads")} />
            <rect x="86" y="136" width="20" height="62" rx="8" {...bind("quads")} />
            <rect x="75" y="140" width="10" height="38" rx="4" {...bind("adductors")} />
            {/* Lower Legs */}
            <rect x="57" y="204" width="14" height="54" rx="6" {...bind("calves")} />
            <rect x="89" y="204" width="14" height="54" rx="6" {...bind("calves")} />
          </svg>
        </div>

        {/* Posterior View */}
        <div className="flex flex-col items-center">
          <span className="mb-1 text-[11px] font-medium uppercase tracking-wider text-slate-500">
            Back
          </span>
          <svg viewBox="0 0 160 280" className="h-60 w-auto">
            {/* Head */}
            <circle cx="80" cy="24" r="14" fill={headFill} />
            {/* Traps */}
            <polygon points="62,42 98,42 106,56 54,56" {...bind("traps")} />
            {/* Rear Delts */}
            <ellipse cx="44" cy="60" rx="10" ry="11" {...bind("rear_delts")} />
            <ellipse cx="116" cy="60" rx="10" ry="11" {...bind("rear_delts")} />
            {/* Upper Back */}
            <rect x="58" y="56" width="44" height="22" rx="5" {...bind("upper_back")} />
            {/* Lats */}
            <polygon points="54,76 74,78 70,108 56,102" {...bind("lats")} />
            <polygon points="106,76 86,78 90,108 104,102" {...bind("lats")} />
            {/* Lower Back */}
            <rect x="66" y="96" width="28" height="28" rx="5" {...bind("lower_back")} />
            {/* Triceps */}
            <rect x="33" y="75" width="12" height="31" rx="5" {...bind("triceps")} />
            <rect x="115" y="75" width="12" height="31" rx="5" {...bind("triceps")} />
            {/* Forearms */}
            <rect x="29" y="109" width="11" height="30" rx="5" {...bind("forearms")} />
            <rect x="120" y="109" width="11" height="30" rx="5" {...bind("forearms")} />
            {/* Glutes */}
            <rect x="55" y="128" width="24" height="28" rx="9" {...bind("glutes")} />
            <rect x="81" y="128" width="24" height="28" rx="9" {...bind("glutes")} />
            {/* Hamstrings */}
            <rect x="56" y="160" width="20" height="44" rx="7" {...bind("hamstrings")} />
            <rect x="84" y="160" width="20" height="44" rx="7" {...bind("hamstrings")} />
            {/* Calves */}
            <rect x="58" y="208" width="15" height="50" rx="7" {...bind("calves")} />
            <rect x="87" y="208" width="15" height="50" rx="7" {...bind("calves")} />
          </svg>
        </div>
      </div>

      <div className="mt-3 min-h-6 text-center text-xs text-slate-500 dark:text-slate-400">
        {activeMuscle ? (
          <span>
            <strong className="text-slate-900 dark:text-slate-100">
              {activeMuscle.muscleName}
            </strong>
            : {activeMuscle.effectiveSets} effective sets ({activeMuscle.primarySets} primary,{" "}
            {activeMuscle.secondarySets} secondary)
          </span>
        ) : (
          <span>Tap or hover a muscle group to inspect fractional set volume</span>
        )}
      </div>

      <div className="mt-2 flex items-center gap-2 text-[10px] text-slate-500">
        {legendSwatches.map((sw) => (
          <span key={sw.label} className="inline-flex items-center gap-1">
            <span
              className="h-2.5 w-2.5 rounded-xs"
              style={{ backgroundColor: sw.color }}
            />
            {sw.label}
          </span>
        ))}
      </div>
    </div>
  );
}
