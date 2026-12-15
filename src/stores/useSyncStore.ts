import { QueryClient } from "@tanstack/react-query";
import { create } from "zustand";
import { CloudSyncConfig, ipc } from "../lib/ipc";
import {
  clearSyncLocalCache,
  runProfileSync,
  SessionRevokedError,
  signInSupabase,
  signOutSupabase,
  signUpSupabase,
  SyncRunSummary,
} from "../lib/supabaseSync";
import { extractErrorMessage } from "../lib/units";
import { toast } from "./useToastStore";

export type SyncStatus = "idle" | "syncing" | "synced" | "error";

interface SyncStoreState {
  config: CloudSyncConfig | null;
  status: SyncStatus;
  hasPendingChanges: boolean;
  lastSyncedAt: string | null;
  lastSummary: SyncRunSummary | null;
  lastError: string | null;
  lastAttemptMs: number;
  hydrate: () => Promise<CloudSyncConfig>;
  saveConfig: (next: CloudSyncConfig) => Promise<CloudSyncConfig>;
  signIn: (
    supabaseUrl: string,
    anonKey: string,
    email: string,
    password: string,
    queryClient: QueryClient,
  ) => Promise<void>;
  signUp: (
    supabaseUrl: string,
    anonKey: string,
    email: string,
    password: string,
    queryClient: QueryClient,
  ) => Promise<{ needsEmailConfirmation: boolean }>;
  signOut: (opts?: {
    scope?: "local" | "global";
    revokeWatchTokenProfileId?: string | null;
  }) => Promise<void>;
  syncNow: (queryClient: QueryClient, opts?: { silent?: boolean }) => Promise<void>;
  fullResync: (queryClient: QueryClient) => Promise<void>;
  syncInBackground: (queryClient: QueryClient, minIntervalMs?: number) => Promise<void>;
  scheduleSync: (queryClient: QueryClient, delayMs?: number) => void;
}

let inFlightSync: Promise<void> | null = null;
let debounceTimer: number | null = null;

function invalidateSyncedQueries(queryClient: QueryClient) {
  queryClient.invalidateQueries({ queryKey: ["bootstrap"] });
  queryClient.invalidateQueries({ queryKey: ["profiles"] });
  queryClient.invalidateQueries({ queryKey: ["profileStats"] });
  queryClient.invalidateQueries({ queryKey: ["exercises"] });
  queryClient.invalidateQueries({ queryKey: ["routines"] });
  queryClient.invalidateQueries({ queryKey: ["workoutHistory"] });
  queryClient.invalidateQueries({ queryKey: ["analyticsOverview"] });
  queryClient.invalidateQueries({ queryKey: ["analyticsMuscles"] });
  queryClient.invalidateQueries({ queryKey: ["analyticsRecovery"] });
  queryClient.invalidateQueries({ queryKey: ["analyticsCardio"] });
  queryClient.invalidateQueries({ queryKey: ["analyticsPeriodComparison"] });
  queryClient.invalidateQueries({ queryKey: ["analyticsStrengthStandards"] });
  queryClient.invalidateQueries({ queryKey: ["analyticsFatigue"] });
  queryClient.invalidateQueries({ queryKey: ["analyticsExerciseProgress"] });
  queryClient.invalidateQueries({ queryKey: ["analyticsLoggedExercises"] });
  queryClient.invalidateQueries({ queryKey: ["analyticsPrLedger"] });
  queryClient.invalidateQueries({ queryKey: ["measurementMetrics"] });
  queryClient.invalidateQueries({ queryKey: ["measurementSeries"] });
  queryClient.invalidateQueries({ queryKey: ["progressPhotos"] });
}

