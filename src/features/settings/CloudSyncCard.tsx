import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertCircle,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Cloud,
  CloudOff,
  Copy,
  Eye,
  EyeOff,
  KeyRound,
  LogOut,
  RefreshCw,
  Send,
  ShieldCheck,
  Trash2,
  Watch,
} from "lucide-react";
import { ipc } from "../../lib/ipc";
import {
  AppleWatchTokenMeta,
  generateAppleWatchToken,
  getAppleWatchTokenMeta,
  revokeAppleWatchToken,
  sendTestAppleWatchWorkout,
} from "../../lib/supabaseSync";
import { extractErrorMessage } from "../../lib/units";
import { useSyncStore } from "../../stores/useSyncStore";

const DEFAULT_SUPABASE_URL = (import.meta.env.VITE_SUPABASE_URL as string | undefined) ?? "";
const DEFAULT_SUPABASE_KEY =
  (import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string | undefined) ?? "";

function formatRelativeSyncTime(iso: string): string {
  const diffSec = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 1000));
  if (Number.isNaN(diffSec) || diffSec < 45) return "Just now";
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
  return `${Math.floor(diffSec / 86400)}d ago`;
}

export function CloudSyncCard() {
  const queryClient = useQueryClient();
  const {
    config,
    status,
    lastSyncedAt,
    lastSummary,
    lastError,
    hydrate,
    saveConfig,
    signIn,
    signUp,
    signOut,
    syncNow,
    fullResync,
  } = useSyncStore();

  const profilesQuery = useQuery({
    queryKey: ["profiles"],
    queryFn: ipc.listProfiles,
  });

  const [supabaseUrl, setSupabaseUrl] = useState(DEFAULT_SUPABASE_URL);
  const [supabaseAnonKey, setSupabaseAnonKey] = useState(DEFAULT_SUPABASE_KEY);
  const [authMode, setAuthMode] = useState<"signin" | "signup">("signin");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [showGuide, setShowGuide] = useState(false);
  const [authPending, setAuthPending] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [showWatchPanel, setShowWatchPanel] = useState(false);
  const [watchMeta, setWatchMeta] = useState<AppleWatchTokenMeta | null>(null);
  const [freshToken, setFreshToken] = useState<string | null>(null);
  const [watchBusy, setWatchBusy] = useState(false);
  const [confirmRevoke, setConfirmRevoke] = useState(false);
  const [confirmGlobalSignOut, setConfirmGlobalSignOut] = useState(false);
  const [copiedField, setCopiedField] = useState<"url" | "token" | null>(null);

  useEffect(() => {
    void hydrate();
  }, [hydrate]);

  useEffect(() => {
    if (!config) return;
    setSupabaseUrl(config.supabaseUrl || DEFAULT_SUPABASE_URL);
    setSupabaseAnonKey(config.supabaseAnonKey || DEFAULT_SUPABASE_KEY);
  }, [config]);

  const isSignedIn = Boolean(
    config?.accessToken && config?.userId && config?.supabaseUrl && config?.supabaseAnonKey,
  );
  const activeProfile = profilesQuery.data?.profiles.find(
    (p) => p.id === profilesQuery.data?.activeProfileId,
  );
  const activeProfileId = activeProfile?.id ?? "default";

  useEffect(() => {
    if (!isSignedIn) {
      setWatchMeta(null);
      setFreshToken(null);
      return;
    }
    void getAppleWatchTokenMeta(activeProfileId)
      .then(setWatchMeta)
      .catch(() => {});
  }, [isSignedIn, activeProfileId]);

  const copyText = async (text: string, field: "url" | "token") => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedField(field);
      window.setTimeout(() => setCopiedField(null), 1800);
    } catch {
      setError("Could not copy automatically — select and copy the text manually.");
    }
  };

  const handleGenerateWatchToken = async () => {
    setWatchBusy(true);
    setConfirmRevoke(false);
    setError(null);
    setNotice(null);
    try {
      const { token, webhookUrl } = await generateAppleWatchToken(activeProfileId);
      setFreshToken(token);
      setWatchMeta((prev) => ({
        hasToken: true,
        createdAt: new Date().toISOString(),
        lastUsedAt: null,
        totalImports: prev?.totalImports ?? 0,
        webhookUrl,
      }));
      setNotice(
        "Apple Watch sync token generated! Copy it below and paste it into your iPhone Shortcut's X-IronLog-Token header.",
      );
    } catch (err) {
      setError(extractErrorMessage(err, "Failed to generate Apple Watch token"));
    } finally {
      setWatchBusy(false);
    }
  };

  const handleRevokeWatchToken = async () => {
    setWatchBusy(true);
    setError(null);
    setNotice(null);
    try {
      await revokeAppleWatchToken(activeProfileId);
      setFreshToken(null);
      setConfirmRevoke(false);
      setWatchMeta((prev) =>
        prev
          ? { ...prev, hasToken: false, createdAt: null, lastUsedAt: null, totalImports: 0 }
          : null,
      );
      setNotice("Apple Watch sync token revoked. Existing Shortcuts can no longer import.");
    } catch (err) {
      setError(extractErrorMessage(err, "Failed to revoke Apple Watch token"));
    } finally {
      setWatchBusy(false);
    }
  };

  const handleTestWatchSync = async () => {
    if (!freshToken || !watchMeta?.webhookUrl) return;
    setWatchBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await sendTestAppleWatchWorkout(watchMeta.webhookUrl, freshToken);
      await syncNow(queryClient);
      const updatedMeta = await getAppleWatchTokenMeta(activeProfileId);
      setWatchMeta(updatedMeta);
      setNotice(
        `Synced test session "${res.title}"! Check your Workout History to see it.`,
      );
    } catch (err) {
      setError(extractErrorMessage(err, "Test Apple Watch sync failed"));
    } finally {
      setWatchBusy(false);
    }
  };

  const handleAuthSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setNotice(null);
    setError(null);

    const url = supabaseUrl.trim();
    const key = supabaseAnonKey.trim();
    if (!url.startsWith("https://")) {
      setError("Enter your Supabase Project URL (starts with https://).");
      return;
    }
    if (!key) {
      setError("Enter your Supabase Publishable / Anon Key.");
      return;
    }
    if (!email.trim()) {
      setError("Enter a valid email address.");
      return;
    }
    if (authMode === "signup") {
      if (password.length < 10 || !/[A-Za-z]/.test(password) || !/\d/.test(password)) {
        setError(
          "New accounts require a password of at least 10 characters containing letters and numbers.",
        );
        return;
      }
    } else if (password.length < 6) {
      setError("Enter your password (at least 6 characters).");
      return;
    }

    setAuthPending(true);
    try {
      if (authMode === "signin") {
        await signIn(url, key, email, password, queryClient);
        setPassword("");
        setNotice("Signed in and synced your active profile!");
      } else {
        const res = await signUp(url, key, email, password, queryClient);
        setPassword("");
        if (res.needsEmailConfirmation) {
          setNotice(
            "Account created! Check your email to confirm your account, then switch to Sign In.",
          );
          setAuthMode("signin");
        } else {
          setNotice("Account created and initial sync completed!");
        }
      }
    } catch (err) {
      setError(extractErrorMessage(err, "Authentication failed"));
    } finally {
      setAuthPending(false);
    }
  };

  const handleManualSync = async () => {
    setNotice(null);
    setError(null);
    try {
      await syncNow(queryClient);
    } catch (err) {
      setError(extractErrorMessage(err, "Cloud sync failed"));
    }
  };

  const handleFullResync = async () => {
    setNotice(null);
    setError(null);
    try {
      await fullResync(queryClient);
      setNotice("Full cloud resync completed from scratch.");
    } catch (err) {
      setError(extractErrorMessage(err, "Full resync failed"));
    }
  };

  const handleToggleAutoSync = async (checked: boolean) => {
    if (!config) return;
    try {
      await saveConfig({ ...config, autoSync: checked });
    } catch (err) {
      setError(extractErrorMessage(err, "Failed to update auto-sync setting"));
    }
  };

  const handleSignOut = async () => {
    setNotice(null);
    setError(null);
    setConfirmGlobalSignOut(false);
    await signOut({ scope: "local" });
    setNotice("Signed out on this device. Your local SQLite data stays untouched.");
  };

  const handleGlobalSignOut = async () => {
    setNotice(null);
    setError(null);
    setConfirmGlobalSignOut(false);
    await signOut({
      scope: "global",
      revokeWatchTokenProfileId: watchMeta?.hasToken ? activeProfileId : null,
    });
    setWatchMeta(null);
    setFreshToken(null);
    setNotice(
      "Signed out across all devices and revoked the active profile's Apple Watch token.",
    );
  };

  const activeError = error || lastError;

  return (
    <section className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800/80 dark:bg-[#131822]">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          {isSignedIn ? (
            <Cloud className="h-4 w-4 text-emerald-500" />
          ) : (
            <CloudOff className="h-4 w-4 text-blue-500" />
          )}
          <h2 className="text-sm font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            Cloud Sync (Supabase)
          </h2>
        </div>

        <button
          type="button"
          onClick={() => setShowGuide((v) => !v)}
          className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-blue-500 hover:bg-blue-500/10"
        >
          Setup Guide
          {showGuide ? (
            <ChevronUp className="h-3.5 w-3.5" />
          ) : (
            <ChevronDown className="h-3.5 w-3.5" />
          )}
        </button>
      </div>

      <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400">
        Sync workouts, routines, custom exercises, body measurements, settings, and
        progress photos automatically across macOS and iOS while keeping offline-first
        SQLite speed.
      </p>

      {showGuide && (
        <div className="mt-3 rounded-lg border border-blue-500/20 bg-blue-500/5 p-3.5 text-xs text-slate-600 dark:text-slate-300">
          <ol className="list-decimal space-y-1.5 pl-4">
            <li>
              Create a free project at{" "}
              <span className="font-semibold text-blue-500">supabase.com</span>.
            </li>
            <li>
              Open <strong>SQL Editor</strong> in your Supabase dashboard, paste the
              contents of <code className="rounded bg-slate-200/70 px-1 py-0.5 dark:bg-slate-800">supabase/schema.sql</code>, and click <strong>Run</strong>.
            </li>
            <li>
              Go to <strong>Project Settings → API</strong>, copy your{" "}
              <strong>Project URL</strong> and <strong>Publishable / Anon Key</strong>{" "}
              below, and sign in with the same email &amp; password on both Mac and iPhone.
            </li>
            <li>
              <strong>Personal-use tip:</strong> After creating your account, disable{" "}
              <em>Allow new users to sign up</em> in{" "}
              <strong>Supabase Auth → Sign In / Providers</strong> so nobody else can register
              on your personal backend.
            </li>
          </ol>
        </div>
      )}

      {notice && (
        <div className="mt-3 flex items-center gap-2 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-600 dark:text-emerald-400">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          <span>{notice}</span>
        </div>
      )}

      {activeError && (
        <div className="mt-3 flex items-center gap-2 rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-500">
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span className="break-words">{activeError}</span>
        </div>
      )}

      {isSignedIn && config ? (
        <div className="mt-4 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-emerald-500/25 bg-emerald-500/5 px-3.5 py-3">
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <span className="h-2 w-2 rounded-full bg-emerald-500" />
                <span className="truncate text-sm font-semibold text-slate-900 dark:text-slate-100">
                  {config.userEmail ?? "Connected Account"}
                </span>
              </div>
              <p className="mt-0.5 truncate text-[11px] text-slate-500">
                Active profile:{" "}
                <strong className="text-slate-700 dark:text-slate-300">
                  {activeProfile?.name ?? "Athlete"}
                </strong>{" "}
                ({activeProfile?.id ?? "default"}) · {config.supabaseUrl}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => void handleManualSync()}
                disabled={status === "syncing"}
                className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-blue-500 disabled:opacity-60"
              >
                <RefreshCw
                  className={`h-3.5 w-3.5 ${status === "syncing" ? "animate-spin" : ""}`}
                />
                {status === "syncing" ? "Syncing..." : "Sync Now"}
              </button>
              <button
                type="button"
                onClick={() => void handleFullResync()}
                disabled={status === "syncing"}
                title="Reset sync cursor and pull all cloud data from scratch"
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-600 transition hover:border-blue-500/60 hover:text-blue-500 disabled:opacity-60 dark:border-slate-700 dark:bg-[#0B0E14] dark:text-slate-300"
              >
                Full Resync
              </button>
              <button
                type="button"
                onClick={() => void handleSignOut()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-2 text-xs font-medium text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
              >
                <LogOut className="h-3.5 w-3.5" />
                Sign Out
              </button>
              {!confirmGlobalSignOut ? (
                <button
                  type="button"
                  onClick={() => setConfirmGlobalSignOut(true)}
                  title="Revoke active cloud sessions on every Mac/iPhone and revoke Apple Watch webhook token"
                  className="inline-flex items-center gap-1 rounded-lg border border-rose-500/30 px-2.5 py-2 text-xs font-medium text-rose-500 hover:bg-rose-500/10"
                >
                  Sign Out All Devices
                </button>
              ) : (
                <div className="inline-flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => void handleGlobalSignOut()}
                    className="inline-flex items-center gap-1 rounded-lg bg-rose-600 px-2.5 py-2 text-xs font-semibold text-white hover:bg-rose-500"
                  >
                    Confirm Global Sign-Out
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmGlobalSignOut(false)}
                    className="rounded-lg border border-slate-300 px-2.5 py-2 text-xs font-medium text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                  >
                    Cancel
                  </button>
                </div>
              )}
            </div>
          </div>

          <div className="flex items-center justify-between gap-4">
            <div>
              <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
                Automatic background sync
              </p>
              <p className="text-xs text-slate-500">
                Sync automatically on launch, after finishing a workout, and when switching
                devices
              </p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={config.autoSync}
              onClick={() => void handleToggleAutoSync(!config.autoSync)}
              className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full transition-colors ${
                config.autoSync ? "bg-blue-600" : "bg-slate-300 dark:bg-slate-700"
              }`}
            >
              <span
                className={`pointer-events-none inline-block h-5 w-5 translate-y-0.5 rounded-full bg-white shadow transition-transform ${
                  config.autoSync ? "translate-x-5" : "translate-x-0.5"
                }`}
              />
            </button>
          </div>

          {(lastSyncedAt || lastSummary) && (
            <div className="rounded-lg bg-slate-50 px-3 py-2 text-[11px] text-slate-500 dark:bg-[#0B0E14] dark:text-slate-400">
              Last synced:{" "}
              <strong
                title={lastSyncedAt ? new Date(lastSyncedAt).toLocaleString() : undefined}
                className="text-slate-700 dark:text-slate-200"
              >
                {lastSyncedAt
                  ? `${formatRelativeSyncTime(lastSyncedAt)} (${new Date(lastSyncedAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })})`
                  : "Just now"}
              </strong>
              {lastSummary && (
                <span>
                  {" "}
                  · Pulled {lastSummary.pulledUpserts + lastSummary.pulledDeletes} · Pushed{" "}
                  {lastSummary.pushedEntities}
                  {lastSummary.photosUploaded + lastSummary.photosDownloaded > 0
                    ? ` · Photos ↑${lastSummary.photosUploaded} ↓${lastSummary.photosDownloaded}`
                    : ""}
                </span>
              )}
            </div>
          )}

          {/* Apple Watch Cardio Sync (iPhone Shortcuts -> Supabase Edge Function) */}
          <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 dark:border-slate-800 dark:bg-[#0B0E14]">
            <button
              type="button"
              onClick={() => setShowWatchPanel((v) => !v)}
              className="flex w-full items-center justify-between gap-2 text-left"
            >
              <div className="flex items-center gap-2">
                <Watch className="h-4 w-4 text-emerald-500" />
                <div>
                  <div className="flex items-center gap-2 text-xs font-semibold text-slate-900 dark:text-slate-100">
                    Apple Watch Cardio Sync (iPhone Shortcuts)
                    {watchMeta?.hasToken && (
                      <span className="rounded-full bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-500">
                        Active
                      </span>
                    )}
                  </div>
                  <p className="text-[11px] text-slate-500">
                    Automatically import Apple Watch runs, cycling, rowing &amp; HIIT into
                    IronLog after every workout
                  </p>
                </div>
              </div>
              {showWatchPanel ? (
                <ChevronUp className="h-4 w-4 shrink-0 text-slate-400" />
              ) : (
                <ChevronDown className="h-4 w-4 shrink-0 text-slate-400" />
              )}
            </button>

            {showWatchPanel && (
              <div className="mt-3.5 space-y-3 border-t border-slate-200 pt-3 dark:border-slate-800">
                <div>
                  <label className="block text-[11px] font-medium text-slate-500">
                    Webhook Endpoint URL (POST)
                  </label>
                  <div className="mt-1 flex items-center gap-1.5">
                    <input
                      type="text"
                      readOnly
                      value={
                        watchMeta?.webhookUrl ??
                        `${config.supabaseUrl.replace(/\/+$/, "")}/functions/v1/apple-health-import`
                      }
                      className="min-w-0 flex-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-mono text-[11px] text-slate-700 dark:border-slate-700 dark:bg-[#131822] dark:text-slate-200"
                    />
                    <button
                      type="button"
                      onClick={() =>
                        void copyText(
                          watchMeta?.webhookUrl ??
                            `${config.supabaseUrl.replace(/\/+$/, "")}/functions/v1/apple-health-import`,
                          "url",
                        )
                      }
                      className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-[#131822] dark:text-slate-200"
                    >
                      {copiedField === "url" ? (
                        <Check className="h-3.5 w-3.5 text-emerald-500" />
                      ) : (
                        <Copy className="h-3.5 w-3.5" />
                      )}
                      {copiedField === "url" ? "Copied" : "Copy"}
                    </button>
                  </div>
                </div>

                {freshToken && (
                  <div>
                    <label className="block text-[11px] font-medium text-emerald-500">
                      Your Secret Token (Header: X-IronLog-Token) — Copy now!
                    </label>
                    <div className="mt-1 flex items-center gap-1.5">
                      <input
                        type="text"
                        readOnly
                        value={freshToken}
                        className="min-w-0 flex-1 rounded-lg border border-emerald-500/40 bg-white px-2.5 py-1.5 font-mono text-[11px] text-slate-900 dark:bg-[#131822] dark:text-slate-100"
                      />
                      <button
                        type="button"
                        onClick={() => void copyText(freshToken, "token")}
                        className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-emerald-500"
                      >
                        {copiedField === "token" ? (
                          <Check className="h-3.5 w-3.5" />
                        ) : (
                          <Copy className="h-3.5 w-3.5" />
                        )}
                        {copiedField === "token" ? "Copied" : "Copy"}
                      </button>
                    </div>
                  </div>
                )}

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={watchBusy}
                    onClick={() => void handleGenerateWatchToken()}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-500 disabled:opacity-60"
                  >
                    <KeyRound className="h-3.5 w-3.5" />
                    {watchMeta?.hasToken ? "Rotate Token" : "Generate Sync Token"}
                  </button>

                  {freshToken && (
                    <button
                      type="button"
                      disabled={watchBusy}
                      onClick={() => void handleTestWatchSync()}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-3 py-1.5 text-xs font-semibold text-emerald-600 hover:bg-emerald-500/20 disabled:opacity-60 dark:text-emerald-400"
                    >
                      <Send className="h-3.5 w-3.5" />
                      Send Test Run &amp; Sync
                    </button>
                  )}

                  {watchMeta?.hasToken && !confirmRevoke && (
                    <button
                      type="button"
                      disabled={watchBusy}
                      onClick={() => setConfirmRevoke(true)}
                      className="inline-flex items-center gap-1 rounded-lg border border-rose-500/30 px-2.5 py-1.5 text-xs font-medium text-rose-500 hover:bg-rose-500/10 disabled:opacity-60"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      Revoke
                    </button>
                  )}

                  {watchMeta?.hasToken && confirmRevoke && (
                    <div className="inline-flex items-center gap-1.5">
                      <button
                        type="button"
                        disabled={watchBusy}
                        onClick={() => void handleRevokeWatchToken()}
                        className="inline-flex items-center gap-1 rounded-lg bg-rose-600 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-rose-500 disabled:opacity-60"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        Confirm Revoke
                      </button>
                      <button
                        type="button"
                        disabled={watchBusy}
                        onClick={() => setConfirmRevoke(false)}
                        className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                      >
                        Cancel
                      </button>
                    </div>
                  )}
                </div>

                {watchMeta?.hasToken && (
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-500">
                    {watchMeta.lastUsedAt && (
                      <span>
                        Last import:{" "}
                        <strong className="text-slate-700 dark:text-slate-300">
                          {new Date(watchMeta.lastUsedAt).toLocaleString()}
                        </strong>
                      </span>
                    )}
                    <span>
                      Total synced:{" "}
                      <strong className="text-slate-700 dark:text-slate-300">
                        {watchMeta.totalImports}
                      </strong>{" "}
                      {watchMeta.totalImports === 1 ? "workout" : "workouts"}
                    </span>
                  </div>
                )}

                <div className="flex items-center gap-1.5 rounded-lg border border-emerald-500/20 bg-emerald-500/5 px-2.5 py-1.5 text-[11px] text-emerald-700 dark:text-emerald-300">
                  <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-emerald-500" />
                  <span>
                    Hardened endpoint: 256 KB payload cap · 50 workouts/batch · 30 req / 10 min
                    rate limit · physiological bounds enforced
                  </span>
                </div>

                <div className="rounded-lg border border-slate-200 bg-white p-3 text-[11px] leading-relaxed text-slate-600 dark:border-slate-800 dark:bg-[#131822] dark:text-slate-300">
                  <p className="font-semibold text-slate-800 dark:text-slate-100">
                    2-Minute iPhone Shortcuts Automation Setup:
                  </p>
                  <ol className="mt-1.5 list-decimal space-y-1 pl-4">
                    <li>
                      Open the <strong>Shortcuts</strong> app on your iPhone →{" "}
                      <strong>Automation</strong> → <strong>+</strong> →{" "}
                      <strong>Workout</strong> → choose <em>Any Workout</em> &amp;{" "}
                      <em>Ends</em> → set to <strong>Run Immediately</strong>.
                    </li>
                    <li>
                      Add action <strong>Find Health Samples</strong> → Type:{" "}
                      <em>Workouts</em>, Sort by: <em>Start Date (Latest First)</em>,
                      Limit: <strong>1</strong>.
                    </li>
                    <li>
                      Add action <strong>Get Contents of URL</strong> → paste the Webhook
                      URL above, Method: <strong>POST</strong>, Header:{" "}
                      <code className="rounded bg-slate-100 px-1 dark:bg-slate-800">
                        X-IronLog-Token
                      </code>{" "}
                      = your token, Request Body: <strong>JSON</strong> with fields{" "}
                      <code className="rounded bg-slate-100 px-1 dark:bg-slate-800">
                        activity
                      </code>
                      ,{" "}
                      <code className="rounded bg-slate-100 px-1 dark:bg-slate-800">
                        startedAt
                      </code>
                      ,{" "}
                      <code className="rounded bg-slate-100 px-1 dark:bg-slate-800">
                        durationMinutes
                      </code>
                      ,{" "}
                      <code className="rounded bg-slate-100 px-1 dark:bg-slate-800">
                        distanceKm
                      </code>
                      ,{" "}
                      <code className="rounded bg-slate-100 px-1 dark:bg-slate-800">
                        activeCalories
                      </code>{" "}
                      mapped to the Workout sample properties.
                    </li>
                  </ol>
                </div>
              </div>
            )}
          </div>
        </div>
      ) : (
        <form onSubmit={(e) => void handleAuthSubmit(e)} className="mt-4 space-y-3">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-medium text-slate-500">
                Supabase Project URL
              </label>
              <input
                type="url"
                value={supabaseUrl}
                onChange={(e) => setSupabaseUrl(e.target.value)}
                placeholder="https://your-project.supabase.co"
                className="mt-1 w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-900 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-[#0B0E14] dark:text-slate-100"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-500">
                Publishable / Anon Key
              </label>
              <input
                type="password"
                value={supabaseAnonKey}
                onChange={(e) => setSupabaseAnonKey(e.target.value)}
                placeholder="sb_publishable_... or eyJ..."
                className="mt-1 w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-900 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-[#0B0E14] dark:text-slate-100"
              />
            </div>
          </div>

          <div className="flex items-center gap-1 border-b border-slate-200 pt-1 dark:border-slate-800">
            <button
              type="button"
              onClick={() => setAuthMode("signin")}
              className={`border-b-2 px-3 py-1.5 text-xs font-semibold transition ${
                authMode === "signin"
                  ? "border-blue-500 text-blue-500"
                  : "border-transparent text-slate-500 hover:text-slate-700 dark:hover:text-slate-300"
              }`}
            >
              Sign In
            </button>
            <button
              type="button"
              onClick={() => setAuthMode("signup")}
              className={`border-b-2 px-3 py-1.5 text-xs font-semibold transition ${
                authMode === "signup"
                  ? "border-blue-500 text-blue-500"
                  : "border-transparent text-slate-500 hover:text-slate-700 dark:hover:text-slate-300"
              }`}
            >
              Create Account
            </button>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-medium text-slate-500">Email</label>
              <input
                type="email"
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
                className="mt-1 w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-900 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-[#0B0E14] dark:text-slate-100"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-500">Password</label>
              <div className="relative mt-1">
                <input
                  type={showPassword ? "text" : "password"}
                  autoComplete={authMode === "signin" ? "current-password" : "new-password"}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder={
                    authMode === "signup"
                      ? "10+ chars with letters & numbers"
                      : "Enter your password"
                  }
                  className="w-full rounded-lg border border-slate-200 bg-slate-50 py-2 pl-3 pr-9 text-xs text-slate-900 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-[#0B0E14] dark:text-slate-100"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  aria-label={showPassword ? "Hide password" : "Show password"}
                  className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-1 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
                >
                  {showPassword ? (
                    <EyeOff className="h-3.5 w-3.5" />
                  ) : (
                    <Eye className="h-3.5 w-3.5" />
                  )}
                </button>
              </div>
            </div>
          </div>

          <div className="flex items-center justify-end pt-1">
            <button
              type="submit"
              disabled={authPending}
              className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-500 disabled:opacity-60"
            >
              <Cloud className="h-3.5 w-3.5" />
              {authPending
                ? "Connecting..."
                : authMode === "signin"
                  ? "Sign In & Sync"
                  : "Create Account & Sync"}
            </button>
          </div>
        </form>
      )}
    </section>
  );
}
