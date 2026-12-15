import {
  AppSettings,
  CloudSyncConfig,
  ipc,
  SyncEntityRecord,
  SyncProfilePayload,
  UserProfile,
} from "./ipc";
import {
  friendlyNetworkError,
  isTransientGatewayStatus,
  isTransientNetworkError,
  redactSecrets,
} from "./syncErrors";

export { redactSecrets };

const PHOTO_BUCKET = "ironlog-photos";
const FETCH_TIMEOUT_MS = 25_000;
const MAX_PHOTO_DOWNLOAD_BYTES = 10 * 1024 * 1024; // 10 MB

// Single-flight lock so concurrent callers never race Supabase rotating refresh tokens
let inFlightRefresh: Promise<CloudSyncConfig> | null = null;

export class SessionRevokedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SessionRevokedError";
  }
}

export interface AuthSessionResponse {
  access_token?: string;
  refresh_token?: string;
  expires_in?: number;
  expires_at?: number;
  user?: {
    id: string;
    email?: string;
  };
  error_description?: string;
  msg?: string;
  message?: string;
}

interface RemoteProfileRow {
  user_id: string;
  profile_id: string;
  name: string;
  avatar_color: string;
  bio: string;
  training_goal: UserProfile["trainingGoal"];
  experience_level: UserProfile["experienceLevel"];
  weekly_target_workouts: number;
  settings: AppSettings;
  updated_at: string;
  server_updated_at?: string;
}

interface RemoteEntityRow {
  user_id: string;
  profile_id: string;
  entity_type: SyncEntityRecord["entityType"];
  entity_id: string;
  payload: Record<string, unknown>;
  updated_at: string;
  deleted_at: string | null;
  server_updated_at: string;
}

export interface SyncRunSummary {
  pulledUpserts: number;
  pulledDeletes: number;
  pushedEntities: number;
  photosUploaded: number;
  photosDownloaded: number;
  profileUpdated: boolean;
  syncedAt: string;
}

function normalizeUrl(url: string): string {
  return url.trim().replace(/\/+$/, "");
}

function assertValidSupabaseUrl(url: string): string {
  const clean = normalizeUrl(url);
  let parsed: URL;
  try {
    parsed = new URL(clean);
  } catch {
    throw new Error("Invalid Supabase Project URL.");
  }
  if (
    parsed.protocol !== "https:" ||
    parsed.username ||
    parsed.password ||
    (parsed.pathname && parsed.pathname !== "/") ||
    parsed.search ||
    parsed.hash ||
    !(
      parsed.hostname.endsWith(".supabase.co") ||
      parsed.hostname.endsWith(".supabase.in")
    )
  ) {
    throw new Error(
      "Supabase Project URL must be a valid https://<project>.supabase.co origin.",
    );
  }
  return clean;
}

function assertValidSupabaseEndpoint(rawUrl: string): string {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error("Invalid Supabase endpoint URL.");
  }
  assertValidSupabaseUrl(parsed.origin);
  if (parsed.username || parsed.password) {
    throw new Error("Credentials in Supabase URL are not permitted.");
  }
  return rawUrl;
}

const TRANSIENT_RETRY_DELAY_MS = 850;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => {
    globalThis.setTimeout(resolve, ms);
  });
}

async function secureFetch(
  url: string,
  init: RequestInit = {},
  timeoutMs = FETCH_TIMEOUT_MS,
): Promise<Response> {
  assertValidSupabaseEndpoint(url);

  const attemptOnce = async (): Promise<Response> => {
    const controller = new AbortController();
    const timer = globalThis.setTimeout(() => controller.abort(), timeoutMs);
    try {
      return await fetch(url, {
        ...init,
        redirect: "error",
        referrerPolicy: "no-referrer",
        credentials: "omit",
        signal: controller.signal,
      });
    } finally {
      globalThis.clearTimeout(timer);
    }
  };

  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const res = await attemptOnce();
      if (attempt === 0 && isTransientGatewayStatus(res.status)) {
        await sleep(TRANSIENT_RETRY_DELAY_MS);
        continue;
      }
      return res;
    } catch (err) {
      if (attempt === 0 && isTransientNetworkError(err)) {
        await sleep(TRANSIENT_RETRY_DELAY_MS);
        continue;
      }
      throw friendlyNetworkError(err);
    }
  }

  throw new Error(
    "Could not reach Supabase Cloud (temporary server restart). Tap Retry in a moment.",
  );
}

