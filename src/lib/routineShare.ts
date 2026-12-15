import type { Exercise, RoutineDetail, RoutineSet, SaveRoutinePayload, SetType } from "./ipc";

export interface SharedRoutineExercise {
  exerciseId: string;
  exerciseName: string;
  supersetId: string | null;
  restSeconds: number | null;
  notes: string | null;
  sets: RoutineSet[];
}

export interface SharedRoutinePackage {
  format: "ironlog-routine-v1";
  name: string;
  notes: string | null;
  exercises: SharedRoutineExercise[];
}

const SHARE_PREFIX = "IRONLOG-R1:";

function utf8ToBase64Url(str: string): string {
  const bytes = new TextEncoder().encode(str);
  let binary = "";
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function base64UrlToUtf8(b64url: string): string {
  const norm = b64url.replace(/-/g, "+").replace(/_/g, "/");
  const padded = norm + "=".repeat((4 - (norm.length % 4)) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new TextDecoder().decode(bytes);
}

export function buildSharedRoutinePackage(detail: RoutineDetail): SharedRoutinePackage {
  return {
    format: "ironlog-routine-v1",
    name: detail.name,
    notes: detail.notes,
    exercises: detail.exercises.map((ex) => ({
      exerciseId: ex.exerciseId,
      exerciseName: ex.exerciseName,
      supersetId: ex.supersetId,
      restSeconds: ex.restSeconds,
      notes: ex.notes,
      sets: ex.sets.map((s, idx) => ({
        setIndex: idx,
        setType: s.setType,
        targetWeightKg: s.targetWeightKg,
        targetRepsMin: s.targetRepsMin,
        targetRepsMax: s.targetRepsMax,
        targetDurationS: s.targetDurationS,
        targetDistanceM: s.targetDistanceM,
        targetRpe: s.targetRpe,
      })),
    })),
  };
}

export function encodeRoutineShareCode(detail: RoutineDetail): string {
  const pkg = buildSharedRoutinePackage(detail);
  return `${SHARE_PREFIX}${utf8ToBase64Url(JSON.stringify(pkg))}`;
}

export function decodeRoutineShareInput(rawInput: string): SharedRoutinePackage {
  const trimmed = rawInput.trim();
  if (!trimmed) {
    throw new Error("Paste an IRONLOG-R1 share code or choose a routine JSON file.");
  }

  let jsonText = trimmed;
  if (trimmed.startsWith(SHARE_PREFIX)) {
    const encoded = trimmed.slice(SHARE_PREFIX.length).replace(/\s+/g, "");
    try {
      jsonText = base64UrlToUtf8(encoded);
    } catch {
      throw new Error("Invalid share code — could not decode base64 payload.");
    }
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(jsonText);
  } catch {
    throw new Error("Could not parse routine data. Ensure you pasted the full share code or valid JSON.");
  }

  if (!parsed || typeof parsed !== "object") {
    throw new Error("Routine data must be a valid object.");
  }

  const obj = parsed as Record<string, unknown>;
  if (obj.format !== "ironlog-routine-v1" || typeof obj.name !== "string" || !Array.isArray(obj.exercises)) {
    throw new Error("Unrecognized routine format (expected ironlog-routine-v1).");
  }

  const validSetTypes = new Set<SetType>(["normal", "warmup", "dropset", "failure"]);

  const exercises: SharedRoutineExercise[] = obj.exercises.map((item) => {
    const rec = (item ?? {}) as Record<string, unknown>;
    const rawSets = Array.isArray(rec.sets) ? rec.sets : [];
    return {
      exerciseId: typeof rec.exerciseId === "string" ? rec.exerciseId : "",
      exerciseName: typeof rec.exerciseName === "string" ? rec.exerciseName : "Exercise",
      supersetId: typeof rec.supersetId === "string" ? rec.supersetId : null,
      restSeconds: typeof rec.restSeconds === "number" ? rec.restSeconds : null,
      notes: typeof rec.notes === "string" ? rec.notes : null,
      sets: rawSets.map((rs, idx) => {
        const sr = (rs ?? {}) as Record<string, unknown>;
        const st =
          typeof sr.setType === "string" && validSetTypes.has(sr.setType as SetType)
            ? (sr.setType as SetType)
            : "normal";
        return {
          setIndex: idx,
          setType: st,
          targetWeightKg: typeof sr.targetWeightKg === "number" ? sr.targetWeightKg : null,
          targetRepsMin: typeof sr.targetRepsMin === "number" ? sr.targetRepsMin : null,
          targetRepsMax: typeof sr.targetRepsMax === "number" ? sr.targetRepsMax : null,
          targetDurationS: typeof sr.targetDurationS === "number" ? sr.targetDurationS : null,
          targetDistanceM: typeof sr.targetDistanceM === "number" ? sr.targetDistanceM : null,
          targetRpe: typeof sr.targetRpe === "number" ? sr.targetRpe : null,
        };
      }),
    };
  });

  return {
    format: "ironlog-routine-v1",
    name: obj.name.trim() || "Imported Routine",
    notes: typeof obj.notes === "string" ? obj.notes : null,
    exercises,
  };
}

export function buildImportedRoutinePayload(
  pkg: SharedRoutinePackage,
  catalog: Exercise[],
  folderId: string | null,
): {
  payload: SaveRoutinePayload;
  matchedCount: number;
  skippedNames: string[];
} {
  const byId = new Map<string, Exercise>();
  const byName = new Map<string, Exercise>();
  for (const ex of catalog) {
    byId.set(ex.id, ex);
    byName.set(ex.name.trim().toLowerCase(), ex);
  }

  const matchedExercises: SaveRoutinePayload["exercises"] = [];
  const skippedNames: string[] = [];

  for (const item of pkg.exercises) {
    const found =
      (item.exerciseId ? byId.get(item.exerciseId) : undefined) ??
      byName.get(item.exerciseName.trim().toLowerCase());
    if (!found) {
      skippedNames.push(item.exerciseName);
      continue;
    }
    matchedExercises.push({
      exerciseId: found.id,
      supersetId: item.supersetId,
      restSeconds: item.restSeconds,
      notes: item.notes,
      sets:
        item.sets.length > 0
          ? item.sets
          : [
              {
                setIndex: 0,
                setType: "normal",
                targetWeightKg: null,
                targetRepsMin: 8,
                targetRepsMax: 12,
                targetDurationS: null,
                targetDistanceM: null,
                targetRpe: null,
              },
            ],
    });
  }

  return {
    payload: {
      id: null,
      folderId,
      name: pkg.name,
      notes: pkg.notes,
      exercises: matchedExercises,
    },
    matchedCount: matchedExercises.length,
    skippedNames,
  };
}
