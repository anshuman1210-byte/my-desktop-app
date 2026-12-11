const KG_TO_LB = 2.20462262185;
const CM_TO_IN = 0.3937007874;
const METERS_PER_KM = 1000;
const METERS_PER_MI = 1609.344;

export function todayLocalIsoDate(date = new Date()): string {
  const yyyy = date.getFullYear();
  const mm = String(date.getMonth() + 1).padStart(2, "0");
  const dd = String(date.getDate()).padStart(2, "0");
  return `${yyyy}-${mm}-${dd}`;
}

export function initialsFor(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "A";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export function extractErrorMessage(err: unknown, fallback = "Operation failed"): string {
  if (typeof err === "string" && err.trim()) return err;
  if (err && typeof err === "object") {
    if ("message" in err && typeof (err as { message: unknown }).message === "string") {
      return (err as { message: string }).message;
    }
  }
  return fallback;
}

export function displayDistanceNumber(
  meters: number | null,
  unit: "km" | "mi",
): string {
  if (meters === null || Number.isNaN(meters)) return "";
  const divisor = unit === "mi" ? METERS_PER_MI : METERS_PER_KM;
  const val = Math.round((meters / divisor) * 100) / 100;
  return String(val);
}

export function parseDistanceToMeters(
  raw: string,
  unit: "km" | "mi",
): number | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const num = Number(trimmed);
  if (Number.isNaN(num) || num < 0) return null;
  const mult = unit === "mi" ? METERS_PER_MI : METERS_PER_KM;
  return Math.round(num * mult * 100) / 100;
}

export function formatDistance(meters: number, unit: "km" | "mi"): string {
  const divisor = unit === "mi" ? METERS_PER_MI : METERS_PER_KM;
  const val = Math.round((meters / divisor) * 100) / 100;
  return `${val} ${unit}`;
}

export function formatDurationInput(seconds: number | null): string {
  if (seconds === null || Number.isNaN(seconds)) return "";
  const s = Math.max(0, Math.round(seconds));
  if (s < 60) return String(s);
  const mins = Math.floor(s / 60);
  const rem = s % 60;
  return `${mins}:${String(rem).padStart(2, "0")}`;
}

/** Parses seconds ("90") or mm:ss ("1:30") or hh:mm:ss ("1:05:30") into integer seconds. */
export function parseDurationInput(raw: string): number | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (trimmed.includes(":")) {
    const parts = trimmed.split(":").map((p) => Number(p.trim()));
    if (parts.some((n) => Number.isNaN(n) || n < 0)) return null;
    if (parts.length === 2) {
      return Math.round(parts[0] * 60 + parts[1]);
    }
    if (parts.length === 3) {
      return Math.round(parts[0] * 3600 + parts[1] * 60 + parts[2]);
    }
    return null;
  }
  const num = Number(trimmed);
  if (Number.isNaN(num) || num < 0) return null;
  return Math.round(num);
}

export function kgToLb(kg: number): number {
  return Math.round(kg * KG_TO_LB * 10) / 10;
}

export function lbToKg(lb: number): number {
  return Math.round((lb / KG_TO_LB) * 100) / 100;
}

export function displayWeightNumber(kg: number | null, unit: "kg" | "lb"): string {
  if (kg === null || Number.isNaN(kg)) return "";
  const val = unit === "lb" ? kgToLb(kg) : Math.round(kg * 10) / 10;
  return String(val);
}

export function parseWeightToKg(raw: string, unit: "kg" | "lb"): number | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const num = Number(trimmed);
  if (Number.isNaN(num) || num < 0) return null;
  return unit === "lb" ? lbToKg(num) : Math.round(num * 100) / 100;
}

export function cmToIn(cm: number): number {
  return Math.round(cm * CM_TO_IN * 10) / 10;
}

export function inToCm(inches: number): number {
  return Math.round((inches / CM_TO_IN) * 100) / 100;
}

export function formatWeight(kg: number, unit: "kg" | "lb"): string {
  const val = unit === "lb" ? kgToLb(kg) : Math.round(kg * 10) / 10;
  return `${val} ${unit}`;
}

export function formatVolume(kg: number, unit: "kg" | "lb"): string {
  const val = unit === "lb" ? Math.round(kg * KG_TO_LB) : Math.round(kg);
  return `${val.toLocaleString()} ${unit}`;
}

