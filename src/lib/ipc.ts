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

export type TimerSoundPreset = "beep" | "bell" | "chime" | "pulse";

export interface LoggerSettings {
  defaultRestSeconds: number;
  autoStartRestTimer: boolean;
  timerSoundEnabled: boolean;
  timerDesktopNotification: boolean;
  showRpeColumn: boolean;
  keepScreenAwake: boolean;
  previousSetMode?: "overall" | "routine";
  timerSoundPreset?: TimerSoundPreset;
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
  weeklySchedule?: Record<string, string[]>;
  pinnedExerciseNotes?: Record<string, string>;
  workoutTags?: Record<string, string[]>;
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
  weightUnitOverride?: "kg" | "lb" | null;
  primaryMuscles: string[];
  secondaryMuscles: string[];
}

export interface UpdateExercisePayload {
  id: string;
  name?: string | null;
  equipment?: EquipmentType | null;
  exerciseType?: ExerciseType | null;
  instructions?: string | null;
  defaultRestSec: number | null;
  weightUnitOverride: "kg" | "lb" | null;
  primaryMuscles?: string[] | null;
  secondaryMuscles?: string[] | null;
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
  durationSeconds: number | null;
  distanceMeters: number | null;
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
  targetRepsMin?: number | null;
  targetRepsMax?: number | null;
}

export interface WorkoutExercise {
  id: string;
  exerciseId: string;
  exerciseName: string;
  equipment: EquipmentType;
  exerciseType: ExerciseType;
  weightUnitOverride: "kg" | "lb" | null;
  sortOrder: number;
  supersetId: string | null;
  restSeconds: number | null;
  notes: string | null;
  bestWeightKg: number | null;
  bestE1rmKg: number | null;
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

export interface WorkoutHistoryBestSet {
  exerciseName: string;
  setCount: number;
  bestWeightKg: number | null;
  bestReps: number | null;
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
  bestSets?: WorkoutHistoryBestSet[];
}

export interface WorkoutHistoryPage {
  items: WorkoutHistoryItem[];
  totalCount: number;
  hasMore: boolean;
}

export interface ExerciseHistorySet {
  setIndex: number;
  setType: SetType;
  weightKg: number | null;
  reps: number | null;
  durationSeconds: number | null;
  distanceMeters: number | null;
  rpe: number | null;
  e1rmKg: number | null;
}

export interface ExerciseSessionHistory {
  workoutId: string;
  workoutTitle: string;
  startedAt: string;
  notes: string | null;
  bestE1rmKg: number | null;
  maxWeightKg: number | null;
  sessionVolumeKg: number;
  totalDurationSeconds: number;
  totalDistanceMeters: number;
  sets: ExerciseHistorySet[];
}

export interface OverloadRecommendation {
  exerciseId: string;
  action: "increase_weight" | "increase_reps" | "hold" | "deload" | "ease_in";
  readinessScore: number;
  restDaysExercise: number | null;
  primaryMuscleName: string | null;
  primaryMuscleRecoveryPct: number;
  lastWeightKg: number | null;
  lastReps: number | null;
  lastRpe: number | null;
  suggestedWeightKg: number | null;
  suggestedReps: number | null;
  headline: string;
  reason: string;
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
  updateExercise: (payload: UpdateExercisePayload) =>
    invoke<Exercise>("exercise_update", { payload }),
  archiveExercise: (exerciseId: string) =>
    invoke<void>("exercise_archive", { exerciseId }),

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
  duplicateRoutine: (routineId: string) =>
    invoke<RoutineDetail>("routine_duplicate", { routineId }),
  deleteRoutine: (id: string) => invoke<void>("routine_delete", { id }),

