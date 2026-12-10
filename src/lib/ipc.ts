import { invoke } from "@tauri-apps/api/core";

export interface UnitsSettings {
  weight: "kg" | "lb";
  distance: "km" | "mi";
  measurement: "cm" | "in";
}

export interface AnalyticsSettings {
  e1rmFormula: "epley" | "brzycki";
  secondaryMuscleFactor: number;
  weekStartsOn: "monday" | "sunday";
}

export interface LoggerSettings {
  defaultRestSeconds: number;
  autoStartRestTimer: boolean;
  timerSoundEnabled: boolean;
  timerDesktopNotification: boolean;
  showRpeColumn: boolean;
  keepScreenAwake: boolean;
}

export interface PlateCalculatorSettings {
  barWeightKg: number;
  availablePlatesKg: number[];
  barWeightLb: number;
  availablePlatesLb: number[];
}

export interface BackupSettings {
  autoBackupOnClose: boolean;
  retentionCount: number;
  customExportDir: string | null;
}

export interface AppSettings {
  schemaVersion: number;
  theme: "dark" | "light";
  units: UnitsSettings;
  analytics: AnalyticsSettings;
  logger: LoggerSettings;
  plateCalculator: PlateCalculatorSettings;
  backup: BackupSettings;
}

export interface BootstrapInfo {
  dbPath: string;
  exerciseCount: number;
  muscleGroupCount: number;
  routineCount: number;
  workoutCount: number;
  settings: AppSettings;
}

export interface MuscleGroup {
  id: string;
  name: string;
  region: "upper_push" | "upper_pull" | "legs" | "core" | "cardio";
  bodySide: "anterior" | "posterior" | "both";
  svgKey: string;
}

export type EquipmentType =
  | "barbell"
  | "dumbbell"
  | "machine"
  | "cable"
  | "bodyweight"
  | "kettlebell"
  | "band"
  | "smith_machine"
  | "ez_bar"
  | "trap_bar"
  | "other";

export type ExerciseType =
  | "weight_reps"
  | "bodyweight_reps"
  | "bodyweight_weighted"
  | "bodyweight_assisted"
  | "duration"
  | "distance_duration";

export type SetType = "normal" | "warmup" | "dropset" | "failure";

export interface Exercise {
  id: string;
  name: string;
  equipment: EquipmentType;
  exerciseType: ExerciseType;
  instructions: string | null;
  defaultRestSec: number | null;
  weightUnitOverride: "kg" | "lb" | null;
  isCustom: boolean;
  primaryMuscles: string[];
  secondaryMuscles: string[];
}

export interface CreateCustomExercisePayload {
  name: string;
  equipment: EquipmentType;
  exerciseType: ExerciseType;
  instructions: string | null;
  defaultRestSec: number | null;
  primaryMuscles: string[];
  secondaryMuscles: string[];
}

// ============================================================
// ROUTINES
// ============================================================
export interface RoutineFolder {
  id: string;
  name: string;
  sortOrder: number;
}

export interface RoutineSet {
  id?: string | null;
  setIndex: number;
  setType: SetType;
  targetWeightKg: number | null;
  targetRepsMin: number | null;
  targetRepsMax: number | null;
  targetDurationS: number | null;
  targetDistanceM: number | null;
  targetRpe: number | null;
}

export interface RoutineExercise {
  id: string;
  exerciseId: string;
  exerciseName: string;
  equipment: EquipmentType;
  exerciseType: ExerciseType;
  sortOrder: number;
  supersetId: string | null;
  restSeconds: number | null;
  notes: string | null;
  sets: RoutineSet[];
}

export interface RoutineSummary {
  id: string;
  folderId: string | null;
  name: string;
  notes: string | null;
  sortOrder: number;
  exerciseNames: string[];
  totalSets: number;
  updatedAt: string;
}

export interface RoutineDetail {
  id: string;
  folderId: string | null;
  name: string;
  notes: string | null;
  sortOrder: number;
  exercises: RoutineExercise[];
  updatedAt: string;
}

export interface RoutineTree {
  folders: RoutineFolder[];
  routines: RoutineSummary[];
}

export interface SaveRoutinePayload {
  id?: string | null;
  folderId: string | null;
  name: string;
  notes: string | null;
  exercises: {
    exerciseId: string;
    supersetId: string | null;
    restSeconds: number | null;
    notes: string | null;
    sets: RoutineSet[];
  }[];
}

// ============================================================
// WORKOUTS
// ============================================================
export interface GhostSet {
  weightKg: number | null;
  reps: number | null;
  rpe: number | null;
}