export function formatDuration(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const hrs = Math.floor(s / 3600);
  const mins = Math.floor((s % 3600) / 60);
  const secs = s % 60;
  if (hrs > 0) {
    return `${hrs}:${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
  }
  return `${mins}:${String(secs).padStart(2, "0")}`;
}

export function formatEquipment(equipment: string): string {
  return equipment
    .split("_")
    .map((part) => (part === "ez" ? "EZ" : part.charAt(0).toUpperCase() + part.slice(1)))
    .join(" ");
}

export function formatExerciseType(exerciseType: string): string {
  const labels: Record<string, string> = {
    weight_reps: "Weight & Reps",
    bodyweight_reps: "Bodyweight",
    bodyweight_weighted: "Weighted Bodyweight",
    bodyweight_assisted: "Assisted Bodyweight",
    duration: "Duration",
    distance_duration: "Distance & Duration",
  };
  return labels[exerciseType] ?? exerciseType;
}

export interface PlateBreakdown {
  perSide: number[];
  achievableTotal: number;
  remainder: number;
}

export function calculatePlates(
  targetTotal: number,
  barWeight: number,
  availablePlates: number[],
): PlateBreakdown {
  if (targetTotal <= barWeight) {
    return { perSide: [], achievableTotal: barWeight, remainder: 0 };
  }
  const sorted = [...availablePlates].filter((p) => p > 0).sort((a, b) => b - a);
  let remainingPerSide = (targetTotal - barWeight) / 2;
  const perSide: number[] = [];

  for (const plate of sorted) {
    while (remainingPerSide + 1e-6 >= plate) {
      perSide.push(plate);
      remainingPerSide -= plate;
    }
  }

  const loaded = barWeight + perSide.reduce((acc, p) => acc + p * 2, 0);
  return {
    perSide,
    achievableTotal: Math.round(loaded * 100) / 100,
    remainder: Math.round(Math.max(0, targetTotal - loaded) * 100) / 100,
  };
}

export interface WarmupPlanStep {
  weight: number;
  reps: number;
  pct: number;
}

export function generateWarmupRamp(
  workingWeight: number,
  barWeight: number,
  increment: number,
  useBarBaseline: boolean,
): WarmupPlanStep[] {
  if (workingWeight <= 0) return [];
  const step = increment > 0 ? increment : 2.5;
  const roundToInc = (v: number) => Math.max(0, Math.round(v / step) * step);
  const minWeight = useBarBaseline ? barWeight : step;

  const rawSteps: { pct: number; reps: number; forceWeight?: number }[] = [
    {
      pct: 40,
      reps: 10,
      forceWeight: useBarBaseline && workingWeight > barWeight ? barWeight : undefined,
    },
    { pct: 55, reps: 6 },
    { pct: 70, reps: 4 },
    { pct: 85, reps: 2 },
  ];

  const results: WarmupPlanStep[] = [];
  for (const s of rawSteps) {
    const rawW = s.forceWeight ?? Math.max(minWeight, (workingWeight * s.pct) / 100);
    const w = Math.round(roundToInc(rawW) * 100) / 100;
    if (w >= workingWeight) continue;
    if (results.length > 0 && results[results.length - 1].weight >= w) continue;
    results.push({ weight: w, reps: s.reps, pct: s.pct });
  }
  return results;
}

/**
 * Exports a text file using the native Web Share Sheet when supported (iOS WKWebView / mobile),
 * falling back to an <a download> Blob download on desktop.
 */
export async function downloadOrShareTextFile(
  content: string,
  filename: string,
  mimeType: string,
): Promise<"shared" | "downloaded"> {
  if (typeof navigator !== "undefined" && typeof File !== "undefined") {
    try {
      const file = new File([content], filename, { type: mimeType });
      if (
        typeof navigator.canShare === "function" &&
        typeof navigator.share === "function" &&
        navigator.canShare({ files: [file] })
      ) {
        await navigator.share({ files: [file], title: filename });
        return "shared";
      }
    } catch (err) {
      // If user dismissed the iOS share sheet, don't trigger a fallback download
      if (err instanceof DOMException && err.name === "AbortError") {
        return "shared";
      }
    }
  }

  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
  return "downloaded";
}

const TONNAGE_COMPARISONS: { kg: number; singular: string; plural: string }[] = [
  { kg: 45000, singular: "Boeing 737", plural: "Boeing 737s" },
  { kg: 18000, singular: "Greyhound Bus", plural: "Greyhound Buses" },
  { kg: 12000, singular: "School Bus", plural: "School Buses" },
  { kg: 6000, singular: "African Elephant", plural: "African Elephants" },
  { kg: 2300, singular: "White Rhino", plural: "White Rhinos" },
  { kg: 1800, singular: "Tesla Model 3", plural: "Tesla Model 3s" },
  { kg: 450, singular: "Grand Piano", plural: "Grand Pianos" },
  { kg: 120, singular: "Giant Panda", plural: "Giant Pandas" },
];

export function formatTonnageComparison(volumeKg: number): string | null {
  if (!Number.isFinite(volumeKg) || volumeKg < 150) return null;
  for (const ref of TONNAGE_COMPARISONS) {
    if (volumeKg >= ref.kg) {
      const ratio = volumeKg / ref.kg;
      if (ratio >= 1.8) {
        return `≈ ${ratio.toFixed(1)}× ${ref.plural}`;
      }
      return `Heavier than a ${ref.singular}`;
    }
  }
  return null;
}

export interface RepMaxRow {
  reps: number;
  pct: number;
  weightKg: number;
}

export interface TrainingPctRow {
  pct: number;
  estReps: number;
  weightKg: number;
}

export function buildRepMaxTable(e1rmKg: number): {
  repMaxes: RepMaxRow[];
  percentages: TrainingPctRow[];
} {
  if (!Number.isFinite(e1rmKg) || e1rmKg <= 0) {
    return { repMaxes: [], percentages: [] };
  }
  const repTargets = [1, 3, 5, 8, 10, 12];
  const repMaxes: RepMaxRow[] = repTargets.map((reps) => {
    const factor = reps === 1 ? 1 : 1 / (1 + reps / 30);
    return {
      reps,
      pct: Math.round(factor * 100),
      weightKg: Math.round(e1rmKg * factor * 10) / 10,
    };
  });

  const pctTargets = [95, 90, 85, 80, 75, 70, 65];
  const percentages: TrainingPctRow[] = pctTargets.map((pct) => {
    const ratio = pct / 100;
    const estReps = Math.max(1, Math.round(30 * (1 / ratio - 1)));
    return {
      pct,
      estReps,
      weightKg: Math.round(e1rmKg * ratio * 10) / 10,
    };
  });

  return { repMaxes, percentages };
}
