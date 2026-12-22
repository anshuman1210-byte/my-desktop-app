import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Award,
  Check,
  Copy,
  Flame,
  Minus,
  Plus,
  Save,
  Sparkles,
  Trash2,
  Trophy,
  UserPlus,
  Users,
  X,
} from "lucide-react";
import { ipc, UserProfile } from "../../lib/ipc";
import { loadSampleDemoData } from "../../lib/loadDemoData";
import { extractErrorMessage, formatVolume, initialsFor } from "../../lib/units";
import { useSettingsStore } from "../../stores/useSettingsStore";
import { useSyncStore } from "../../stores/useSyncStore";
import { useTimerStore } from "../../stores/useTimerStore";
import { toast } from "../../stores/useToastStore";
import { ConfirmDialog } from "../../components/ui/ConfirmDialog";
import { ViewSkeleton } from "../../components/ui/ViewSkeleton";

const AVATAR_COLORS = [
  "#2563EB",
  "#7C3AED",
  "#059669",
  "#D97706",
  "#DC2626",
  "#DB2777",
  "#0891B2",
  "#475569",
];

const GOALS: { value: UserProfile["trainingGoal"]; label: string }[] = [
  { value: "hypertrophy", label: "Hypertrophy (Muscle Growth)" },
  { value: "strength", label: "Strength" },
  { value: "powerlifting", label: "Powerlifting" },
  { value: "fat_loss", label: "Fat Loss & Conditioning" },
  { value: "general", label: "General Fitness" },
];

const LEVELS: { value: UserProfile["experienceLevel"]; label: string }[] = [
  { value: "beginner", label: "Beginner" },
  { value: "intermediate", label: "Intermediate" },
  { value: "advanced", label: "Advanced" },
];