function extractApiError(data: unknown, fallback: string): string {
  if (data && typeof data === "object") {
    const obj = data as Record<string, unknown>;
    for (const key of ["error_description", "msg", "message", "hint", "details"]) {
      if (typeof obj[key] === "string" && obj[key]) {
        return redactSecrets(obj[key] as string);
      }
    }
  }
  return redactSecrets(fallback);
}

function base64ToUint8Array(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function uint8ArrayToBase64(bytes: Uint8Array): string {
  let binary = "";
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

function uploadedPhotosKey(userId: string, profileId: string): string {
  return `ironlog_uploaded_photos_v1:${userId}:${profileId}`;
}

function readUploadedPhotoSet(userId: string, profileId: string): Set<string> {
  try {
    const raw = localStorage.getItem(uploadedPhotosKey(userId, profileId));
    if (!raw) return new Set();
    const arr = JSON.parse(raw);
    return Array.isArray(arr) ? new Set(arr.filter((v): v is string => typeof v === "string")) : new Set();
  } catch {
    return new Set();
  }
}

function writeUploadedPhotoSet(userId: string, profileId: string, set: Set<string>) {
  try {
    localStorage.setItem(uploadedPhotosKey(userId, profileId), JSON.stringify([...set]));
  } catch {
    // Ignore storage quota errors
  }
}

export function clearSyncLocalCache(): void {
  try {
    const keysToRemove: string[] = [];
    for (let i = 0; i < localStorage.length; i += 1) {
      const k = localStorage.key(i);
      if (k && k.startsWith("ironlog_uploaded_photos_v1:")) {
        keysToRemove.push(k);
      }
    }
    for (const k of keysToRemove) {
      localStorage.removeItem(k);
    }
  } catch {
    // Ignore storage access errors
  }
}

function maxIso(a: string | null, b: string | null): string | null {
  if (!a) return b;
  if (!b) return a;
  return new Date(a).getTime() >= new Date(b).getTime() ? a : b;
}

// ============================================================
// SUPABASE AUTH
// ============================================================
export async function signUpSupabase(
  supabaseUrl: string,
  anonKey: string,
  email: string,
  password: string,
  currentConfig: CloudSyncConfig,
): Promise<{ config: CloudSyncConfig; needsEmailConfirmation: boolean }> {
  const baseUrl = assertValidSupabaseUrl(supabaseUrl);
  const res = await secureFetch(`${baseUrl}/auth/v1/signup`, {
    method: "POST",
    headers: {
      apikey: anonKey.trim(),
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ email: email.trim(), password }),
  });

  const data = (await res.json().catch(() => ({}))) as AuthSessionResponse;
  if (!res.ok) {
    throw new Error(extractApiError(data, `Sign up failed (${res.status})`));
  }

  const nextConfig: CloudSyncConfig = {
    ...currentConfig,
    supabaseUrl: baseUrl,
    supabaseAnonKey: anonKey.trim(),
  };

  if (data.access_token && data.user?.id) {
    nextConfig.accessToken = data.access_token;
    nextConfig.refreshToken = data.refresh_token ?? null;
    nextConfig.expiresAt =
      data.expires_at ?? Math.floor(Date.now() / 1000) + (data.expires_in ?? 3600);
    nextConfig.userId = data.user.id;
    nextConfig.userEmail = data.user.email ?? email.trim();
    const saved = await ipc.saveSyncConfig(nextConfig);
    return { config: saved, needsEmailConfirmation: false };
  }

  const saved = await ipc.saveSyncConfig(nextConfig);
  return { config: saved, needsEmailConfirmation: true };
}

export async function signInSupabase(
  supabaseUrl: string,
  anonKey: string,
  email: string,
  password: string,
  currentConfig: CloudSyncConfig,
): Promise<CloudSyncConfig> {
  const baseUrl = assertValidSupabaseUrl(supabaseUrl);
  const res = await secureFetch(`${baseUrl}/auth/v1/token?grant_type=password`, {
    method: "POST",
    headers: {
      apikey: anonKey.trim(),
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ email: email.trim(), password }),
  });

  const data = (await res.json().catch(() => ({}))) as AuthSessionResponse;
  if (!res.ok || !data.access_token || !data.user?.id) {
    throw new Error(extractApiError(data, `Sign in failed (${res.status})`));
  }

  const nextConfig: CloudSyncConfig = {
    ...currentConfig,
    supabaseUrl: baseUrl,
    supabaseAnonKey: anonKey.trim(),
    accessToken: data.access_token,
    refreshToken: data.refresh_token ?? null,
    expiresAt:
      data.expires_at ?? Math.floor(Date.now() / 1000) + (data.expires_in ?? 3600),
    userId: data.user.id,
    userEmail: data.user.email ?? email.trim(),
  };

  return ipc.saveSyncConfig(nextConfig);
}