  // Workouts
  getWorkout: (workoutId: string) =>
    invoke<WorkoutDetail>("workout_get", { workoutId }),
  getActiveWorkout: () => invoke<WorkoutDetail | null>("workout_get_active"),
  startWorkout: (
    routineId?: string | null,
    title?: string | null,
    deload?: boolean,
  ) =>
    invoke<WorkoutDetail>("workout_start", {
      routineId: routineId ?? null,
      title: title ?? null,
      deload: deload ?? false,
    }),
  updateWorkoutMeta: (workoutId: string, title: string, notes: string | null) =>
    invoke<void>("workout_update_meta", { workoutId, title, notes }),
  addExerciseToWorkout: (workoutId: string, exerciseId: string) =>
    invoke<WorkoutDetail>("workout_add_exercise", { workoutId, exerciseId }),
  updateWorkoutExercise: (
    workoutId: string,
    workoutExerciseId: string,
    restSeconds: number | null,
    notes: string | null,
  ) =>
    invoke<WorkoutDetail>("workout_update_exercise", {
      workoutId,
      workoutExerciseId,
      restSeconds,
      notes,
    }),
  swapWorkoutExercise: (
    workoutId: string,
    workoutExerciseId: string,
    newExerciseId: string,
  ) =>
    invoke<WorkoutDetail>("workout_swap_exercise", {
      workoutId,
      workoutExerciseId,
      newExerciseId,
    }),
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
  reorderExercisesInWorkout: (
    workoutId: string,
    orderedExerciseIds: string[],
  ) =>
    invoke<WorkoutDetail>("workout_reorder_exercises", {
      workoutId,
      orderedExerciseIds,
    }),
  toggleSupersetInWorkout: (workoutId: string, workoutExerciseId: string) =>
    invoke<WorkoutDetail>("workout_toggle_superset", {
      workoutId,
      workoutExerciseId,
    }),
  addSetToWorkout: (workoutId: string, workoutExerciseId: string) =>
    invoke<WorkoutDetail>("workout_add_set", { workoutId, workoutExerciseId }),
  prependWarmupSets: (
    workoutId: string,
    workoutExerciseId: string,
    sets: { weightKg: number; reps: number }[],
  ) =>
    invoke<WorkoutDetail>("workout_prepend_warmup_sets", {
      workoutId,
      workoutExerciseId,
      sets,
    }),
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
  listWorkouts: (params?: {
    query?: string;
    prsOnly?: boolean;
    limit?: number;
    offset?: number;
  }) =>
    invoke<WorkoutHistoryPage>("workout_list", {
      query: params?.query?.trim() || null,
      prsOnly: params?.prsOnly ?? false,
      limit: params?.limit ?? 20,
      offset: params?.offset ?? 0,
    }),
  repeatWorkout: (sourceWorkoutId: string) =>
    invoke<WorkoutDetail>("workout_repeat", { sourceWorkoutId }),
  saveWorkoutAsRoutine: (workoutId: string, routineName?: string | null) =>
    invoke<string>("workout_save_as_routine", {
      workoutId,
      routineName: routineName ?? null,
    }),
  getExerciseHistory: (exerciseId: string, limit = 10) =>
    invoke<ExerciseSessionHistory[]>("workout_exercise_history", {
      exerciseId,
      limit,
    }),
  getWorkoutOverloadAdvice: (workoutId: string) =>
    invoke<OverloadRecommendation[]>("workout_overload_advice", { workoutId }),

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
  getLoggedExercises: () =>
    invoke<LoggedExerciseSummary[]>("analytics_logged_exercises"),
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
  getMuscleRecovery: () => invoke<MuscleRecovery[]>("analytics_muscle_recovery"),
  getCardioSummary: (days?: number | null) =>
    invoke<CardioAnalytics>("analytics_cardio_summary", { days: days ?? null }),
  getPeriodComparison: (days?: number | null) =>
    invoke<PeriodComparison>("analytics_period_comparison", { days: days ?? null }),
  getStrengthStandards: () =>
    invoke<StrengthStandards>("analytics_strength_standards"),
  getFatigueCheck: () => invoke<FatigueCheck>("analytics_fatigue_check"),