export const useSyncStore = create<SyncStoreState>((set, get) => ({
  config: null,
  status: "idle",
  hasPendingChanges: false,
  lastSyncedAt: null,
  lastSummary: null,
  lastError: null,
  lastAttemptMs: 0,

  hydrate: async () => {
    const config = await ipc.getSyncConfig();
    set({ config });
    return config;
  },

  saveConfig: async (next) => {
    const saved = await ipc.saveSyncConfig(next);
    set({ config: saved });
    return saved;
  },

  signIn: async (supabaseUrl, anonKey, email, password, queryClient) => {
    const current = get().config ?? (await ipc.getSyncConfig());
    set({ lastError: null });
    const saved = await signInSupabase(supabaseUrl, anonKey, email, password, current);
    set({ config: saved, status: "idle", lastError: null });
    await get().syncNow(queryClient);
  },

  signUp: async (supabaseUrl, anonKey, email, password, queryClient) => {
    const current = get().config ?? (await ipc.getSyncConfig());
    set({ lastError: null });
    const { config: saved, needsEmailConfirmation } = await signUpSupabase(
      supabaseUrl,
      anonKey,
      email,
      password,
      current,
    );
    set({ config: saved, status: "idle", lastError: null });
    if (!needsEmailConfirmation && saved.accessToken) {
      await get().syncNow(queryClient);
    }
    return { needsEmailConfirmation };
  },

  signOut: async (opts) => {
    if (debounceTimer !== null) {
      window.clearTimeout(debounceTimer);
      debounceTimer = null;
    }
    const current = get().config ?? (await ipc.getSyncConfig());
    const cleared = await signOutSupabase(current, opts);
    clearSyncLocalCache();
    set({
      config: cleared,
      status: "idle",
      hasPendingChanges: false,
      lastSyncedAt: null,
      lastSummary: null,
      lastError: null,
    });
  },

  syncNow: async (queryClient, opts) => {
    if (inFlightSync) {
      return inFlightSync;
    }

    const run = async () => {
      const cfg = get().config ?? (await ipc.getSyncConfig());
      set({ config: cfg });

      if (!cfg.supabaseUrl || !cfg.supabaseAnonKey || !cfg.accessToken || !cfg.userId) {
        return;
      }
      if (typeof navigator !== "undefined" && navigator.onLine === false) {
        if (!opts?.silent) {
          set({ status: "error", lastError: "Offline — will sync when reconnected." });
        }
        return;
      }

      set({ status: "syncing", lastError: null, lastAttemptMs: Date.now() });
      try {
        const summary = await runProfileSync();
        const refreshedConfig = await ipc.getSyncConfig();
        set({
          config: refreshedConfig,
          status: "synced",
          hasPendingChanges: false,
          lastSyncedAt: summary.syncedAt,
          lastSummary: summary,
          lastError: null,
        });
        if (
          summary.pulledUpserts > 0 ||
          summary.pulledDeletes > 0 ||
          summary.photosDownloaded > 0 ||
          summary.profileUpdated
        ) {
          invalidateSyncedQueries(queryClient);
        }
        if (!opts?.silent) {
          const parts: string[] = [];
          if (summary.pushedEntities > 0) parts.push(`pushed ${summary.pushedEntities}`);
          if (summary.pulledUpserts > 0) parts.push(`pulled ${summary.pulledUpserts}`);
          if (summary.photosUploaded + summary.photosDownloaded > 0) {
            parts.push(`${summary.photosUploaded + summary.photosDownloaded} photos`);
          }
          toast.success(
            "Cloud sync complete",
            parts.length > 0 ? parts.join(" · ") : "Everything is up to date",
          );
        }
      } catch (err) {
        const msg = extractErrorMessage(err, "Cloud sync failed");
        if (err instanceof SessionRevokedError) {
          const cleared = await ipc.getSyncConfig().catch(() => null);
          set({
            config: cleared ?? get().config,
            status: "idle",
            hasPendingChanges: false,
            lastSummary: null,
            lastError: msg,
          });
        } else {
          set({
            status: "error",
            lastError: msg,
          });
        }
        if (!opts?.silent) {
          throw err;
        }
      }
    };

    inFlightSync = run().finally(() => {
      inFlightSync = null;
    });
    return inFlightSync;
  },

  fullResync: async (queryClient) => {
    await ipc.resetSyncCursor();
    await get().syncNow(queryClient);
  },

  syncInBackground: async (queryClient, minIntervalMs = 0) => {
    const state = get();
    const cfg = state.config ?? (await ipc.getSyncConfig());
    if (!cfg.autoSync || !cfg.accessToken || !cfg.userId || !cfg.supabaseUrl) {
      return;
    }
    if (minIntervalMs > 0 && Date.now() - state.lastAttemptMs < minIntervalMs) {
      return;
    }
    await get().syncNow(queryClient, { silent: true });
  },

  scheduleSync: (queryClient, delayMs = 3000) => {
    const cfg = get().config;
    if (!cfg || !cfg.accessToken || !cfg.userId || !cfg.supabaseUrl) {
      return;
    }
    set({ hasPendingChanges: true });
    if (!cfg.autoSync) {
      return;
    }
    if (debounceTimer !== null) {
      window.clearTimeout(debounceTimer);
    }
    debounceTimer = window.setTimeout(() => {
      debounceTimer = null;
      if (typeof navigator !== "undefined" && navigator.onLine === false) {
        return;
      }
      void get().syncInBackground(queryClient);
    }, delayMs);
  },
}));