export async function signOutSupabase(
  config: CloudSyncConfig,
  opts?: { scope?: "local" | "global"; revokeWatchTokenProfileId?: string | null },
): Promise<CloudSyncConfig> {
  const scope = opts?.scope ?? "local";
  if (config.supabaseUrl && config.supabaseAnonKey && config.accessToken) {
    try {
      const baseUrl = assertValidSupabaseUrl(config.supabaseUrl);
      if (scope === "global" && opts?.revokeWatchTokenProfileId && config.userId) {
        await secureFetch(
          `${baseUrl}/rest/v1/ironlog_webhook_tokens?user_id=eq.${encodeURIComponent(
            config.userId,
          )}&profile_id=eq.${encodeURIComponent(opts.revokeWatchTokenProfileId)}`,
          {
            method: "DELETE",
            headers: {
              apikey: config.supabaseAnonKey,
              Authorization: `Bearer ${config.accessToken}`,
            },
          },
        ).catch(() => {});
      }
      await secureFetch(`${baseUrl}/auth/v1/logout?scope=${scope}`, {
        method: "POST",
        headers: {
          apikey: config.supabaseAnonKey,
          Authorization: `Bearer ${config.accessToken}`,
        },
      });
    } catch {
      // Clear local session even if offline
    }
  }
  clearSyncLocalCache();
  return ipc.clearSyncSession();
}

export async function ensureFreshSession(config: CloudSyncConfig): Promise<CloudSyncConfig> {
  if (!config.supabaseUrl || !config.supabaseAnonKey || !config.accessToken || !config.userId) {
    throw new Error("Not signed in to Supabase Cloud Sync");
  }

  const baseUrl = assertValidSupabaseUrl(config.supabaseUrl);
  const nowSec = Math.floor(Date.now() / 1000);
  if (config.expiresAt && config.expiresAt - nowSec > 60) {
    return config;
  }

  if (!config.refreshToken) {
    return config;
  }

  if (inFlightRefresh) {
    return inFlightRefresh;
  }

  inFlightRefresh = (async () => {
    const res = await secureFetch(`${baseUrl}/auth/v1/token?grant_type=refresh_token`, {
      method: "POST",
      headers: {
        apikey: config.supabaseAnonKey,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ refresh_token: config.refreshToken }),
    });

    const data = (await res.json().catch(() => ({}))) as AuthSessionResponse;
    if (!res.ok || !data.access_token) {
      if (res.status === 400 || res.status === 401) {
        clearSyncLocalCache();
        await ipc.clearSyncSession().catch(() => {});
        throw new SessionRevokedError(
          "Your cloud session expired or was signed out from another device. Please sign in again.",
        );
      }
      throw new Error(
        extractApiError(data, "Supabase session expired. Please sign in again."),
      );
    }

    return ipc.saveSyncConfig({
      ...config,
      accessToken: data.access_token,
      refreshToken: data.refresh_token ?? config.refreshToken,
      expiresAt:
        data.expires_at ?? Math.floor(Date.now() / 1000) + (data.expires_in ?? 3600),
      userId: data.user?.id ?? config.userId,
      userEmail: data.user?.email ?? config.userEmail,
    });
  })().finally(() => {
    inFlightRefresh = null;
  });

  return inFlightRefresh;
}