  // Measurements & Photos
  listMeasurementMetrics: () =>
    invoke<MeasurementMetric[]>("measurement_list_metrics"),
  createMeasurementMetric: (payload: {
    name: string;
    unitCategory: "weight" | "length" | "percentage" | "custom";
    customUnit: string | null;
  }) => invoke<MeasurementMetric>("measurement_create_metric", { payload }),
  deleteMeasurementMetric: (metricId: string) =>
    invoke<void>("measurement_delete_metric", { metricId }),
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
    thumbBase64?: string | null;
    mimeType: string;
    pose: "front" | "side" | "back" | "other";
    recordedAt: string | null;
    notes: string | null;
  }) => invoke<ProgressPhoto>("photo_save_base64", { payload }),
  listPhotos: () => invoke<ProgressPhoto[]>("photo_list"),
  getPhotoFull: (id: string) => invoke<string>("photo_get_full", { id }),
  deletePhoto: (id: string) => invoke<void>("photo_delete", { id }),

  // Portability & Backups
  createSqliteBackup: () => invoke<BackupFileInfo>("backup_create_sqlite"),
  restoreSqliteBackup: (backupName: string) =>
    invoke<string>("backup_restore_sqlite", { backupName }),
  listBackups: () => invoke<BackupFileInfo[]>("backup_list"),
  exportFullJson: (passphrase?: string | null) =>
    invoke<ExportJsonResult>("export_full_json", {
      passphrase: passphrase?.trim() ? passphrase.trim() : null,
    }),
  exportWorkoutsCsv: () => invoke<ExportCsvResult>("export_workouts_csv"),
  importFullJson: (jsonContent: string, passphrase?: string | null) =>
    invoke<ImportSummary>("import_full_json", {
      jsonContent,
      passphrase: passphrase?.trim() ? passphrase.trim() : null,
    }),
  importCsv: (
    format: "hevy" | "strong",
    csvContent: string,
    weightUnit?: "kg" | "lb" | null,
  ) =>
    invoke<ImportSummary>("import_csv", {
      format,
      csvContent,
      weightUnit: weightUnit ?? null,
    }),
  runDbIntegrityCheck: (repair = false) =>
    invoke<IntegrityReport>("db_integrity_check", { repair }),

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

  // Cloud Sync (Supabase)
  getSyncConfig: () => invoke<CloudSyncConfig>("sync_config_get"),
  saveSyncConfig: (config: CloudSyncConfig) =>
    invoke<CloudSyncConfig>("sync_config_save", { config }),
  clearSyncSession: () => invoke<CloudSyncConfig>("sync_config_clear_session"),
  getSyncSnapshot: () => invoke<LocalSyncSnapshot>("sync_get_snapshot"),
  applyRemoteSync: (payload: ApplyRemoteSyncPayload) =>
    invoke<ApplyRemoteSyncResult>("sync_apply_remote", { payload }),
  markSyncCompleted: (newServerCursor: string | null) =>
    invoke<string>("sync_mark_completed", { newServerCursor }),
  resetSyncCursor: () => invoke<void>("sync_reset_cursor"),
  readSyncPhotoBytes: (photoId: string) =>
    invoke<SyncPhotoBytes>("sync_read_photo_bytes", { photoId }),
  writeSyncPhotoBytes: (payload: {
    relPath: string;
    thumbRelPath: string;
    fullBase64: string | null;
    thumbBase64: string | null;
  }) => invoke<void>("sync_write_photo_bytes", { payload }),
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
  updatedAt?: string;
}

// ============================================================
// CLOUD SYNC (SUPABASE)
// ============================================================
export interface CloudSyncConfig {
  supabaseUrl: string;
  supabaseAnonKey: string;
  autoSync: boolean;
  deviceId: string;
  accessToken: string | null;
  refreshToken: string | null;
  expiresAt: number | null;
  userId: string | null;
  userEmail: string | null;
}

export interface SyncEntityRecord {
  entityType:
    | "exercise"
    | "exercise_override"
    | "routine_folder"
    | "routine"
    | "workout"
    | "measurement_metric"
    | "measurement"
    | "photo";
  entityId: string;
  payload: Record<string, unknown>;
  updatedAt: string;
  deletedAt: string | null;
}

export interface SyncProfilePayload {
  profileId: string;
  name: string;
  avatarColor: string;
  bio: string;
  trainingGoal: UserProfile["trainingGoal"];
  experienceLevel: UserProfile["experienceLevel"];
  weeklyTargetWorkouts: number;
  settings: AppSettings;
  updatedAt: string;
}

export interface LocalPhotoAsset {
  id: string;
  relPath: string;
  thumbRelPath: string;
  mimeType: string;
  sha256: string;
  hasFullFile: boolean;
  hasThumbFile: boolean;
}

export interface LocalSyncSnapshot {
  profile: SyncProfilePayload;
  lastServerCursor: string | null;
  lastSyncedAt: string | null;
  entities: SyncEntityRecord[];
  photoAssets: LocalPhotoAsset[];
}

export interface ApplyRemoteSyncPayload {
  remoteProfile: SyncProfilePayload | null;
  allRemoteProfiles?: SyncProfilePayload[];
  remoteEntities: SyncEntityRecord[];
  newServerCursor: string | null;
}