export interface WorkoutSet {
  id: string;
  workoutExerciseId: string;
  setIndex: number;
  setType: SetType;
  weightKg: number | null;
  reps: number | null;
  durationSeconds: number | null;
  distanceMeters: number | null;
  rpe: number | null;
  rir: number | null;
  e1rmKg: number | null;
  setVolumeKg: number | null;
  isCompleted: boolean;
  previous: GhostSet | null;
}

export interface WorkoutExercise {
  id: string;
  exerciseId: string;
  exerciseName: string;
  equipment: EquipmentType;
  exerciseType: ExerciseType;
  sortOrder: number;
  supersetId: string | null;
  restSeconds: number | null;
  notes: string | null;
  sets: WorkoutSet[];
}

export interface WorkoutDetail {
  id: string;
  routineId: string | null;
  title: string;
  notes: string | null;
  status: "in_progress" | "completed" | "discarded";
  startedAt: string;
  endedAt: string | null;
  durationSeconds: number | null;
  totalVolumeKg: number;
  totalWorkingSets: number;
  totalReps: number;
  exercises: WorkoutExercise[];
}

export interface AchievedPr {
  id: string;
  exerciseId: string;
  exerciseName: string;
  recordType:
    | "max_weight"
    | "max_e1rm"
    | "max_set_volume"
    | "max_reps"
    | "max_session_volume";
  value: number;
  previousValue: number | null;
}

export interface WorkoutFinishSummary {
  workout: WorkoutDetail;
  achievedPrs: AchievedPr[];
}

export interface WorkoutHistoryItem {
  id: string;
  title: string;
  notes: string | null;
  startedAt: string;
  durationSeconds: number;
  totalVolumeKg: number;
  totalWorkingSets: number;
  totalReps: number;
  prCount: number;
  exercises: string[];
}

export interface UpsertWorkoutSetPayload {
  setId: string;
  setType: SetType;
  weightKg: number | null;
  reps: number | null;
  durationSeconds: number | null;
  distanceMeters: number | null;
  rpe: number | null;
  isCompleted: boolean;
}