// ============================================================
// STORAGE HELPERS (PROGRESS PHOTOS)
// ============================================================
async function uploadStorageObject(
  baseUrl: string,
  anonKey: string,
  accessToken: string,
  objectPath: string,
  base64: string,
  mimeType: string,
): Promise<void> {
  const bytes = base64ToUint8Array(base64);
  const res = await secureFetch(
    `${baseUrl}/storage/v1/object/${PHOTO_BUCKET}/${objectPath}`,
    {
      method: "POST",
      headers: {
        apikey: anonKey,
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": mimeType,
        "x-upsert": "true",
      },
      body: bytes as unknown as BodyInit,
    },
  );
  if (!res.ok) {
    const errBody = await res.json().catch(() => ({}));
    throw new Error(
      extractApiError(errBody, `Failed to upload photo (${res.status})`),
    );
  }
}

async function downloadStorageObjectBase64(
  baseUrl: string,
  anonKey: string,
  accessToken: string,
  objectPath: string,
): Promise<string | null> {
  const res = await secureFetch(
    `${baseUrl}/storage/v1/object/authenticated/${PHOTO_BUCKET}/${objectPath}`,
    {
      method: "GET",
      headers: {
        apikey: anonKey,
        Authorization: `Bearer ${accessToken}`,
      },
    },
  );
  if (res.status === 404) {
    return null;
  }
  if (!res.ok) {
    const errBody = await res.json().catch(() => ({}));
    throw new Error(
      extractApiError(errBody, `Failed to download photo (${res.status})`),
    );
  }
  const declaredLen = Number(res.headers.get("content-length") ?? "0");
  if (Number.isFinite(declaredLen) && declaredLen > MAX_PHOTO_DOWNLOAD_BYTES) {
    throw new Error("Remote progress photo exceeds the 10 MB safety limit.");
  }
  const buf = await res.arrayBuffer();
  if (buf.byteLength > MAX_PHOTO_DOWNLOAD_BYTES) {
    throw new Error("Remote progress photo exceeds the 10 MB safety limit.");
  }
  return uint8ArrayToBase64(new Uint8Array(buf));
}

async function deleteStorageObjects(
  baseUrl: string,
  anonKey: string,
  accessToken: string,
  prefixes: string[],
): Promise<void> {
  if (prefixes.length === 0) return;
  try {
    await secureFetch(`${baseUrl}/storage/v1/object/${PHOTO_BUCKET}`, {
      method: "DELETE",
      headers: {
        apikey: anonKey,
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ prefixes }),
    });
  } catch {
    // Best-effort storage cleanup
  }
}