export interface ApplyRemoteSyncResult {
  appliedUpserts: number;
  appliedDeletes: number;
  skippedOlder: number;
  profileUpdated: boolean;
  missingPhotoIds: string[];
}

export interface SyncPhotoBytes {
  id: string;
  relPath: string;
  thumbRelPath: string;
  mimeType: string;
  fullBase64: string | null;
  thumbBase64: string | null;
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

export interface ExportCsvResult {
  savedPath: string;
  csvContent: string;
  workoutCount: number;
  rowCount: number;
}

export interface ImportSummary {
  workoutsImported: number;
  workoutsSkipped: number;
  setsImported: number;
  routinesImported: number;
  measurementsImported: number;
  customExercisesCreated: number;
}

export interface IntegrityReport {
  sqliteIntegrityOk: boolean;
  sqliteIntegrityDetails: string[];
  foreignKeyViolations: number;
  mismatchedWorkoutTotals: number;
  missingPhotoFiles: number;
  orphanedPhotoFiles: number;
  repairedWorkouts: number;
  recalculatedPrExercises: number;
  cleanedOrphanFiles: number;
  vacuumed: boolean;
  checkedAt: string;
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
  thumbDataUrl: string;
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

export interface MuscleRecovery {
  muscleId: string;
  muscleName: string;
  region: string;
  lastTrainedAt: string | null;
  hoursSinceTrained: number | null;
  recentSets72h: number;
  recoveryPct: number;
  status: "fresh" | "recovering" | "fatigued";
}

export interface CardioWeeklyPoint {
  weekStart: string;
  sessions: number;
  durationSeconds: number;
  distanceMeters: number;
}

export interface CardioSessionItem {
  workoutId: string;
  title: string;
  date: string;
  exerciseName: string;
  durationSeconds: number;
  distanceMeters: number;
  notes: string | null;
}

export interface CardioAnalytics {
  totalSessions: number;
  totalDurationSeconds: number;
  totalDistanceMeters: number;
  avgPaceSecPerKm: number | null;
  liftingSessions: number;
  cardioSessions: number;
  weekly: CardioWeeklyPoint[];
  recentSessions: CardioSessionItem[];
}

export interface PeriodMetrics {
  workouts: number;
  volumeKg: number;
  workingSets: number;
  durationSeconds: number;
  prCount: number;
}

export interface RadarMusclePoint {
  axis: string;
  currentSets: number;
  previousSets: number;
}

export interface PeriodComparison {
  periodDays: number;
  current: PeriodMetrics;
  previous: PeriodMetrics;
  radar: RadarMusclePoint[];
}

export interface StrengthLiftRating {
  exerciseId: string;
  exerciseName: string;
  category: "push" | "pull" | "squat" | "hinge";
  bestE1rmKg: number | null;
  bwRatio: number | null;
  tier: "untrained" | "novice" | "intermediate" | "advanced" | "elite" | "unrated";
  nextTier: string | null;
  nextTierKg: number | null;
  tierProgressPct: number;
}

export interface LiftSymmetryRatio {
  label: string;
  actualRatio: number;
  idealMin: number;
  idealMax: number;
  status: "balanced" | "low" | "high";
}

export interface StrengthStandards {
  bodyweightKg: number | null;
  overallScore: number;
  overallTier: string;
  lifts: StrengthLiftRating[];
  ratios: LiftSymmetryRatio[];
}

export interface FatigueCheck {
  consecutiveTrainingWeeks: number;
  avgRecentRpe: number | null;
  recentRpeSets: number;
  recentWeeklySets: number;
  needsDeload: boolean;
  level: "fresh" | "building" | "deload_recommended";
  reason: string;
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
  bestDurationSeconds: number;
  totalDurationSeconds: number;
  totalDistanceMeters: number;
}

export interface ExerciseProgress {
  exerciseId: string;
  exerciseType: ExerciseType;
  totalSessions: number;
  allTimeBestE1rmKg: number;
  allTimeMaxWeightKg: number;
  allTimeBestDurationSeconds: number;
  allTimeBestDistanceMeters: number;
  latestBodyweightKg: number | null;
  points: ExerciseProgressPoint[];
}

export interface LoggedExerciseSummary {
  exerciseId: string;
  exerciseName: string;
  sessionCount: number;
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