export const ipc = {
  getBootstrapInfo: () => invoke<BootstrapInfo>("app_get_bootstrap_info"),
  getSettings: () => invoke<AppSettings>("settings_get"),
  updateSettings: (settings: AppSettings) =>
    invoke<AppSettings>("settings_update", { settings }),
  listMuscles: () => invoke<MuscleGroup[]>("exercise_list_muscles"),
  searchExercises: (params: {
    query?: string;
    muscleGroupId?: string;
    equipment?: string;
  }) =>
    invoke<Exercise[]>("exercise_search", {
      query: params.query ?? null,
      muscleGroupId: params.muscleGroupId ?? null,
      equipment: params.equipment ?? null,
    }),
  createCustomExercise: (payload: CreateCustomExercisePayload) =>
    invoke<Exercise>("exercise_create_custom", { payload }),

  // Routines
  listRoutineTree: () => invoke<RoutineTree>("routine_list_tree"),
  getRoutine: (routineId: string) =>
    invoke<RoutineDetail>("routine_get", { routineId }),
  upsertRoutineFolder: (id: string | null, name: string) =>
    invoke<RoutineFolder>("routine_folder_upsert", { id, name }),
  deleteRoutineFolder: (id: string) =>
    invoke<void>("routine_folder_delete", { id }),
  saveRoutine: (payload: SaveRoutinePayload) =>
    invoke<RoutineDetail>("routine_save", { payload }),
  deleteRoutine: (id: string) => invoke<void>("routine_delete", { id }),

  // Workouts
  getActiveWorkout: () => invoke<WorkoutDetail | null>("workout_get_active"),
  startWorkout: (routineId?: string | null, title?: string | null) =>
    invoke<WorkoutDetail>("workout_start", {
      routineId: routineId ?? null,
      title: title ?? null,
    }),
  updateWorkoutMeta: (workoutId: string, title: string, notes: string | null) =>
    invoke<void>("workout_update_meta", { workoutId, title, notes }),
  addExerciseToWorkout: (workoutId: string, exerciseId: string) =>
    invoke<WorkoutDetail>("workout_add_exercise", { workoutId, exerciseId }),
  removeExerciseFromWorkout: (workoutId: string, workoutExerciseId: string) =>
    invoke<WorkoutDetail>("workout_remove_exercise", {
      workoutId,
      workoutExerciseId,
    }),
  moveExerciseInWorkout: (
    workoutId: string,
    workoutExerciseId: string,
    direction: "up" | "down",
  ) =>
    invoke<WorkoutDetail>("workout_move_exercise", {
      workoutId,
      workoutExerciseId,
      direction,
    }),
  toggleSupersetInWorkout: (workoutId: string, workoutExerciseId: string) =>
    invoke<WorkoutDetail>("workout_toggle_superset", {
      workoutId,
      workoutExerciseId,
    }),
  addSetToWorkout: (workoutId: string, workoutExerciseId: string) =>
    invoke<WorkoutDetail>("workout_add_set", { workoutId, workoutExerciseId }),
  deleteSetFromWorkout: (
    workoutId: string,
    workoutExerciseId: string,
    setId: string,
  ) =>
    invoke<WorkoutDetail>("workout_delete_set", {
      workoutId,
      workoutExerciseId,
      setId,
    }),
  upsertWorkoutSet: (payload: UpsertWorkoutSetPayload) =>
    invoke<WorkoutSet>("workout_upsert_set", { payload }),
  finishWorkout: (
    workoutId: string,
    notes: string | null,
    updateRoutine: boolean,
  ) =>
    invoke<WorkoutFinishSummary>("workout_finish", {
      workoutId,
      notes,
      updateRoutine,
    }),
  discardWorkout: (workoutId: string) =>
    invoke<void>("workout_discard", { workoutId }),
  deleteWorkout: (workoutId: string) =>
    invoke<void>("workout_delete", { workoutId }),
  listWorkouts: (limit?: number) =>
    invoke<WorkoutHistoryItem[]>("workout_list", { limit: limit ?? 50 }),

  // Analytics
  getAnalyticsOverview: (days?: number | null) =>
    invoke<AnalyticsOverview>("analytics_overview", { days: days ?? null }),
  getMuscleVolume: (days?: number | null) =>
    invoke<MuscleVolume[]>("analytics_muscle_volume", { days: days ?? null }),
  getExerciseProgress: (exerciseId: string, days?: number | null) =>
    invoke<ExerciseProgress>("analytics_exercise_progress", {
      exerciseId,
      days: days ?? null,
    }),
  getPrLedger: (params?: {
    exerciseId?: string | null;
    currentOnly?: boolean;
    limit?: number;
  }) =>
    invoke<PrLedgerItem[]>("analytics_pr_ledger", {
      exerciseId: params?.exerciseId ?? null,
      currentOnly: params?.currentOnly ?? true,
      limit: params?.limit ?? 100,
    }),

  // Measurements & Photos
  listMeasurementMetrics: () =>
    invoke<MeasurementMetric[]>("measurement_list_metrics"),
  createMeasurementMetric: (payload: {
    name: string;
    unitCategory: "weight" | "length" | "percentage" | "custom";
    customUnit: string | null;
  }) => invoke<MeasurementMetric>("measurement_create_metric", { payload }),
  logMeasurement: (payload: {
    metricId: string;
    valueCanonical: number;
    recordedAt: string | null;
    notes: string | null;
  }) => invoke<string>("measurement_log", { payload }),
  deleteMeasurement: (id: string) =>
    invoke<void>("measurement_delete", { id }),
  getMeasurementSeries: (metricId: string, days?: number | null) =>
    invoke<MeasurementSeries>("measurement_series", {
      metricId,
      days: days ?? null,
    }),
  savePhotoBase64: (payload: {
    dataBase64: string;
    mimeType: string;
    pose: "front" | "side" | "back" | "other";
    recordedAt: string | null;
    notes: string | null;
  }) => invoke<ProgressPhoto>("photo_save_base64", { payload }),
  listPhotos: () => invoke<ProgressPhoto[]>("photo_list"),
  deletePhoto: (id: string) => invoke<void>("photo_delete", { id }),

  // Portability & Backups
  createSqliteBackup: () => invoke<BackupFileInfo>("backup_create_sqlite"),
  listBackups: () => invoke<BackupFileInfo[]>("backup_list"),
  exportFullJson: () => invoke<ExportJsonResult>("export_full_json"),
  importFullJson: (jsonContent: string) =>
    invoke<ImportSummary>("import_full_json", { jsonContent }),
  importCsv: (format: "hevy" | "strong", csvContent: string) =>
    invoke<ImportSummary>("import_csv", { format, csvContent }),

  // User Profiles
  listProfiles: () => invoke<ProfilesRegistry>("profile_list"),
  createProfile: (payload: {
    name: string;
    avatarColor: string;
    bio: string;
    trainingGoal: UserProfile["trainingGoal"];
    experienceLevel: UserProfile["experienceLevel"];
    weeklyTargetWorkouts: number;
    switchImmediately: boolean;
  }) => invoke<SwitchProfileResult>("profile_create", { payload }),
  updateProfile: (profile: UserProfile) =>
    invoke<ProfilesRegistry>("profile_update", { profile }),
  switchProfile: (profileId: string) =>
    invoke<SwitchProfileResult>("profile_switch", { profileId }),
  deleteProfile: (profileId: string) =>
    invoke<SwitchProfileResult>("profile_delete", { profileId }),
  getProfileStats: () => invoke<ProfileStats>("profile_get_stats"),
};