// ============================================================
// TWO-WAY PROFILE SYNC ORCHESTRATOR
// ============================================================
export async function runProfileSync(): Promise<SyncRunSummary> {
  const rawConfig = await ipc.getSyncConfig();
  const config = await ensureFreshSession(rawConfig);

  const baseUrl = assertValidSupabaseUrl(config.supabaseUrl);
  const anonKey = config.supabaseAnonKey;
  const token = config.accessToken!;
  const userId = config.userId!;

  const headers = {
    apikey: anonKey,
    Authorization: `Bearer ${token}`,
    "Content-Type": "application/json",
  };

  // 1. Read local profile snapshot + tombstones + photo manifest
  const snapshot = await ipc.getSyncSnapshot();
  const profileId = snapshot.profile.profileId;

  // 2. Pull ALL remote profiles for this user (enables multi-profile sync across devices)
  const profRes = await secureFetch(
    `${baseUrl}/rest/v1/ironlog_profiles?user_id=eq.${encodeURIComponent(
      userId,
    )}&select=*`,
    { headers },
  );
  if (!profRes.ok) {
    const errBody = await profRes.json().catch(() => ({}));
    throw new Error(
      extractApiError(
        errBody,
        `Could not query ironlog_profiles (${profRes.status}). Did you run supabase/schema.sql?`,
      ),
    );
  }
  const remoteProfileRows = (await profRes.json()) as RemoteProfileRow[];
  const allRemoteProfiles: SyncProfilePayload[] = remoteProfileRows.map((row) => ({
    profileId: row.profile_id,
    name: row.name,
    avatarColor: row.avatar_color,
    bio: row.bio,
    trainingGoal: row.training_goal,
    experienceLevel: row.experience_level,
    weeklyTargetWorkouts: row.weekly_target_workouts,
    settings: row.settings,
    updatedAt: row.updated_at,
  }));
  const remoteProfile =
    allRemoteProfiles.find((p) => p.profileId === profileId) ?? null;

  // 3. Pull remote entities incrementally since lastServerCursor
  const pulledRows: RemoteEntityRow[] = [];
  let cursor = snapshot.lastServerCursor;
  const PAGE_SIZE = 500;

  while (true) {
    const params = new URLSearchParams({
      user_id: `eq.${userId}`,
      profile_id: `eq.${profileId}`,
      select: "user_id,profile_id,entity_type,entity_id,payload,updated_at,deleted_at,server_updated_at",
      order: "server_updated_at.asc",
      limit: String(PAGE_SIZE),
    });
    if (cursor) {
      params.append("server_updated_at", `gt.${cursor}`);
    }

    const entRes = await secureFetch(`${baseUrl}/rest/v1/ironlog_entities?${params.toString()}`, {
      headers,
    });
    if (!entRes.ok) {
      const errBody = await entRes.json().catch(() => ({}));
      throw new Error(
        extractApiError(
          errBody,
          `Could not pull remote entities (${entRes.status})`,
        ),
      );
    }

    const page = (await entRes.json()) as RemoteEntityRow[];
    if (page.length === 0) break;
    pulledRows.push(...page);
    cursor = page[page.length - 1].server_updated_at;
    if (page.length < PAGE_SIZE) break;
  }

  // Track remote timestamps so we never push an older local record back over a newer remote one
  const remoteTsMap = new Map<string, string>();
  const remoteEntities: SyncEntityRecord[] = pulledRows.map((r) => {
    const effectiveTs = maxIso(r.updated_at, r.deleted_at) ?? r.updated_at;
    remoteTsMap.set(`${r.entity_type}:${r.entity_id}`, effectiveTs);
    return {
      entityType: r.entity_type,
      entityId: r.entity_id,
      payload: r.payload ?? {},
      updatedAt: r.updated_at,
      deletedAt: r.deleted_at,
    };
  });

  // 4. Apply remote changes locally into SQLite (LWW + tombstones + PR recalc + multi-profile registry)
  const applyRes = await ipc.applyRemoteSync({
    remoteProfile,
    allRemoteProfiles,
    remoteEntities,
    newServerCursor: cursor,
  });

  // 5. Re-read post-merge snapshot and determine what local changes to push
  const postMerge = await ipc.getSyncSnapshot();
  const lastSyncMs = snapshot.lastSyncedAt
    ? new Date(snapshot.lastSyncedAt).getTime() - 10_000 // 10s safety overlap
    : null;

  const entitiesToPush = postMerge.entities.filter((ent) => {
    const key = `${ent.entityType}:${ent.entityId}`;
    const entTs = maxIso(ent.updatedAt, ent.deletedAt) ?? ent.updatedAt;
    const remoteTs = remoteTsMap.get(key);
    if (remoteTs && new Date(remoteTs).getTime() >= new Date(entTs).getTime()) {
      return false;
    }
    if (lastSyncMs === null) {
      return true;
    }
    return new Date(entTs).getTime() >= lastSyncMs;
  });

  let maxServerCursor = cursor;
  let pushedEntities = 0;

  // Push entities in batches of 100
  const BATCH_SIZE = 100;
  for (let i = 0; i < entitiesToPush.length; i += BATCH_SIZE) {
    const batch = entitiesToPush.slice(i, i + BATCH_SIZE).map((e) => ({
      user_id: userId,
      profile_id: profileId,
      entity_type: e.entityType,
      entity_id: e.entityId,
      payload: e.payload,
      updated_at: e.updatedAt,
      deleted_at: e.deletedAt,
    }));

    const pushRes = await secureFetch(
      `${baseUrl}/rest/v1/ironlog_entities?on_conflict=user_id,profile_id,entity_type,entity_id`,
      {
        method: "POST",
        headers: {
          ...headers,
          Prefer: "resolution=merge-duplicates,return=representation",
        },
        body: JSON.stringify(batch),
      },
    );
    if (!pushRes.ok) {
      const errBody = await pushRes.json().catch(() => ({}));
      throw new Error(
        extractApiError(errBody, `Failed to push entities (${pushRes.status})`),
      );
    }
    const pushedRows = (await pushRes.json().catch(() => [])) as RemoteEntityRow[];
    for (const pr of pushedRows) {
      maxServerCursor = maxIso(maxServerCursor, pr.server_updated_at);
    }
    pushedEntities += batch.length;
  }

  // Push active profile + any other locally-created profiles not yet registered in Supabase
  const localRegistry = await ipc.listProfiles();
  const remoteById = new Map(allRemoteProfiles.map((p) => [p.profileId, p]));
  const profilesToPush: Record<string, unknown>[] = [];

  const shouldPushActiveProfile =
    !remoteProfile ||
    new Date(postMerge.profile.updatedAt).getTime() >
      new Date(remoteProfile.updatedAt).getTime();

  if (shouldPushActiveProfile) {
    profilesToPush.push({
      user_id: userId,
      profile_id: postMerge.profile.profileId,
      name: postMerge.profile.name,
      avatar_color: postMerge.profile.avatarColor,
      bio: postMerge.profile.bio,
      training_goal: postMerge.profile.trainingGoal,
      experience_level: postMerge.profile.experienceLevel,
      weekly_target_workouts: postMerge.profile.weeklyTargetWorkouts,
      settings: postMerge.profile.settings,
      updated_at: postMerge.profile.updatedAt,
    });
  }

  for (const lp of localRegistry.profiles) {
    if (lp.id === postMerge.profile.profileId) continue;
    const lpUpdated = lp.updatedAt || lp.createdAt;
    const existingRemote = remoteById.get(lp.id);
    if (
      !existingRemote ||
      new Date(lpUpdated).getTime() > new Date(existingRemote.updatedAt).getTime()
    ) {
      profilesToPush.push({
        user_id: userId,
        profile_id: lp.id,
        name: lp.name,
        avatar_color: lp.avatarColor,
        bio: lp.bio,
        training_goal: lp.trainingGoal,
        experience_level: lp.experienceLevel,
        weekly_target_workouts: lp.weeklyTargetWorkouts,
        settings: existingRemote?.settings ?? postMerge.profile.settings,
        updated_at: lpUpdated,
      });
    }
  }

  if (profilesToPush.length > 0) {
    const profPushRes = await secureFetch(
      `${baseUrl}/rest/v1/ironlog_profiles?on_conflict=user_id,profile_id`,
      {
        method: "POST",
        headers: {
          ...headers,
          Prefer: "resolution=merge-duplicates,return=minimal",
        },
        body: JSON.stringify(profilesToPush),
      },
    );
    if (!profPushRes.ok) {
      const errBody = await profPushRes.json().catch(() => ({}));
      throw new Error(
        extractApiError(errBody, `Failed to push profile (${profPushRes.status})`),
      );
    }
  }

  // 6. Two-way Progress Photos sync via Supabase Storage
  let photosUploaded = 0;
  let photosDownloaded = 0;
  const uploadedSet = readUploadedPhotoSet(userId, profileId);
  const photoPrefix = `${userId}/${encodeURIComponent(profileId)}`;

  // 6a. Upload local photos that haven't been uploaded yet
  for (const asset of postMerge.photoAssets) {
    if (!asset.hasFullFile && !asset.hasThumbFile) continue;
    const uploadKey = `${asset.id}:${asset.sha256}`;
    if (uploadedSet.has(uploadKey)) continue;

    const bytesDto = await ipc.readSyncPhotoBytes(asset.id);
    if (bytesDto.fullBase64) {
      await uploadStorageObject(
        baseUrl,
        anonKey,
        token,
        `${photoPrefix}/${bytesDto.relPath}`,
        bytesDto.fullBase64,
        bytesDto.mimeType,
      );
    }
    if (bytesDto.thumbBase64 && bytesDto.thumbRelPath !== bytesDto.relPath) {
      await uploadStorageObject(
        baseUrl,
        anonKey,
        token,
        `${photoPrefix}/${bytesDto.thumbRelPath}`,
        bytesDto.thumbBase64,
        bytesDto.mimeType,
      );
    }
    uploadedSet.add(uploadKey);
    photosUploaded += 1;
  }

  // 6b. Download missing local files for synced remote photos
  const assetById = new Map(postMerge.photoAssets.map((a) => [a.id, a]));
  for (const missingId of applyRes.missingPhotoIds) {
    const asset = assetById.get(missingId);
    if (!asset) continue;

    const fullBase64 = asset.hasFullFile
      ? null
      : await downloadStorageObjectBase64(
          baseUrl,
          anonKey,
          token,
          `${photoPrefix}/${asset.relPath}`,
        );
    const thumbBase64 =
      asset.hasThumbFile || asset.thumbRelPath === asset.relPath
        ? null
        : await downloadStorageObjectBase64(
            baseUrl,
            anonKey,
            token,
            `${photoPrefix}/${asset.thumbRelPath}`,
          );

    if (fullBase64 || thumbBase64) {
      await ipc.writeSyncPhotoBytes({
        relPath: asset.relPath,
        thumbRelPath: asset.thumbRelPath,
        fullBase64,
        thumbBase64: thumbBase64 ?? fullBase64,
      });
      uploadedSet.add(`${asset.id}:${asset.sha256}`);
      photosDownloaded += 1;
    }
  }

  // 6c. Clean up remote storage files for newly pushed photo deletions
  const deletedPhotoPrefixes: string[] = [];
  for (const ent of entitiesToPush) {
    if (ent.entityType === "photo" && ent.deletedAt) {
      for (const ext of ["jpg", "png", "webp"]) {
        deletedPhotoPrefixes.push(`${photoPrefix}/${ent.entityId}.${ext}`);
        deletedPhotoPrefixes.push(`${photoPrefix}/thumbs/${ent.entityId}.${ext}`);
      }
    }
  }
  if (deletedPhotoPrefixes.length > 0) {
    await deleteStorageObjects(baseUrl, anonKey, token, deletedPhotoPrefixes);
  }

  writeUploadedPhotoSet(userId, profileId, uploadedSet);

  // 7. Record completion timestamp & monotonic cursor
  const syncedAt = await ipc.markSyncCompleted(maxServerCursor);

  return {
    pulledUpserts: applyRes.appliedUpserts,
    pulledDeletes: applyRes.appliedDeletes,
    pushedEntities,
    photosUploaded,
    photosDownloaded,
    profileUpdated: applyRes.profileUpdated,
    syncedAt,
  };
}

