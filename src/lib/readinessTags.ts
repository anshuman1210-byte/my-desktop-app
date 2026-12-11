export interface ReadinessTagDef {
  id: string;
  emoji: string;
  label: string;
  tone: "positive" | "neutral" | "caution";
}

export const READINESS_TAGS: ReadinessTagDef[] = [
  { id: "great_energy", emoji: "⚡", label: "Great Energy", tone: "positive" },
  { id: "high_pump", emoji: "🔥", label: "Great Pump", tone: "positive" },
  { id: "low_sleep", emoji: "😴", label: "Low Sleep", tone: "caution" },
  { id: "high_stress", emoji: "🧠", label: "High Stress", tone: "caution" },
  { id: "sore", emoji: "🤕", label: "Sore / Tight", tone: "caution" },
  { id: "deload", emoji: "🌿", label: "Deload", tone: "neutral" },
];

export const READINESS_TAG_MAP = new Map<string, ReadinessTagDef>(
  READINESS_TAGS.map((t) => [t.id, t]),
);

export function tagChipClasses(tone: ReadinessTagDef["tone"], active: boolean): string {
  if (!active) {
    return "border-slate-200 bg-slate-50 text-slate-600 hover:border-blue-500/40 dark:border-slate-700 dark:bg-[#0B0E14] dark:text-slate-300";
  }
  if (tone === "positive") {
    return "border-emerald-500/50 bg-emerald-500/15 text-emerald-600 dark:text-emerald-400";
  }
  if (tone === "caution") {
    return "border-amber-500/50 bg-amber-500/15 text-amber-600 dark:text-amber-400";
  }
  return "border-blue-500/50 bg-blue-500/15 text-blue-600 dark:text-blue-400";
}