// ============================================================
// USER PROFILES
// ============================================================
export interface UserProfile {
  id: string;
  name: string;
  avatarColor: string;
  bio: string;
  trainingGoal: "hypertrophy" | "strength" | "powerlifting" | "fat_loss" | "general";
  experienceLevel: "beginner" | "intermediate" | "advanced";
  weeklyTargetWorkouts: number;
  createdAt: string;
}

export interface ProfilesRegistry {
  activeProfileId: string;
  profiles: UserProfile[];
}

export interface SwitchProfileResult {
  registry: ProfilesRegistry;
  settings: AppSettings;
}

export interface ProfileStats {
  totalWorkouts: number;
  workoutsThisWeek: number;
  totalVolumeKg: number;
  totalWorkingSets: number;
  totalPrs: number;
  totalRoutines: number;
}

// ============================================================
// PORTABILITY & BACKUPS
// ============================================================
export interface BackupFileInfo {
  name: string;
  path: string;
  sizeBytes: number;
  kind: "sqlite" | "json";
}

export interface ExportJsonResult {
  savedPath: string;
  jsonContent: string;
  workoutCount: number;
  routineCount: number;
  measurementCount: number;
}

export interface ImportSummary {
  workoutsImported: number;
  setsImported: number;
  routinesImported: number;
  measurementsImported: number;
  customExercisesCreated: number;
}

// ============================================================
// MEASUREMENTS & PHOTOS
// ============================================================
export interface MeasurementMetric {
  id: string;
  name: string;
  unitCategory: "weight" | "length" | "percentage" | "custom";
  customUnit: string | null;
  isBuiltin: boolean;
  latestValueCanonical: number | null;
  latestRecordedAt: string | null;
  entryCount: number;
}

export interface MeasurementPoint {
  id: string;
  recordedAt: string;
  dateLabel: string;
  valueCanonical: number;
  ema7Canonical: number;
  notes: string | null;
}

export interface MeasurementSeries {
  metricId: string;
  latestValue: number | null;
  deltaFromStart: number | null;
  minValue: number | null;
  maxValue: number | null;
  points: MeasurementPoint[];
}

export interface ProgressPhoto {
  id: string;
  recordedAt: string;
  pose: "front" | "side" | "back" | "other";
  notes: string | null;
  dataUrl: string;
}

// ============================================================
// ANALYTICS
// ============================================================
export interface WeeklyVolumePoint {
  weekStart: string;
  volumeKg: number;
  workingSets: number;
  workouts: number;
}

export interface ConsistencyDayPoint {
  date: string;
  workouts: number;
  volumeKg: number;
}

export interface AnalyticsOverview {
  totalWorkouts: number;
  totalVolumeKg: number;
  totalWorkingSets: number;
  totalDurationSeconds: number;
  avgDurationSeconds: number;
  currentStreakWeeks: number;
  weeklyVolume: WeeklyVolumePoint[];
  consistencyDays: ConsistencyDayPoint[];
}

export interface MuscleVolume {
  muscleId: string;
  muscleName: string;
  region: string;
  bodySide: string;
  effectiveSets: number;
  primarySets: number;
  secondarySets: number;
  totalVolumeKg: number;
}

export interface ExerciseProgressPoint {
  date: string;
  workoutId: string;
  workoutTitle: string;
  bestE1rmKg: number;
  maxWeightKg: number;
  bestSetVolumeKg: number;
  sessionVolumeKg: number;
  totalReps: number;
}

export interface ExerciseProgress {
  exerciseId: string;
  totalSessions: number;
  allTimeBestE1rmKg: number;
  allTimeMaxWeightKg: number;
  points: ExerciseProgressPoint[];
}

export interface PrLedgerItem {
  id: string;
  exerciseId: string;
  exerciseName: string;
  workoutId: string;
  workoutTitle: string;
  recordType:
    | "max_weight"
    | "max_e1rm"
    | "max_set_volume"
    | "max_reps"
    | "max_session_volume";
  value: number;
  previousValue: number | null;
  achievedAt: string;
  isCurrent: boolean;
}
