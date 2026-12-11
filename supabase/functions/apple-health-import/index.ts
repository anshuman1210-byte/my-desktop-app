import "jsr:@supabase/functions-js/edge-runtime.d.ts";

const CORS_HEADERS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, x-ironlog-token",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Content-Type": "application/json",
};

interface IncomingWorkout {
  activity?: string;
  name?: string;
  title?: string;
  startedAt?: string;
  start?: string;
  endedAt?: string;
  end?: string;
  durationSeconds?: number | string;
  durationMinutes?: number | string;
  duration?: number | string;
  distanceMeters?: number | string;
  distanceKm?: number | string;
  distanceMiles?: number | string;
  distance?: number | string | { qty?: number; units?: string };
  activeCalories?: number | string;
  activeEnergyBurned?: number | string | { qty?: number; units?: string };
  calories?: number | string;
  avgHeartRate?: number | string;
  heartRate?: number | string | { avg?: number; qty?: number };
  notes?: string;
}

interface ExerciseMapping {
  exerciseId: string;
  exerciseName: string;
  exerciseType: "distance_duration" | "duration";
  isCustom: boolean;
}

async function sha256Hex(input: string): Promise<string> {
  const data = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest("SHA-256", data);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

function parseNum(raw: unknown): number | null {
  if (typeof raw === "number") {
    return Number.isFinite(raw) ? raw : null;
  }
  if (typeof raw === "string") {
    const cleaned = raw.trim().replace(/,/g, "");
    const match = cleaned.match(/-?\d+(\.\d+)?/);
    if (!match) return null;
    const n = Number(match[0]);
    return Number.isFinite(n) ? n : null;
  }
  if (raw && typeof raw === "object") {
    const obj = raw as Record<string, unknown>;
    if (obj.qty !== undefined) return parseNum(obj.qty);
    if (obj.avg !== undefined) return parseNum(obj.avg);
    if (obj.value !== undefined) return parseNum(obj.value);
  }
  return null;
}

function parseIsoDate(raw: unknown): Date | null {
  if (typeof raw !== "string" || !raw.trim()) return null;
  const d = new Date(raw.trim());
  return Number.isNaN(d.getTime()) ? null : d;
}

function mapAppleActivity(rawActivity: string): ExerciseMapping {
  const norm = rawActivity.trim().toLowerCase();

  if (norm.includes("run") || norm.includes("treadmill") || norm.includes("jog")) {
    return {
      exerciseId: "ex-treadmill-run",
      exerciseName: "Treadmill Run",
      exerciseType: "distance_duration",
      isCustom: false,
    };
  }
  if (norm.includes("row")) {
    return {
      exerciseId: "ex-rowing-machine",
      exerciseName: "Rowing Machine",
      exerciseType: "distance_duration",
      isCustom: false,
    };
  }
  if (norm.includes("cycl") || norm.includes("bike") || norm.includes("spin")) {
    return {
      exerciseId: "ex-apple-cycling",
      exerciseName: "Cycling (Apple Watch)",
      exerciseType: "distance_duration",
      isCustom: true,
    };
  }
  if (norm.includes("walk")) {
    return {
      exerciseId: "ex-apple-walking",
      exerciseName: "Walking (Apple Watch)",
      exerciseType: "distance_duration",
      isCustom: true,
    };
  }
  if (norm.includes("swim")) {
    return {
      exerciseId: "ex-apple-swimming",
      exerciseName: "Swimming (Apple Watch)",
      exerciseType: "distance_duration",
      isCustom: true,
    };
  }
  if (norm.includes("hik")) {
    return {
      exerciseId: "ex-apple-hiking",
      exerciseName: "Hiking (Apple Watch)",
      exerciseType: "distance_duration",
      isCustom: true,
    };
  }
  if (norm.includes("hiit") || norm.includes("interval")) {
    return {
      exerciseId: "ex-apple-hiit",
      exerciseName: "HIIT Cardio (Apple Watch)",
      exerciseType: "duration",
      isCustom: true,
    };
  }
  if (norm.includes("elliptical")) {
    return {
      exerciseId: "ex-apple-elliptical",
      exerciseName: "Elliptical (Apple Watch)",
      exerciseType: "distance_duration",
      isCustom: true,
    };
  }
  if (norm.includes("stair")) {
    return {
      exerciseId: "ex-apple-stairs",
      exerciseName: "Stair Stepper (Apple Watch)",
      exerciseType: "duration",
      isCustom: true,
    };
  }
  return {
    exerciseId: "ex-apple-cardio",
    exerciseName: "Cardio Session (Apple Watch)",
    exerciseType: "distance_duration",
    isCustom: true,
  };
}

function resolveDistanceMeters(w: IncomingWorkout): number | null {
  const meters = parseNum(w.distanceMeters);
  if (meters !== null && meters > 0) return Math.round(meters * 100) / 100;

  const km = parseNum(w.distanceKm);
  if (km !== null && km > 0) return Math.round(km * 1000 * 100) / 100;

  const miles = parseNum(w.distanceMiles);
  if (miles !== null && miles > 0) return Math.round(miles * 1609.344 * 100) / 100;

  if (w.distance !== undefined) {
    const qty = parseNum(w.distance);
    if (qty !== null && qty > 0) {
      const unitHint =
        typeof w.distance === "object" && w.distance !== null
          ? String(w.distance.units ?? "").toLowerCase()
          : typeof w.distance === "string"
            ? w.distance.toLowerCase()
            : "";
      if (unitHint.includes("mi")) return Math.round(qty * 1609.344 * 100) / 100;
      if (unitHint.includes("km") || (!unitHint.includes("m") && qty < 100)) {
        return Math.round(qty * 1000 * 100) / 100;
      }
      return Math.round(qty * 100) / 100;
    }
  }
  return null;
}

function resolveDurationSeconds(
  w: IncomingWorkout,
  started: Date,
  ended: Date | null,
): number {
  const sec = parseNum(w.durationSeconds);
  if (sec !== null && sec > 0) return Math.round(sec);

  const mins = parseNum(w.durationMinutes);
  if (mins !== null && mins > 0) return Math.round(mins * 60);

  const dur = parseNum(w.duration);
  if (dur !== null && dur > 0) {
    // Health Auto Export sends seconds; Apple Shortcuts often sends minutes when string contains "min"
    if (typeof w.duration === "string" && w.duration.toLowerCase().includes("min")) {
      return Math.round(dur * 60);
    }
    return dur < 180 ? Math.round(dur * 60) : Math.round(dur);
  }

  if (ended) {
    const diff = Math.round((ended.getTime() - started.getTime()) / 1000);
    if (diff > 0) return diff;
  }
  return 60;
}

function formatPace(durationSeconds: number, distanceMeters: number): string | null {
  if (distanceMeters < 100 || durationSeconds <= 0) return null;
  const secPerKm = durationSeconds / (distanceMeters / 1000);
  const mins = Math.floor(secPerKm / 60);
  const secs = Math.round(secPerKm % 60);
  return `${mins}:${String(secs).padStart(2, "0")} /km`;
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: CORS_HEADERS });
  }
  if (req.method !== "POST") {
    return new Response(JSON.stringify({ error: "Method not allowed. Use POST." }), {
      status: 405,
      headers: CORS_HEADERS,
    });
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!supabaseUrl || !serviceKey) {
    return new Response(
      JSON.stringify({ error: "Server configuration missing Supabase env vars" }),
      { status: 500, headers: CORS_HEADERS },
    );
  }

  const rawHeaderToken =
    req.headers.get("x-ironlog-token") ??
    req.headers.get("authorization")?.replace(/^Bearer\s+/i, "") ??
    "";
  const token = rawHeaderToken.trim();
  if (!token || token.length < 16) {
    return new Response(
      JSON.stringify({
        error: "Missing or invalid X-IronLog-Token header. Generate one in IronLog Settings -> Cloud Sync.",
      }),
      { status: 401, headers: CORS_HEADERS },
    );
  }

  const tokenHash = await sha256Hex(token);
  const adminHeaders = {
    apikey: serviceKey,
    Authorization: `Bearer ${serviceKey}`,
    "Content-Type": "application/json",
  };

  // Look up token owner
  const tokenRes = await fetch(
    `${supabaseUrl}/rest/v1/ironlog_webhook_tokens?token_hash=eq.${tokenHash}&select=id,user_id,profile_id`,
    { headers: adminHeaders },
  );
  if (!tokenRes.ok) {
    return new Response(
      JSON.stringify({ error: "Failed to verify webhook token" }),
      { status: 500, headers: CORS_HEADERS },
    );
  }
  const tokenRows = (await tokenRes.json()) as {
    id: string;
    user_id: string;
    profile_id: string;
  }[];
  const owner = tokenRows[0];
  if (!owner) {
    return new Response(
      JSON.stringify({ error: "Invalid or revoked Apple Watch sync token" }),
      { status: 401, headers: CORS_HEADERS },
    );
  }

  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return new Response(JSON.stringify({ error: "Invalid JSON body" }), {
      status: 400,
      headers: CORS_HEADERS,
    });
  }

  // Support single workout, { workouts: [...] }, or Health Auto Export { data: { workouts: [...] } }
  let rawWorkouts: IncomingWorkout[] = [];
  if (Array.isArray(body.workouts)) {
    rawWorkouts = body.workouts as IncomingWorkout[];
  } else if (
    body.data &&
    typeof body.data === "object" &&
    Array.isArray((body.data as Record<string, unknown>).workouts)
  ) {
    rawWorkouts = (body.data as Record<string, unknown>).workouts as IncomingWorkout[];
  } else {
    rawWorkouts = [body as IncomingWorkout];
  }

  if (rawWorkouts.length === 0) {
    return new Response(JSON.stringify({ ok: true, imported: 0, workouts: [] }), {
      status: 200,
      headers: CORS_HEADERS,
    });
  }

  const nowIso = new Date().toISOString();
  const entitiesToUpsert: Record<string, unknown>[] = [];
  const customExercisesAdded = new Set<string>();
  const importedSummary: {
    id: string;
    title: string;
    durationSeconds: number;
    distanceMeters: number | null;
  }[] = [];

  for (const raw of rawWorkouts.slice(0, 100)) {
    const activityName = String(raw.activity ?? raw.name ?? raw.title ?? "Cardio").trim();
    const mapping = mapAppleActivity(activityName);

    const parsedStart = parseIsoDate(raw.startedAt ?? raw.start);
    const parsedEnd = parseIsoDate(raw.endedAt ?? raw.end);
    const provisionalStart = parsedStart ?? parsedEnd ?? new Date();
    const durationSeconds = resolveDurationSeconds(raw, provisionalStart, parsedEnd);

    const startedDate =
      parsedStart ??
      (parsedEnd ? new Date(parsedEnd.getTime() - durationSeconds * 1000) : new Date(Date.now() - durationSeconds * 1000));
    const endedDate =
      parsedEnd ?? new Date(startedDate.getTime() + durationSeconds * 1000);

    const startedAtIso = startedDate.toISOString();
    const endedAtIso = endedDate.toISOString();
    const distanceMeters = resolveDistanceMeters(raw);

    const activeCalories = parseNum(
      raw.activeCalories ?? raw.activeEnergyBurned ?? raw.calories,
    );
    const avgHeartRate = parseNum(raw.avgHeartRate ?? raw.heartRate);

    // Deterministic ID prevents duplicate imports if Shortcut runs twice for the same Watch session
    const dedupSeed = `${owner.user_id}:${owner.profile_id}:${activityName.toLowerCase()}:${startedAtIso.slice(0, 16)}`;
    const hash = await sha256Hex(dedupSeed);
    const workoutId = `aw-${hash.slice(0, 24)}`;
    const weId = `aw-we-${hash.slice(0, 20)}`;
    const wsId = `aw-ws-${hash.slice(0, 20)}`;

    if (mapping.isCustom && !customExercisesAdded.has(mapping.exerciseId)) {
      customExercisesAdded.add(mapping.exerciseId);
      entitiesToUpsert.push({
        user_id: owner.user_id,
        profile_id: owner.profile_id,
        entity_type: "exercise",
        entity_id: mapping.exerciseId,
        updated_at: nowIso,
        deleted_at: null,
        payload: {
          id: mapping.exerciseId,
          name: mapping.exerciseName,
          equipment: "other",
          exerciseType: mapping.exerciseType,
          instructions: "Synced automatically from Apple Watch via Apple Health.",
          defaultRestSec: 60,
          weightUnitOverride: null,
          isArchived: false,
          primaryMuscles: ["cardio"],
          secondaryMuscles: [],
          createdAt: nowIso,
        },
      });
    }

    const noteParts: string[] = ["Apple Watch"];
    if (activeCalories !== null && activeCalories > 0) {
      noteParts.push(`${Math.round(activeCalories)} kcal active`);
    }
    if (avgHeartRate !== null && avgHeartRate > 0) {
      noteParts.push(`Avg HR ${Math.round(avgHeartRate)} bpm`);
    }
    if (distanceMeters !== null && distanceMeters > 0) {
      const pace = formatPace(durationSeconds, distanceMeters);
      if (pace) noteParts.push(`Pace ${pace}`);
    }
    if (raw.notes && String(raw.notes).trim()) {
      noteParts.push(String(raw.notes).trim());
    }

    const workoutTitle = raw.title?.trim() || `${activityName} (Apple Watch)`;

    entitiesToUpsert.push({
      user_id: owner.user_id,
      profile_id: owner.profile_id,
      entity_type: "workout",
      entity_id: workoutId,
      updated_at: nowIso,
      deleted_at: null,
      payload: {
        id: workoutId,
        routineId: null,
        title: workoutTitle,
        notes: noteParts.join(" · "),
        startedAt: startedAtIso,
        endedAt: endedAtIso,
        durationSeconds,
        totalVolumeKg: 0,
        totalWorkingSets: 1,
        totalReps: 0,
        createdAt: startedAtIso,
        exercises: [
          {
            id: weId,
            exerciseId: mapping.exerciseId,
            sortOrder: 0,
            supersetId: null,
            restSeconds: null,
            notes: noteParts.join(" · "),
            sets: [
              {
                id: wsId,
                setIndex: 0,
                setType: "normal",
                weightKg: null,
                reps: null,
                durationSeconds,
                distanceMeters:
                  mapping.exerciseType === "distance_duration" ? distanceMeters : null,
                rpe: null,
                rir: null,
                effectiveWeightKg: null,
                e1rmKg: null,
                setVolumeKg: 0,
                isCompleted: true,
                completedAt: endedAtIso,
              },
            ],
          },
        ],
      },
    });

    importedSummary.push({
      id: workoutId,
      title: workoutTitle,
      durationSeconds,
      distanceMeters,
    });
  }

  const upsertRes = await fetch(
    `${supabaseUrl}/rest/v1/ironlog_entities?on_conflict=user_id,profile_id,entity_type,entity_id`,
    {
      method: "POST",
      headers: {
        ...adminHeaders,
        Prefer: "resolution=merge-duplicates,return=minimal",
      },
      body: JSON.stringify(entitiesToUpsert),
    },
  );

  if (!upsertRes.ok) {
    const errText = await upsertRes.text();
    return new Response(
      JSON.stringify({ error: `Failed to save synced workout: ${errText}` }),
      { status: 500, headers: CORS_HEADERS },
    );
  }

  // Update last_used_at timestamp on token (best effort)
  await fetch(
    `${supabaseUrl}/rest/v1/ironlog_webhook_tokens?id=eq.${owner.id}`,
    {
      method: "PATCH",
      headers: adminHeaders,
      body: JSON.stringify({ last_used_at: nowIso }),
    },
  ).catch(() => {});

  return new Response(
    JSON.stringify({
      ok: true,
      imported: importedSummary.length,
      workouts: importedSummary,
    }),
    { status: 200, headers: CORS_HEADERS },
  );
});