export function ProfileView() {
  const queryClient = useQueryClient();
  const settings = useSettingsStore((s) => s.settings);
  const unit = settings?.units.weight ?? "kg";
  const hydrateSettings = useSettingsStore((s) => s.hydrate);
  const stopTimer = useTimerStore((s) => s.stop);

  const [showCreateModal, setShowCreateModal] = useState(false);
  const [savedBanner, setSavedBanner] = useState(false);
  const [deletingProfile, setDeletingProfile] = useState<UserProfile | null>(null);
  const [badgeFilter, setBadgeFilter] = useState<"all" | "earned" | "progress">("all");

  const profilesQuery = useQuery({
    queryKey: ["profiles"],
    queryFn: ipc.listProfiles,
  });

  const statsQuery = useQuery({
    queryKey: ["profileStats"],
    queryFn: ipc.getProfileStats,
  });

  const overviewQuery = useQuery({
    queryKey: ["analyticsOverview", null],
    queryFn: () => ipc.getAnalyticsOverview(null),
  });

  const registry = profilesQuery.data;
  const activeProfile = registry?.profiles.find(
    (p) => p.id === registry.activeProfileId,
  );

  const [draft, setDraft] = useState<UserProfile | null>(null);
  const [weeklyTargetStr, setWeeklyTargetStr] = useState("4");

  useEffect(() => {
    if (activeProfile) {
      setDraft(activeProfile);
      setWeeklyTargetStr(String(activeProfile.weeklyTargetWorkouts));
    }
  }, [activeProfile]);

  const handleProfileSwitched = (settings: Parameters<typeof hydrateSettings>[0]) => {
    stopTimer();
    hydrateSettings(settings);
    queryClient.clear();
    queryClient.invalidateQueries();
    void useSyncStore.getState().syncInBackground(queryClient);
  };

  const updateMut = useMutation({
    mutationFn: (profile: UserProfile) => ipc.updateProfile(profile),
    onSuccess: (nextReg) => {
      queryClient.setQueryData(["profiles"], nextReg);
      setSavedBanner(true);
      window.setTimeout(() => setSavedBanner(false), 2000);
      void useSyncStore.getState().syncInBackground(queryClient);
      toast.success("Athlete profile updated");
    },
  });

  const switchMut = useMutation({
    mutationFn: (profileId: string) => ipc.switchProfile(profileId),
    onSuccess: (res) => {
      handleProfileSwitched(res.settings);
      const next = res.registry.profiles.find((p) => p.id === res.registry.activeProfileId);
      if (next) {
        toast.info(`Switched to ${next.name}`, "Profile data loaded");
      }
    },
  });

  const deleteMut = useMutation({
    mutationFn: (profileId: string) => ipc.deleteProfile(profileId),
    onSuccess: (res) => {
      const removedName = deletingProfile?.name;
      setDeletingProfile(null);
      handleProfileSwitched(res.settings);
      toast.info(removedName ? `Deleted profile "${removedName}"` : "Profile deleted");
    },
  });

  const demoProfileMut = useMutation({
    mutationFn: async () => {
      if (!settings) throw new Error("Settings not loaded yet");
      return loadSampleDemoData({
        mode: "isolated_profile",
        currentSettings: settings,
        hydrateSettings,
        stopTimer,
        queryClient,
      });
    },
    onSuccess: (res) => {
      toast.success(
        `${res.createdNewProfile ? "Created" : "Switched to"} ${res.profileName}`,
        `${res.summary.workoutsImported} workouts · ${res.summary.routinesImported} routines · ${res.summary.measurementsImported} measurements`,
      );
    },
    onError: (err) => {
      toast.error("Could not load demo profile", extractErrorMessage(err));
    },
  });

  if (!registry || !activeProfile || !draft) {
    return <ViewSkeleton />;
  }

  const stats = statsQuery.data;
  const weeklyDone = stats?.workoutsThisWeek ?? 0;
  const weeklyTarget = Math.max(1, activeProfile.weeklyTargetWorkouts);
  const weeklyPct = Math.min(100, Math.round((weeklyDone / weeklyTarget) * 100));

  return (
    <div className="mx-auto max-w-4xl space-y-6 pb-10">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900 dark:text-slate-100">
            Athlete Profile
          </h1>
          <p className="mt-0.5 text-sm text-slate-500 dark:text-slate-400">
            Manage your training profile or switch between isolated local accounts.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={async () => {
              const streak = overviewQuery.data?.currentStreakWeeks ?? 0;
              const summary = [
                `🏋️ IronLog Athlete Card — ${activeProfile.name}`,
                `Goal: ${activeProfile.trainingGoal.replace(/_/g, " ")} · Level: ${activeProfile.experienceLevel}`,
                `Workouts: ${stats?.totalWorkouts ?? 0} | Lifetime Volume: ${formatVolume(stats?.totalVolumeKg ?? 0, unit)} | Working Sets: ${stats?.totalWorkingSets ?? 0} | Active PRs: ${stats?.totalPrs ?? 0}`,
                `Weekly Target: ${weeklyDone}/${weeklyTarget} · Current Streak: ${streak}w`,
              ].join("\n");
              try {
                await navigator.clipboard.writeText(summary);
                toast.success("Athlete stats summary copied to clipboard");
              } catch {
                toast.error("Could not access clipboard");
              }
            }}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
          >
            <Copy className="h-4 w-4" />
            Copy Stats
          </button>
          <button
            type="button"
            disabled={demoProfileMut.isPending || !settings}
            onClick={() => demoProfileMut.mutate()}
            title="Create or switch to an isolated Demo Athlete profile with 8 weeks of sample workouts, PRs, and measurements"
            className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-3 py-2 text-sm font-medium text-emerald-700 hover:bg-emerald-500/20 disabled:opacity-50 dark:text-emerald-300"
          >
            <Sparkles className="h-4 w-4" />
            {demoProfileMut.isPending ? "Loading Demo..." : "Demo Profile"}
          </button>
          <button
            onClick={() => setShowCreateModal(true)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 py-2 text-sm font-medium text-white shadow-sm hover:bg-blue-500"
          >
            <UserPlus className="h-4 w-4" />
            New Profile
          </button>
        </div>
      </div>

      {/* Active Profile Summary Banner */}
      <section className="rounded-2xl border border-slate-200 bg-white p-6 dark:border-slate-800/80 dark:bg-[#131822]">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-4">
            <div
              className="flex h-16 w-16 shrink-0 items-center justify-center rounded-2xl text-xl font-bold text-white shadow-md"
              style={{ backgroundColor: activeProfile.avatarColor }}
            >
              {initialsFor(activeProfile.name)}
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-xl font-bold text-slate-900 dark:text-slate-100">
                  {activeProfile.name}
                </h2>
                <span className="rounded-full bg-blue-500/15 px-2.5 py-0.5 text-[11px] font-semibold capitalize text-blue-500">
                  {activeProfile.experienceLevel}
                </span>
              </div>
              <p className="mt-0.5 text-xs text-slate-500">
                {activeProfile.bio || "No bio set yet · Goal: " + activeProfile.trainingGoal.replace("_", " ")}
              </p>
            </div>
          </div>

          {/* Weekly Target Ring / Bar */}
          <div className="w-full sm:w-56">
            <div className="flex items-center justify-between text-xs">
              <span className="font-medium text-slate-600 dark:text-slate-300">
                Weekly Goal
              </span>
              <span className="font-semibold text-blue-500">
                {weeklyDone} / {weeklyTarget} workouts
              </span>
            </div>
            <div className="mt-1.5 h-2.5 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
              <div
                className="h-full rounded-full bg-blue-600 transition-all"
                style={{ width: `${weeklyPct}%` }}
              />
            </div>
          </div>
        </div>

        {/* Lifetime Stats */}
        <div className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-5">
          <StatTile label="Workouts" value={String(stats?.totalWorkouts ?? 0)} />
          <StatTile
            label="Lifetime Volume"
            value={formatVolume(stats?.totalVolumeKg ?? 0, unit)}
          />
          <StatTile label="Working Sets" value={String(stats?.totalWorkingSets ?? 0)} />
          <StatTile
            label="Active PRs"
            value={String(stats?.totalPrs ?? 0)}
            icon={<Trophy className="h-3.5 w-3.5 text-amber-500" />}
          />
          <StatTile label="Routines" value={String(stats?.totalRoutines ?? 0)} />
        </div>
      </section>

      {/* Milestones & Achievement Badges */}
      <section className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800/80 dark:bg-[#131822]">
        {(() => {
          const totalWorkouts = stats?.totalWorkouts ?? 0;
          const totalVolumeKg = stats?.totalVolumeKg ?? 0;
          const totalPrs = stats?.totalPrs ?? 0;
          const streakWeeks = overviewQuery.data?.currentStreakWeeks ?? 0;

          const milestones: {
            id: string;
            title: string;
            subtitle: string;
            current: number;
            target: number;
            icon: string;
            kind: "workouts" | "volume" | "prs" | "streak";
          }[] = [
            {
              id: "wk-1",
              title: "First Session",
              subtitle: "Complete 1 workout",
              current: totalWorkouts,
              target: 1,
              icon: "🔥",
              kind: "workouts",
            },
            {
              id: "wk-10",
              title: "Habit Builder",
              subtitle: "Complete 10 workouts",
              current: totalWorkouts,
              target: 10,
              icon: "💪",
              kind: "workouts",
            },
            {
              id: "wk-25",
              title: "Quarter Century",
              subtitle: "Complete 25 workouts",
              current: totalWorkouts,
              target: 25,
              icon: "🏋️",
              kind: "workouts",
            },
            {
              id: "wk-50",
              title: "Iron Regular",
              subtitle: "Complete 50 workouts",
              current: totalWorkouts,
              target: 50,
              icon: "⚡",
              kind: "workouts",
            },
            {
              id: "wk-100",
              title: "Centurion",
              subtitle: "Complete 100 workouts",
              current: totalWorkouts,
              target: 100,
              icon: "👑",
              kind: "workouts",
            },
            {
              id: "vol-10k",
              title: "10K Club",
              subtitle: `Lift ${formatVolume(10_000, unit)} lifetime`,
              current: totalVolumeKg,
              target: 10_000,
              icon: "🐘",
              kind: "volume",
            },
            {
              id: "vol-100k",
              title: "100K Tonnage",
              subtitle: `Lift ${formatVolume(100_000, unit)} lifetime`,
              current: totalVolumeKg,
              target: 100_000,
              icon: "🚀",
              kind: "volume",
            },
            {
              id: "vol-1m",
              title: "Million-Kilo Titan",
              subtitle: `Lift ${formatVolume(1_000_000, unit)} lifetime`,
              current: totalVolumeKg,
              target: 1_000_000,
              icon: "🏆",
              kind: "volume",
            },
            {
              id: "pr-5",
              title: "PR Hunter",
              subtitle: "Set 5 personal records",
              current: totalPrs,
              target: 5,
              icon: "🥇",
              kind: "prs",
            },
            {
              id: "pr-25",
              title: "Record Breaker",
              subtitle: "Set 25 personal records",
              current: totalPrs,
              target: 25,
              icon: "🌟",
              kind: "prs",
            },
            {
              id: "str-4",
              title: "4-Week Streak",
              subtitle: "Train 4 consecutive weeks",
              current: streakWeeks,
              target: 4,
              icon: "📅",
              kind: "streak",
            },
            {
              id: "str-12",
              title: "12-Week Unstoppable",
              subtitle: "Train 12 consecutive weeks",
              current: streakWeeks,
              target: 12,
              icon: "💎",
              kind: "streak",
            },
          ];

          const formatProgressText = (m: (typeof milestones)[number]) => {
            if (m.kind === "volume") {
              return `${formatVolume(m.current, unit)} / ${formatVolume(m.target, unit)}`;
            }
            if (m.kind === "streak") {
              return `${m.current}w / ${m.target}w`;
            }
            return `${m.current} / ${m.target}`;
          };

          const formatRemainingText = (m: (typeof milestones)[number]) => {
            const rem = Math.max(0, m.target - m.current);
            if (m.kind === "volume") return `${formatVolume(rem, unit)} to go`;
            if (m.kind === "workouts")
              return `${rem} more ${rem === 1 ? "workout" : "workouts"} to go`;
            if (m.kind === "prs") return `${rem} more ${rem === 1 ? "PR" : "PRs"} to go`;
            return `${rem} more ${rem === 1 ? "week" : "weeks"} to go`;
          };

          const unlockedCount = milestones.filter((m) => m.current >= m.target).length;
          const nextUp = milestones
            .filter((m) => m.current < m.target)
            .sort((a, b) => b.current / b.target - a.current / a.target)[0];

          const visibleMilestones = milestones.filter((m) => {
            const unlocked = m.current >= m.target;
            if (badgeFilter === "earned") return unlocked;
            if (badgeFilter === "progress") return !unlocked;
            return true;
          });

          return (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Award className="h-4 w-4 text-amber-500" />
                  <h2 className="text-sm font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    Milestones &amp; Achievements
                  </h2>
                </div>
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  {streakWeeks > 0 && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/15 px-2.5 py-0.5 font-semibold text-amber-500">
                      <Flame className="h-3 w-3" />
                      {streakWeeks}w streak
                    </span>
                  )}
                  <span className="rounded-full bg-blue-500/10 px-2.5 py-0.5 font-semibold text-blue-500">
                    {unlockedCount} / {milestones.length} unlocked
                  </span>
                  <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5 dark:border-slate-800 dark:bg-[#0B0E14]">
                    {(
                      [
                        { id: "all", label: "All" },
                        { id: "earned", label: "Earned" },
                        { id: "progress", label: "In Progress" },
                      ] as const
                    ).map((tab) => (
                      <button
                        key={tab.id}
                        type="button"
                        onClick={() => setBadgeFilter(tab.id)}
                        className={`rounded-md px-2 py-0.5 text-[11px] font-semibold transition ${
                          badgeFilter === tab.id
                            ? "bg-blue-600 text-white"
                            : "text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200"
                        }`}
                      >
                        {tab.label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {nextUp && (
                <div className="mt-3.5 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-blue-500/30 bg-blue-500/[0.06] px-3.5 py-2.5 dark:bg-blue-500/10">
                  <div className="flex items-center gap-2.5">
                    <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-blue-600/15 text-base">
                      {nextUp.icon}
                    </span>
                    <div>
                      <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-900 dark:text-slate-100">
                        <Sparkles className="h-3.5 w-3.5 text-blue-500" />
                        Next Up: {nextUp.title}
                      </div>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">
                        {formatRemainingText(nextUp)} ({formatProgressText(nextUp)})
                      </p>
                    </div>
                  </div>
                  <div className="w-full sm:w-36">
                    <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
                      <div
                        className="h-full rounded-full bg-blue-600 transition-all"
                        style={{
                          width: `${Math.min(100, Math.round((nextUp.current / nextUp.target) * 100))}%`,
                        }}
                      />
                    </div>
                  </div>
                </div>
              )}

              {visibleMilestones.length === 0 ? (
                <div className="mt-4 rounded-xl border border-dashed border-slate-200 p-6 text-center text-xs text-slate-500 dark:border-slate-800">
                  {badgeFilter === "earned"
                    ? "Complete your first workout to start unlocking achievement badges!"
                    : "All milestones unlocked — incredible consistency!"}
                </div>
              ) : (
                <div className="mt-4 grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-4">
                  {visibleMilestones.map((m) => {
                    const unlocked = m.current >= m.target;
                    const pct = Math.min(100, Math.round((m.current / m.target) * 100));
                    return (
                      <div
                        key={m.id}
                        className={`rounded-xl border p-3 transition ${
                          unlocked
                            ? "border-amber-500/40 bg-amber-500/5"
                            : "border-slate-200/80 bg-slate-50/70 opacity-85 dark:border-slate-800 dark:bg-[#0B0E14]"
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <span className={`text-lg ${unlocked ? "" : "grayscale"}`}>
                            {m.icon}
                          </span>
                          {unlocked ? (
                            <span className="rounded-full bg-emerald-500/15 px-1.5 py-0.5 text-[9px] font-bold uppercase text-emerald-500">
                              Earned
                            </span>
                          ) : (
                            <span className="font-mono text-[10px] text-slate-400">
                              {pct}%
                            </span>
                          )}
                        </div>
                        <div className="mt-1.5 text-xs font-semibold text-slate-900 dark:text-slate-100">
                          {m.title}
                        </div>
                        <div className="mt-0.5 text-[10px] text-slate-500">{m.subtitle}</div>
                        {!unlocked && (
                          <div className="mt-2 space-y-1">
                            <div className="h-1 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
                              <div
                                className="h-full rounded-full bg-blue-500 transition-all"
                                style={{ width: `${pct}%` }}
                              />
                            </div>
                            <div className="font-mono text-[9px] text-slate-400">
                              {formatProgressText(m)}
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </>
          );
        })()}
      </section>

      {/* Edit Active Profile */}
      <section className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800/80 dark:bg-[#131822]">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            Profile Details
          </h2>
          {savedBanner && (
            <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-500">
              <Check className="h-3.5 w-3.5" />
              Saved
            </span>
          )}
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            const parsed = Math.max(
              1,
              Math.min(14, Math.round(Number(weeklyTargetStr) || 1)),
            );
            setWeeklyTargetStr(String(parsed));
            updateMut.mutate({ ...draft, weeklyTargetWorkouts: parsed });
          }}
          className="mt-4 space-y-4"
        >
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-medium text-slate-500">
                Display Name
              </label>
              <input
                type="text"
                required
                value={draft.name}
                onChange={(e) => setDraft({ ...draft, name: e.target.value })}
                className="mt-1 w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-900 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-[#0B0E14] dark:text-slate-100"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-500">
                Weekly Workout Target (1–14)
              </label>
              <div className="mt-1 flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    const next = Math.max(1, (Math.round(Number(weeklyTargetStr)) || 1) - 1);
                    setWeeklyTargetStr(String(next));
                    setDraft({ ...draft, weeklyTargetWorkouts: next });
                  }}
                  aria-label="Decrease weekly workout target"
                  className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100 md:h-9 md:w-9 dark:border-slate-700 dark:bg-[#0B0E14] dark:text-slate-300 dark:hover:bg-slate-800"
                >
                  <Minus className="h-3.5 w-3.5" />
                </button>
                <input
                  type="number"
                  inputMode="numeric"
                  min={1}
                  max={14}
                  value={weeklyTargetStr}
                  onChange={(e) => {
                    const raw = e.target.value;
                    setWeeklyTargetStr(raw);
                    const n = Math.round(Number(raw));
                    if (raw.trim() !== "" && !Number.isNaN(n) && n >= 1 && n <= 14) {
                      setDraft({ ...draft, weeklyTargetWorkouts: n });
                    }
                  }}
                  onBlur={() => {
                    const clamped = Math.max(
                      1,
                      Math.min(14, Math.round(Number(weeklyTargetStr) || 1)),
                    );
                    setWeeklyTargetStr(String(clamped));
                    setDraft({ ...draft, weeklyTargetWorkouts: clamped });
                  }}
                  className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-center text-base font-semibold text-slate-900 focus:border-blue-500 focus:outline-none md:text-sm dark:border-slate-700 dark:bg-[#0B0E14] dark:text-slate-100"
                />
                <button
                  type="button"
                  onClick={() => {
                    const next = Math.min(14, (Math.round(Number(weeklyTargetStr)) || 1) + 1);
                    setWeeklyTargetStr(String(next));
                    setDraft({ ...draft, weeklyTargetWorkouts: next });
                  }}
                  aria-label="Increase weekly workout target"
                  className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100 md:h-9 md:w-9 dark:border-slate-700 dark:bg-[#0B0E14] dark:text-slate-300 dark:hover:bg-slate-800"
                >
                  <Plus className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-500">
                Primary Training Goal
              </label>
              <select
                value={draft.trainingGoal}
                onChange={(e) =>
                  setDraft({
                    ...draft,
                    trainingGoal: e.target.value as UserProfile["trainingGoal"],
                  })
                }
                className="mt-1 w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-[#0B0E14] dark:text-slate-100"
              >
                {GOALS.map((g) => (
                  <option key={g.value} value={g.value}>
                    {g.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-500">
                Experience Level
              </label>
              <select
                value={draft.experienceLevel}
                onChange={(e) =>
                  setDraft({
                    ...draft,
                    experienceLevel: e.target.value as UserProfile["experienceLevel"],
                  })
                }
                className="mt-1 w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-[#0B0E14] dark:text-slate-100"
              >
                {LEVELS.map((l) => (
                  <option key={l.value} value={l.value}>
                    {l.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-500">Bio / Notes</label>
            <input
              type="text"
              value={draft.bio}
              onChange={(e) => setDraft({ ...draft, bio: e.target.value })}
              placeholder="e.g. Focusing on upper-body hypertrophy & 120 kg bench"
              className="mt-1 w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-900 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-[#0B0E14] dark:text-slate-100"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-500">Avatar Color</label>
            <div className="mt-2 flex flex-wrap gap-2">
              {AVATAR_COLORS.map((hex) => (
                <button
                  key={hex}
                  type="button"
                  onClick={() => setDraft({ ...draft, avatarColor: hex })}
                  className={`h-7 w-7 rounded-full transition ${
                    draft.avatarColor === hex
                      ? "ring-2 ring-slate-900 ring-offset-2 ring-offset-white dark:ring-white dark:ring-offset-[#131822]"
                      : "opacity-80 hover:opacity-100"
                  }`}
                  style={{ backgroundColor: hex }}
                />
              ))}
            </div>
          </div>

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={updateMut.isPending}
              className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-500 disabled:opacity-50"
            >
              <Save className="h-3.5 w-3.5" />
              Save Profile
            </button>
          </div>
        </form>
      </section>

      {/* Local Profiles Switcher */}
      <section className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800/80 dark:bg-[#131822]">
        <div className="flex items-center gap-2">
          <Users className="h-4 w-4 text-blue-500" />
          <h2 className="text-sm font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            Local Profiles ({registry.profiles.length})
          </h2>
        </div>
        <p className="mt-1 text-xs text-slate-500">
          Each profile has its own isolated SQLite database, routines, PRs, body measurements, progress photos, and settings.
        </p>

        <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
          {registry.profiles.map((p) => {
            const isCurrent = p.id === registry.activeProfileId;
            return (
              <div
                key={p.id}
                className={`flex items-center justify-between rounded-xl border p-3.5 transition ${
                  isCurrent
                    ? "border-blue-500 bg-blue-500/5"
                    : "border-slate-200 dark:border-slate-800"
                }`}
              >
                <div className="flex items-center gap-3">
                  <div
                    className="flex h-10 w-10 items-center justify-center rounded-xl text-xs font-bold text-white"
                    style={{ backgroundColor: p.avatarColor }}
                  >
                    {initialsFor(p.name)}
                  </div>
                  <div>
                    <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-slate-100">
                      {p.name}
                      {isCurrent && (
                        <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-500">
                          Active
                        </span>
                      )}
                    </div>
                    <div className="text-[11px] capitalize text-slate-500">
                      {p.trainingGoal.replace("_", " ")} · {p.weeklyTargetWorkouts}×/wk
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-1.5">
                  {!isCurrent && (
                    <button
                      onClick={() => switchMut.mutate(p.id)}
                      disabled={switchMut.isPending}
                      className="rounded-lg bg-blue-600 px-2.5 py-1.5 text-xs font-medium text-white hover:bg-blue-500"
                    >
                      Switch
                    </button>
                  )}
                  {registry.profiles.length > 1 && (
                    <button
                      onClick={() => setDeletingProfile(p)}
                      title="Delete profile and its local data"
                      className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-500/10 hover:text-rose-500"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {deletingProfile && (
        <ConfirmDialog
          title="Delete Local Profile?"
          description={`This permanently deletes "${deletingProfile.name}" and removes its isolated SQLite database, routines, PRs, measurements, and progress photos from disk.`}
          confirmLabel="Delete Profile Permanently"
          requireTextMatch={deletingProfile.name}
          isPending={deleteMut.isPending}
          onCancel={() => setDeletingProfile(null)}
          onConfirm={() => deleteMut.mutate(deletingProfile.id)}
        />
      )}

      {showCreateModal && (
        <CreateProfileModal
          onClose={() => setShowCreateModal(false)}
          onCreated={(settings) => {
            setShowCreateModal(false);
            handleProfileSwitched(settings);
            toast.success("New athlete profile created");
          }}
        />
      )}
    </div>
  );
}

function CreateProfileModal({
  onClose,
  onCreated,
}: {
  onClose: () => void;
  onCreated: (settings: Parameters<ReturnType<typeof useSettingsStore.getState>["hydrate"]>[0]) => void;
}) {
  const [name, setName] = useState("");
  const [bio, setBio] = useState("");
  const [avatarColor, setAvatarColor] = useState(AVATAR_COLORS[1]);
  const [trainingGoal, setTrainingGoal] =
    useState<UserProfile["trainingGoal"]>("hypertrophy");
  const [experienceLevel, setExperienceLevel] =
    useState<UserProfile["experienceLevel"]>("intermediate");
  const [weeklyTargetStr, setWeeklyTargetStr] = useState("4");

  const createMut = useMutation({
    mutationFn: () => {
      const clamped = Math.max(
        1,
        Math.min(14, Math.round(Number(weeklyTargetStr) || 4)),
      );
      return ipc.createProfile({
        name,
        avatarColor,
        bio,
        trainingGoal,
        experienceLevel,
        weeklyTargetWorkouts: clamped,
        switchImmediately: true,
      });
    },
    onSuccess: (res) => onCreated(res.settings),
  });

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 p-0 backdrop-blur-xs sm:items-center sm:p-4">
      <div className="safe-bottom-sheet max-h-[92dvh] w-full max-w-md overflow-y-auto rounded-t-2xl border border-slate-200 bg-white p-5 shadow-2xl sm:rounded-2xl sm:p-6 dark:border-slate-800 dark:bg-[#131822]">
        <div className="flex items-center justify-between">
          <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            Create Local Profile
          </h2>
          <button
            onClick={onClose}
            className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (name.trim()) createMut.mutate();
          }}
          className="mt-4 space-y-4"
        >
          <div>
            <label className="block text-xs font-medium text-slate-500">Name</label>
            <input
              type="text"
              autoFocus
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Alex"
              className="mt-1 w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm dark:border-slate-700 dark:bg-[#0B0E14]"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-500">Goal</label>
              <select
                value={trainingGoal}
                onChange={(e) =>
                  setTrainingGoal(e.target.value as UserProfile["trainingGoal"])
                }
                className="mt-1 w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-2 text-xs dark:border-slate-700 dark:bg-[#0B0E14]"
              >
                {GOALS.map((g) => (
                  <option key={g.value} value={g.value}>
                    {g.label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-500">
                Workouts / Week
              </label>
              <input
                type="number"
                inputMode="numeric"
                min={1}
                max={14}
                value={weeklyTargetStr}
                onChange={(e) => setWeeklyTargetStr(e.target.value)}
                onBlur={() => {
                  const clamped = Math.max(
                    1,
                    Math.min(14, Math.round(Number(weeklyTargetStr) || 1)),
                  );
                  setWeeklyTargetStr(String(clamped));
                }}
                className="mt-1 w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-2 text-base md:text-xs dark:border-slate-700 dark:bg-[#0B0E14]"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-500">Level</label>
            <select
              value={experienceLevel}
              onChange={(e) =>
                setExperienceLevel(e.target.value as UserProfile["experienceLevel"])
              }
              className="mt-1 w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-2 text-xs dark:border-slate-700 dark:bg-[#0B0E14]"
            >
              {LEVELS.map((l) => (
                <option key={l.value} value={l.value}>
                  {l.label}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-500">Bio (optional)</label>
            <input
              type="text"
              value={bio}
              onChange={(e) => setBio(e.target.value)}
              placeholder="Training focus..."
              className="mt-1 w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs dark:border-slate-700 dark:bg-[#0B0E14]"
            />
          </div>

          <div className="flex flex-wrap gap-2">
            {AVATAR_COLORS.map((hex) => (
              <button
                key={hex}
                type="button"
                onClick={() => setAvatarColor(hex)}
                className={`h-6 w-6 rounded-full ${
                  avatarColor === hex
                    ? "ring-2 ring-white ring-offset-2 ring-offset-[#131822]"
                    : "opacity-80"
                }`}
                style={{ backgroundColor: hex }}
              />
            ))}
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-slate-200 px-3.5 py-2 text-xs font-medium dark:border-slate-700"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={createMut.isPending}
              className="inline-flex items-center gap-1 rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-500"
            >
              <Plus className="h-3.5 w-3.5" />
              {createMut.isPending ? "Creating..." : "Create & Switch"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

function StatTile({
  label,
  value,
  icon,
}: {
  label: string;
  value: string;
  icon?: React.ReactNode;
}) {
  return (
    <div className="rounded-xl border border-slate-100 bg-slate-50 p-3 dark:border-slate-800 dark:bg-[#0B0E14]">
      <div className="flex items-center gap-1.5 text-base font-bold text-slate-900 dark:text-slate-100">
        {icon}
        {value}
      </div>
      <div className="mt-0.5 text-[11px] text-slate-500">{label}</div>
    </div>
  );
}
