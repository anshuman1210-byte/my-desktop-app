import type { QueryClient } from "@tanstack/react-query";
import {
  buildSampleArchive,
  DEMO_PINNED_NOTES,
  DEMO_PROFILE_NAME,
  DEMO_WEEKLY_SCHEDULE,
} from "./sampleData";
import { ipc, type AppSettings, type ImportSummary } from "./ipc";

export interface LoadDemoResult {
  profileName: string;
  createdNewProfile: boolean;
  summary: ImportSummary;
}

/**
 * Loads the 8-week sample dataset into either an isolated "Demo Athlete" profile
 * (default, protecting the user's real profile) or the currently active profile.
 */
export async function loadSampleDemoData(opts: {
  mode: "isolated_profile" | "current_profile";
  currentSettings: AppSettings;
  hydrateSettings: (settings: AppSettings) => void;
  stopTimer: () => void;
  queryClient: QueryClient;
}): Promise<LoadDemoResult> {
  const { mode, currentSettings, hydrateSettings, stopTimer, queryClient } = opts;

  let activeSettings = currentSettings;
  let profileName = DEMO_PROFILE_NAME;
  let createdNewProfile = false;

  if (mode === "isolated_profile") {
    const registry = await ipc.listProfiles();
    const existingDemo = registry.profiles.find(
      (p) => p.name.trim().toLowerCase() === DEMO_PROFILE_NAME.toLowerCase(),
    );

    if (existingDemo) {
      if (registry.activeProfileId !== existingDemo.id) {
        const switched = await ipc.switchProfile(existingDemo.id);
        activeSettings = switched.settings;
      }
      profileName = existingDemo.name;
    } else {
      const created = await ipc.createProfile({
        name: DEMO_PROFILE_NAME,
        avatarColor: "#10B981",
        bio: "8-week Push/Pull/Legs + Cardio demo dataset. Switch back or delete anytime.",
        trainingGoal: "hypertrophy",
        experienceLevel: "intermediate",
        weeklyTargetWorkouts: 4,
        switchImmediately: true,
      });
      activeSettings = created.settings;
      createdNewProfile = true;
    }
    stopTimer();
  } else {
    const registry = await ipc.listProfiles();
    const current = registry.profiles.find((p) => p.id === registry.activeProfileId);
    profileName = current?.name ?? "Current Profile";
  }

  const archive = buildSampleArchive(activeSettings);
  const summary = await ipc.importFullJson(JSON.stringify(archive));

  // Merge demo weekly schedule & pinned exercise cues into profile settings
  const nextSettings: AppSettings = {
    ...activeSettings,
    weeklySchedule: {
      ...(activeSettings.weeklySchedule ?? {}),
      ...DEMO_WEEKLY_SCHEDULE,
    },
    pinnedExerciseNotes: {
      ...(activeSettings.pinnedExerciseNotes ?? {}),
      ...DEMO_PINNED_NOTES,
    },
  };
  const savedSettings = await ipc.updateSettings(nextSettings);
  hydrateSettings(savedSettings);

  queryClient.clear();
  await queryClient.invalidateQueries();

  return {
    profileName,
    createdNewProfile,
    summary,
  };
}