// ============================================================
// APPLE WATCH / IPHONE SHORTCUTS WEBHOOK HELPERS
// ============================================================
export interface AppleWatchTokenMeta {
  hasToken: boolean;
  createdAt: string | null;
  lastUsedAt: string | null;
  totalImports: number;
  webhookUrl: string;
}

async function sha256HexBrowser(input: string): Promise<string> {
  const bytes = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

function generateRandomHexToken(byteLen = 24): string {
  const bytes = new Uint8Array(byteLen);
  crypto.getRandomValues(bytes);
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

export async function getAppleWatchTokenMeta(
  profileId: string,
): Promise<AppleWatchTokenMeta> {
  const rawConfig = await ipc.getSyncConfig();
  const config = await ensureFreshSession(rawConfig);
  const baseUrl = assertValidSupabaseUrl(config.supabaseUrl);
  const webhookUrl = `${baseUrl}/functions/v1/apple-health-import`;

  const res = await secureFetch(
    `${baseUrl}/rest/v1/ironlog_webhook_tokens?user_id=eq.${encodeURIComponent(
      config.userId!,
    )}&profile_id=eq.${encodeURIComponent(profileId)}&select=created_at,last_used_at,total_imports`,
    {
      headers: {
        apikey: config.supabaseAnonKey,
        Authorization: `Bearer ${config.accessToken!}`,
      },
    },
  );
  if (!res.ok) {
    return {
      hasToken: false,
      createdAt: null,
      lastUsedAt: null,
      totalImports: 0,
      webhookUrl,
    };
  }
  const rows = (await res.json()) as {
    created_at: string;
    last_used_at: string | null;
    total_imports?: number | null;
  }[];
  const row = rows[0];
  return {
    hasToken: Boolean(row),
    createdAt: row?.created_at ?? null,
    lastUsedAt: row?.last_used_at ?? null,
    totalImports: row?.total_imports ?? 0,
    webhookUrl,
  };
}

export async function generateAppleWatchToken(
  profileId: string,
): Promise<{ token: string; webhookUrl: string }> {
  const rawConfig = await ipc.getSyncConfig();
  const config = await ensureFreshSession(rawConfig);
  const baseUrl = assertValidSupabaseUrl(config.supabaseUrl);
  const webhookUrl = `${baseUrl}/functions/v1/apple-health-import`;

  const token = `ilaw_${generateRandomHexToken(24)}`;
  const tokenHash = await sha256HexBrowser(token);

  const res = await secureFetch(
    `${baseUrl}/rest/v1/ironlog_webhook_tokens?on_conflict=user_id,profile_id`,
    {
      method: "POST",
      headers: {
        apikey: config.supabaseAnonKey,
        Authorization: `Bearer ${config.accessToken!}`,
        "Content-Type": "application/json",
        Prefer: "resolution=merge-duplicates,return=minimal",
      },
      body: JSON.stringify({
        user_id: config.userId!,
        profile_id: profileId,
        token_hash: tokenHash,
        label: "Apple Watch Shortcut",
        last_used_at: null,
        window_started_at: null,
        window_request_count: 0,
      }),
    },
  );
  if (!res.ok) {
    const errBody = await res.json().catch(() => ({}));
    throw new Error(
      extractApiError(errBody, `Failed to save Apple Watch token (${res.status})`),
    );
  }
  return { token, webhookUrl };
}

export async function revokeAppleWatchToken(profileId: string): Promise<void> {
  const rawConfig = await ipc.getSyncConfig();
  const config = await ensureFreshSession(rawConfig);
  const baseUrl = assertValidSupabaseUrl(config.supabaseUrl);

  const res = await secureFetch(
    `${baseUrl}/rest/v1/ironlog_webhook_tokens?user_id=eq.${encodeURIComponent(
      config.userId!,
    )}&profile_id=eq.${encodeURIComponent(profileId)}`,
    {
      method: "DELETE",
      headers: {
        apikey: config.supabaseAnonKey,
        Authorization: `Bearer ${config.accessToken!}`,
      },
    },
  );
  if (!res.ok) {
    const errBody = await res.json().catch(() => ({}));
    throw new Error(
      extractApiError(errBody, `Failed to revoke token (${res.status})`),
    );
  }
}

export async function sendTestAppleWatchWorkout(
  webhookUrl: string,
  token: string,
): Promise<{ imported: number; title: string }> {
  const now = new Date();
  const started = new Date(now.getTime() - 28 * 60 * 1000);
  const res = await secureFetch(webhookUrl, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-IronLog-Token": token,
    },
    body: JSON.stringify({
      activity: "Outdoor Run",
      startedAt: started.toISOString(),
      endedAt: now.toISOString(),
      durationMinutes: 28,
      distanceKm: 5.0,
      activeCalories: 360,
      avgHeartRate: 152,
      notes: "Test sync from IronLog",
    }),
  });
  const data = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    imported?: number;
    workouts?: { title: string }[];
    error?: string;
  };
  if (!res.ok || !data.ok) {
    throw new Error(redactSecrets(data.error || `Test sync failed (${res.status})`));
  }
  return {
    imported: data.imported ?? 1,
    title: data.workouts?.[0]?.title ?? "Outdoor Run (Apple Watch)",
  };
}
