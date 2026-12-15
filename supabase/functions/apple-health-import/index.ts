import "jsr:@supabase/functions-js/edge-runtime.d.ts";

const ALLOWED_CORS_ORIGINS = new Set([
  "tauri://localhost",
  "https://tauri.localhost",
  "http://tauri.localhost",
  "http://localhost:1420",
  "http://127.0.0.1:1420",
]);

const SECURITY_HEADERS: Record<string, string> = {
  "Content-Type": "application/json",
  "Cache-Control": "no-store",
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "DENY",
  "Referrer-Policy": "no-referrer",
  "Content-Security-Policy": "default-src 'none'; frame-ancestors 'none'",
  Vary: "Origin",
};

// Hardening constants
const MAX_BODY_BYTES = 256 * 1024; // 256 KB
const MAX_WORKOUTS_PER_REQUEST = 50;
const MAX_TOKEN_LENGTH = 128;
const RATE_LIMIT_MAX_REQUESTS = 30;
const RATE_LIMIT_WINDOW_SECONDS = 600; // 10 minutes
const PRE_AUTH_FAIL_MAX = 15;
const PRE_AUTH_WINDOW_MS = 10 * 60 * 1000; // 10 minutes
const PRE_AUTH_MAX_TRACKED_IPS = 2_000;

// Physiological & text bounds
const MIN_DURATION_SECONDS = 30;
const MAX_DURATION_SECONDS = 86_400; // 24 hours
const MAX_DISTANCE_METERS = 300_000; // 300 km
const MAX_ACTIVE_CALORIES = 15_000; // kcal
const MIN_HEART_RATE = 30; // bpm
const MAX_HEART_RATE = 240; // bpm
const MAX_FUTURE_DRIFT_MS = 24 * 60 * 60 * 1000; // 24 hours
const MAX_PAST_AGE_MS = 10 * 365 * 24 * 60 * 60 * 1000; // 10 years

// Per-isolate fallback rate limiter (used only if durable Postgres RPC is unavailable)
const fallbackRateWindows = new Map<string, number[]>();
// Per-isolate pre-auth invalid-token limiter keyed by client IP (prevents unauth DB flood)
const preAuthFailWindows = new Map<string, number[]>();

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

interface QuotaResult {
  allowed: boolean;
  remaining: number;
  retryAfterSeconds: number;
}

function buildResponseHeaders(
  req: Request,
  extraHeaders?: Record<string, string>,
): Record<string, string> {
  const headers: Record<string, string> = { ...SECURITY_HEADERS };
  const origin = req.headers.get("origin")?.trim() ?? "";
  if (origin && ALLOWED_CORS_ORIGINS.has(origin)) {
    headers["Access-Control-Allow-Origin"] = origin;
    headers["Access-Control-Allow-Headers"] =
      "authorization, x-client-info, apikey, content-type, x-ironlog-token";
    headers["Access-Control-Allow-Methods"] = "POST, OPTIONS";
  }
  if (extraHeaders) {
    Object.assign(headers, extraHeaders);
  }
  return headers;
}

function jsonResponse(
  req: Request,
  body: Record<string, unknown>,
  status: number,
  extraHeaders?: Record<string, string>,
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: buildResponseHeaders(req, extraHeaders),
  });
}

function getClientIp(req: Request): string {
  const forwarded = req.headers.get("x-forwarded-for");
  if (forwarded) {
    const first = forwarded.split(",")[0]?.trim();
    if (first) return first.slice(0, 64);
  }
  const realIp =
    req.headers.get("cf-connecting-ip") ?? req.headers.get("x-real-ip") ?? "";
  return realIp.trim().slice(0, 64) || "unknown";
}

function checkPreAuthBlocked(ip: string): number {
  const nowMs = Date.now();
  const cutoff = nowMs - PRE_AUTH_WINDOW_MS;
  const recent = (preAuthFailWindows.get(ip) ?? []).filter((ts) => ts > cutoff);
  if (recent.length === 0) {
    preAuthFailWindows.delete(ip);
    return 0;
  }
  preAuthFailWindows.set(ip, recent);
  if (recent.length >= PRE_AUTH_FAIL_MAX) {
    const oldest = recent[0] ?? nowMs;
    return Math.max(1, Math.ceil((oldest + PRE_AUTH_WINDOW_MS - nowMs) / 1000));
  }
  return 0;
}

