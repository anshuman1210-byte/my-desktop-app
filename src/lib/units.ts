const KG_TO_LB = 2.20462262185;
const CM_TO_IN = 0.3937007874;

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