function recordPreAuthFailure(ip: string): void {
  const nowMs = Date.now();
  const cutoff = nowMs - PRE_AUTH_WINDOW_MS;
  if (preAuthFailWindows.size >= PRE_AUTH_MAX_TRACKED_IPS && !preAuthFailWindows.has(ip)) {
    // Evict oldest entry to keep memory strictly bounded under IP-spoofing floods
    const oldestKey = preAuthFailWindows.keys().next().value;
    if (oldestKey) preAuthFailWindows.delete(oldestKey);
  }
  const recent = (preAuthFailWindows.get(ip) ?? []).filter((ts) => ts > cutoff);
  recent.push(nowMs);
  preAuthFailWindows.set(ip, recent);
}

function isPlausibleTokenSyntax(token: string): boolean {
  if (token.length < 16 || token.length > MAX_TOKEN_LENGTH) return false;
  return /^[A-Za-z0-9_-]+$/.test(token);
}

async function sha256Hex(input: string): Promise<string> {
  const data = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest("SHA-256", data);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

function sanitizeText(raw: unknown, maxLen: number): string {
  if (typeof raw !== "string") return "";
  // Strip ASCII control characters (0x00-0x1F, 0x7F) and collapse whitespace
  const cleaned = raw
    .replace(/[\u0000-\u001f\u007f]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return cleaned.length > maxLen ? cleaned.slice(0, maxLen).trim() : cleaned;
}

function parseNum(raw: unknown): number | null {
  if (typeof raw === "number") {
    return Number.isFinite(raw) ? raw : null;
  }
  if (typeof raw === "string") {
    if (raw.length > 64) return null;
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

function parseIsoDate(raw: unknown, nowMs: number): Date | null {
  if (typeof raw !== "string" || !raw.trim() || raw.length > 64) return null;
  const d = new Date(raw.trim());
  const ms = d.getTime();
  if (Number.isNaN(ms)) return null;
  if (ms > nowMs + MAX_FUTURE_DRIFT_MS) return null;
  if (ms < nowMs - MAX_PAST_AGE_MS) return null;
  return d;
}

function checkFallbackRateLimit(tokenId: string): QuotaResult {
  const nowMs = Date.now();
  const cutoff = nowMs - RATE_LIMIT_WINDOW_SECONDS * 1000;
  const timestamps = (fallbackRateWindows.get(tokenId) ?? []).filter((ts) => ts > cutoff);
  if (timestamps.length >= RATE_LIMIT_MAX_REQUESTS) {
    const oldest = timestamps[0] ?? nowMs;
    const retryAfterSeconds = Math.max(
      1,
      Math.ceil((oldest + RATE_LIMIT_WINDOW_SECONDS * 1000 - nowMs) / 1000),
    );
    fallbackRateWindows.set(tokenId, timestamps);
    return { allowed: false, remaining: 0, retryAfterSeconds };
  }
  timestamps.push(nowMs);
  fallbackRateWindows.set(tokenId, timestamps);
  return {
    allowed: true,
    remaining: Math.max(0, RATE_LIMIT_MAX_REQUESTS - timestamps.length),
    retryAfterSeconds: 0,
  };
}

async function consumeWebhookQuota(
  supabaseUrl: string,
  adminHeaders: Record<string, string>,
  tokenId: string,
): Promise<QuotaResult> {
  try {
    const rpcRes = await fetch(
      `${supabaseUrl}/rest/v1/rpc/consume_ironlog_webhook_quota`,
      {
        method: "POST",
        headers: adminHeaders,
        body: JSON.stringify({
          p_token_id: tokenId,
          p_max_requests: RATE_LIMIT_MAX_REQUESTS,
          p_window_seconds: RATE_LIMIT_WINDOW_SECONDS,
        }),
      },
    );
    if (rpcRes.ok) {
      const rows = (await rpcRes.json()) as {
        allowed: boolean;
        remaining: number;
        retry_after_seconds: number;
      }[];
      const row = rows[0];
      if (row && typeof row.allowed === "boolean") {
        return {
          allowed: row.allowed,
          remaining: row.remaining ?? 0,
          retryAfterSeconds: row.retry_after_seconds ?? 0,
        };
      }
    }
  } catch {
    // Fall through to per-isolate fallback limiter
  }
  return checkFallbackRateLimit(tokenId);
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

function sanitizeDistanceMeters(meters: number | null): number | null {
  if (meters === null || !Number.isFinite(meters)) return null;
  if (meters <= 0 || meters > MAX_DISTANCE_METERS) return null;
  return Math.round(meters * 100) / 100;
}

function resolveDistanceMeters(w: IncomingWorkout): number | null {
  const meters = parseNum(w.distanceMeters);
  if (meters !== null && meters > 0) return sanitizeDistanceMeters(meters);

  const km = parseNum(w.distanceKm);
  if (km !== null && km > 0) return sanitizeDistanceMeters(km * 1000);

  const miles = parseNum(w.distanceMiles);
  if (miles !== null && miles > 0) return sanitizeDistanceMeters(miles * 1609.344);

  if (w.distance !== undefined) {
    const qty = parseNum(w.distance);
    if (qty !== null && qty > 0) {
      const unitHint =
        typeof w.distance === "object" && w.distance !== null
          ? String(w.distance.units ?? "").toLowerCase()
          : typeof w.distance === "string"
            ? w.distance.toLowerCase()
            : "";
      if (unitHint.includes("mi")) return sanitizeDistanceMeters(qty * 1609.344);
      if (unitHint.includes("km") || (!unitHint.includes("m") && qty < 100)) {
        return sanitizeDistanceMeters(qty * 1000);
      }
      return sanitizeDistanceMeters(qty);
    }
  }
  return null;
}

function clampDurationSeconds(rawSec: number): number {
  if (!Number.isFinite(rawSec)) return 60;
  return Math.min(MAX_DURATION_SECONDS, Math.max(MIN_DURATION_SECONDS, Math.round(rawSec)));
}

function resolveDurationSeconds(
  w: IncomingWorkout,
  started: Date,
  ended: Date | null,
): number {
  const sec = parseNum(w.durationSeconds);
  if (sec !== null && sec > 0) return clampDurationSeconds(sec);

  const mins = parseNum(w.durationMinutes);
  if (mins !== null && mins > 0) return clampDurationSeconds(mins * 60);

  const dur = parseNum(w.duration);
  if (dur !== null && dur > 0) {
    // Health Auto Export sends seconds; Apple Shortcuts often sends minutes when string contains "min"
    if (typeof w.duration === "string" && w.duration.toLowerCase().includes("min")) {
      return clampDurationSeconds(dur * 60);
    }
    return clampDurationSeconds(dur < 180 ? dur * 60 : dur);
  }

  if (ended) {
    const diff = Math.round((ended.getTime() - started.getTime()) / 1000);
    if (diff > 0) return clampDurationSeconds(diff);
  }
  return 60;
}

function sanitizeCalories(raw: number | null): number | null {
  if (raw === null || !Number.isFinite(raw)) return null;
  if (raw <= 0 || raw > MAX_ACTIVE_CALORIES) return null;
  return Math.round(raw);
}

function sanitizeHeartRate(raw: number | null): number | null {
  if (raw === null || !Number.isFinite(raw)) return null;
  if (raw < MIN_HEART_RATE || raw > MAX_HEART_RATE) return null;
  return Math.round(raw);
}

function formatPace(durationSeconds: number, distanceMeters: number): string | null {
  if (distanceMeters < 100 || durationSeconds <= 0) return null;
  const secPerKm = durationSeconds / (distanceMeters / 1000);
  if (!Number.isFinite(secPerKm) || secPerKm <= 0 || secPerKm > 3600) return null;
  const mins = Math.floor(secPerKm / 60);
  const secs = Math.round(secPerKm % 60);
  return `${mins}:${String(secs).padStart(2, "0")} /km`;
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: buildResponseHeaders(req) });
  }
  if (req.method !== "POST") {
    return jsonResponse(req, { error: "Method not allowed. Use POST." }, 405);
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!supabaseUrl || !serviceKey) {
    return jsonResponse(req, { error: "Server configuration missing Supabase env vars" }, 500);
  }

  // Block IPs currently throttled for repeated invalid webhook token attempts
  const clientIp = getClientIp(req);
  const blockedRetryAfter = checkPreAuthBlocked(clientIp);
  if (blockedRetryAfter > 0) {
    return jsonResponse(
      req,
      {
        error: `Too many invalid authentication attempts. Try again in ${blockedRetryAfter}s.`,
        retryAfterSeconds: blockedRetryAfter,
      },
      429,
      { "Retry-After": String(blockedRetryAfter) },
    );
  }

  // Reject obviously oversized bodies early via Content-Length
  const contentLengthHeader = req.headers.get("content-length");
  if (contentLengthHeader) {
    const declaredBytes = Number(contentLengthHeader);
    if (Number.isFinite(declaredBytes) && declaredBytes > MAX_BODY_BYTES) {
      return jsonResponse(
        req,
        { error: `Payload too large (max ${MAX_BODY_BYTES / 1024} KB).` },
        413,
      );
    }
  }

  const rawHeaderToken =
    req.headers.get("x-ironlog-token") ??
    req.headers.get("authorization")?.replace(/^Bearer\s+/i, "") ??
    "";
  const token = rawHeaderToken.trim();
  if (!isPlausibleTokenSyntax(token)) {
    recordPreAuthFailure(clientIp);
    return jsonResponse(
      req,
      {
        error:
          "Missing or invalid X-IronLog-Token header. Generate one in IronLog Settings -> Cloud Sync.",
      },
      401,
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
    return jsonResponse(req, { error: "Failed to verify webhook token" }, 500);
  }
  const tokenRows = (await tokenRes.json()) as {
    id: string;
    user_id: string;
    profile_id: string;
  }[];
  const owner = tokenRows[0];
  if (!owner) {
    recordPreAuthFailure(clientIp);
    return jsonResponse(req, { error: "Invalid or revoked Apple Watch sync token" }, 401);
  }

  // Enforce per-token sliding-window rate limit (30 req / 10 min)
  const quota = await consumeWebhookQuota(supabaseUrl, adminHeaders, owner.id);
  if (!quota.allowed) {
    return jsonResponse(
      req,
      {
        error: `Rate limit exceeded. Try again in ${quota.retryAfterSeconds}s.`,
        retryAfterSeconds: quota.retryAfterSeconds,
      },
      429,
      {
        "Retry-After": String(quota.retryAfterSeconds),
        "X-RateLimit-Limit": String(RATE_LIMIT_MAX_REQUESTS),
        "X-RateLimit-Remaining": "0",
      },
    );
  }

  // Read raw body with strict UTF-8 byte cap (guards against chunked/spoofed Content-Length)
  let rawText: string;
  try {
    rawText = await req.text();
  } catch {
    return jsonResponse(req, { error: "Failed to read request body" }, 400);
  }
  if (new TextEncoder().encode(rawText).byteLength > MAX_BODY_BYTES) {
    return jsonResponse(
      req,
      { error: `Payload too large (max ${MAX_BODY_BYTES / 1024} KB).` },
      413,
    );
  }

  let parsedBody: unknown;
  try {
    parsedBody = JSON.parse(rawText);
  } catch {
    return jsonResponse(req, { error: "Invalid JSON body" }, 400);
  }
  if (!parsedBody || typeof parsedBody !== "object" || Array.isArray(parsedBody)) {
    return jsonResponse(req, { error: "JSON body must be an object" }, 400);
  }
  const body = parsedBody as Record<string, unknown>;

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
    return jsonResponse(
      req,
      { ok: true, imported: 0, workouts: [] },
      200,
      {
        "X-RateLimit-Limit": String(RATE_LIMIT_MAX_REQUESTS),
        "X-RateLimit-Remaining": String(quota.remaining),
      },
    );
  }

  if (rawWorkouts.length > MAX_WORKOUTS_PER_REQUEST) {
    return jsonResponse(
      req,
      {
        error: `Too many workouts in a single request (received ${rawWorkouts.length}, max ${MAX_WORKOUTS_PER_REQUEST}).`,
      },
      413,
    );
  }

  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const entitiesToUpsert: Record<string, unknown>[] = [];
  const customExercisesAdded = new Set<string>();
  const importedSummary: {
    id: string;
    title: string;
    durationSeconds: number;
    distanceMeters: number | null;
  }[] = [];

  for (const raw of rawWorkouts) {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
      continue;
    }

    const activityName =
      sanitizeText(raw.activity ?? raw.name ?? raw.title, 80) || "Cardio";
    const mapping = mapAppleActivity(activityName);

    const parsedStart = parseIsoDate(raw.startedAt ?? raw.start, nowMs);
    const parsedEnd = parseIsoDate(raw.endedAt ?? raw.end, nowMs);
    const provisionalStart = parsedStart ?? parsedEnd ?? new Date(nowMs);
    const durationSeconds = resolveDurationSeconds(raw, provisionalStart, parsedEnd);

    const startedDate =
      parsedStart ??
      (parsedEnd
        ? new Date(parsedEnd.getTime() - durationSeconds * 1000)
        : new Date(nowMs - durationSeconds * 1000));
    const endedDate =
      parsedEnd && parsedEnd.getTime() > startedDate.getTime()
        ? parsedEnd
        : new Date(startedDate.getTime() + durationSeconds * 1000);

    const startedAtIso = startedDate.toISOString();
    const endedAtIso = endedDate.toISOString();
    const distanceMeters = resolveDistanceMeters(raw);

    const activeCalories = sanitizeCalories(
      parseNum(raw.activeCalories ?? raw.activeEnergyBurned ?? raw.calories),
    );
    const avgHeartRate = sanitizeHeartRate(parseNum(raw.avgHeartRate ?? raw.heartRate));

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
    if (activeCalories !== null) {
      noteParts.push(`${activeCalories} kcal active`);
    }
    if (avgHeartRate !== null) {
      noteParts.push(`Avg HR ${avgHeartRate} bpm`);
    }
    if (distanceMeters !== null) {
      const pace = formatPace(durationSeconds, distanceMeters);
      if (pace) noteParts.push(`Pace ${pace}`);
    }
    const cleanNotes = sanitizeText(raw.notes, 500);
    if (cleanNotes) {
      noteParts.push(cleanNotes);
    }

    const workoutTitle =
      sanitizeText(raw.title, 120) || sanitizeText(`${activityName} (Apple Watch)`, 120);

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

  if (entitiesToUpsert.length === 0) {
    return jsonResponse(
      req,
      { ok: true, imported: 0, workouts: [] },
      200,
      {
        "X-RateLimit-Limit": String(RATE_LIMIT_MAX_REQUESTS),
        "X-RateLimit-Remaining": String(quota.remaining),
      },
    );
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
    const errText = await upsertRes.text().catch(() => "");
    console.error("apple-health-import upsert failed:", upsertRes.status, errText);
    return jsonResponse(req, { error: "Failed to save synced workout" }, 500);
  }

  // Record atomic import audit (best effort, falls back to PATCH last_used_at)
  const recordRes = await fetch(
    `${supabaseUrl}/rest/v1/rpc/record_ironlog_webhook_import`,
    {
      method: "POST",
      headers: adminHeaders,
      body: JSON.stringify({
        p_token_id: owner.id,
        p_imported_count: importedSummary.length,
      }),
    },
  ).catch(() => null);

  if (!recordRes || !recordRes.ok) {
    await fetch(`${supabaseUrl}/rest/v1/ironlog_webhook_tokens?id=eq.${owner.id}`, {
      method: "PATCH",
      headers: adminHeaders,
      body: JSON.stringify({ last_used_at: nowIso }),
    }).catch(() => {});
  }

  return jsonResponse(
    req,
    {
      ok: true,
      imported: importedSummary.length,
      workouts: importedSummary,
    },
    200,
    {
      "X-RateLimit-Limit": String(RATE_LIMIT_MAX_REQUESTS),
      "X-RateLimit-Remaining": String(quota.remaining),
    },
  );
});
