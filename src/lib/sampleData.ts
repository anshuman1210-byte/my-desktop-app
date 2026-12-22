import type { AppSettings, SetType } from "./ipc";

export const DEMO_PROFILE_NAME = "Demo Athlete";

export interface SampleArchiveExercise {
  id: string;
  name: string;
  equipment: string;
  exerciseType: string;
  instructions: string | null;
  defaultRestSec: number | null;
  primaryMuscles: string[];
  secondaryMuscles: string[];
}

export interface SampleArchiveRoutineFolder {
  id: string;
  name: string;
  sortOrder: number;
}

export interface SampleArchiveRoutineSet {
  id: string;
  setIndex: number;
  setType: SetType;
  targetWeightKg: number | null;
  targetRepsMin: number | null;
  targetRepsMax: number | null;
  targetDurationS: number | null;
  targetDistanceM: number | null;
  targetRpe: number | null;
}

export interface SampleArchiveRoutineExercise {
  id: string;
  exerciseId: string;
  sortOrder: number;
  supersetId: string | null;
  restSeconds: number | null;
  notes: string | null;
  sets: SampleArchiveRoutineSet[];
}

export interface SampleArchiveRoutine {
  id: string;
  folderId: string | null;
  name: string;
  notes: string | null;
  sortOrder: number;
  exercises: SampleArchiveRoutineExercise[];
}

export interface SampleArchiveWorkoutSet {
  id: string;
  setIndex: number;
  setType: SetType;
  weightKg: number | null;
  reps: number | null;
  durationSeconds: number | null;
  distanceMeters: number | null;
  rpe: number | null;
  effectiveWeightKg: number | null;
  e1rmKg: number | null;
  setVolumeKg: number | null;
  isCompleted: boolean;
}

export interface SampleArchiveWorkoutExercise {
  id: string;
  exerciseId: string;
  sortOrder: number;
  supersetId: string | null;
  restSeconds: number | null;
  notes: string | null;
  sets: SampleArchiveWorkoutSet[];
}

export interface SampleArchiveWorkout {
  id: string;
  routineId: string | null;
  title: string;
  notes: string | null;
  startedAt: string;
  endedAt: string | null;
  durationSeconds: number | null;
  totalVolumeKg: number;
  totalWorkingSets: number;
  totalReps: number;
  exercises: SampleArchiveWorkoutExercise[];
}

export interface SampleArchiveMeasurement {
  id: string;
  metricId: string;
  valueCanonical: number;
  recordedAt: string;
  notes: string | null;
}

export interface SampleFullJsonArchive {
  schemaVersion: number;
  exportedAt: string;
  settings: AppSettings;
  customExercises: SampleArchiveExercise[];
  customMeasurementMetrics: unknown[];
  routineFolders: SampleArchiveRoutineFolder[];
  routines: SampleArchiveRoutine[];
  workouts: SampleArchiveWorkout[];
  measurements: SampleArchiveMeasurement[];
}

export const DEMO_ROUTINE_IDS = {
  push: "demo-rt-push",
  pull: "demo-rt-pull",
  legs: "demo-rt-legs",
  cardio: "demo-rt-cardio",
} as const;

export const DEMO_WEEKLY_SCHEDULE: Record<string, string[]> = {
  "0": [DEMO_ROUTINE_IDS.cardio],
  "1": [DEMO_ROUTINE_IDS.push],
  "2": [DEMO_ROUTINE_IDS.pull],
  "3": [DEMO_ROUTINE_IDS.cardio],
  "4": [DEMO_ROUTINE_IDS.legs],
  "5": [DEMO_ROUTINE_IDS.push],
  "6": [DEMO_ROUTINE_IDS.pull],
};

export const DEMO_PINNED_NOTES: Record<string, string> = {
  "ex-barbell-bench-press": "Retract scapulae, 1s pause on chest, drive heels into floor.",
  "ex-barbell-back-squat": "Brace 360° before descent, knees track over toes, hit parallel.",
  "ex-conventional-deadlift": "Pull slack out of the bar before breaking the floor.",
  "ex-pull-up": "Full dead-hang at bottom, chin clears bar without kipping.",
};

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function roundPlate(n: number, step = 2.5): number {
  return round2(Math.round(n / step) * step);
}

function epleyE1rm(weightKg: number, reps: number): number {
  if (reps <= 1) return round2(weightKg);
  return round2(weightKg * (1 + reps / 30));
}

function isoOffsetDays(now: Date, daysAgo: number, hourUtc: number, minuteUtc = 0): string {
  const d = new Date(now.getTime());
  d.setUTCDate(d.getUTCDate() - daysAgo);
  d.setUTCHours(hourUtc, minuteUtc, 0, 0);
  return d.toISOString();
}

interface RawSetSpec {
  setType: SetType;
  weightKg?: number | null;
  reps?: number | null;
  durationSeconds?: number | null;
  distanceMeters?: number | null;
  rpe?: number | null;
  bodyweightKg?: number;
}

function buildWorkoutExercise(
  workoutId: string,
  exIdx: number,
  exerciseId: string,
  specs: RawSetSpec[],
  opts?: { supersetId?: string | null; restSeconds?: number | null; notes?: string | null },
): SampleArchiveWorkoutExercise {
  const weId = `${workoutId}-we-${exIdx}`;
  const sets: SampleArchiveWorkoutSet[] = specs.map((s, setIdx) => {
    const weightKg = s.weightKg ?? null;
    const reps = s.reps ?? null;
    const durationSeconds = s.durationSeconds ?? null;
    const distanceMeters = s.distanceMeters ?? null;
    const rpe = s.rpe ?? null;

    let effectiveWeightKg: number | null = null;
    if (s.bodyweightKg != null) {
      effectiveWeightKg = round2(s.bodyweightKg + (weightKg ?? 0));
    } else if (weightKg != null) {
      effectiveWeightKg = round2(weightKg);
    }

    const e1rmKg =
      effectiveWeightKg != null && effectiveWeightKg > 0 && reps != null && reps > 0
        ? epleyE1rm(effectiveWeightKg, reps)
        : null;

    const setVolumeKg =
      effectiveWeightKg != null && reps != null && reps > 0
        ? round2(effectiveWeightKg * reps)
        : null;

    return {
      id: `${weId}-s-${setIdx}`,
      setIndex: setIdx,
      setType: s.setType,
      weightKg,
      reps,
      durationSeconds,
      distanceMeters,
      rpe,
      effectiveWeightKg,
      e1rmKg,
      setVolumeKg,
      isCompleted: true,
    };
  });

  return {
    id: weId,
    exerciseId,
    sortOrder: exIdx,
    supersetId: opts?.supersetId ?? null,
    restSeconds: opts?.restSeconds ?? 90,
    notes: opts?.notes ?? null,
    sets,
  };
}

function finalizeWorkout(
  id: string,
  routineId: string | null,
  title: string,
  notes: string | null,
  startedAt: string,
  durationSeconds: number,
  exercises: SampleArchiveWorkoutExercise[],
): SampleArchiveWorkout {
  const endedAt = new Date(new Date(startedAt).getTime() + durationSeconds * 1000).toISOString();
  let totalVolumeKg = 0;
  let totalWorkingSets = 0;
  let totalReps = 0;

  for (const ex of exercises) {
    for (const s of ex.sets) {
      if (!s.isCompleted || s.setType === "warmup") continue;
      totalWorkingSets += 1;
      if (s.reps != null) totalReps += s.reps;
      if (s.setVolumeKg != null) totalVolumeKg += s.setVolumeKg;
    }
  }

  return {
    id,
    routineId,
    title,
    notes,
    startedAt,
    endedAt,
    durationSeconds,
    totalVolumeKg: round2(totalVolumeKg),
    totalWorkingSets,
    totalReps,
    exercises,
  };
}

function buildDemoRoutines(): {
  folders: SampleArchiveRoutineFolder[];
  routines: SampleArchiveRoutine[];
} {
  const folderId = "demo-folder-ppl";
  const folders: SampleArchiveRoutineFolder[] = [
    { id: folderId, name: "Demo PPL + Cardio", sortOrder: 0 },
  ];

  const makeSets = (
    prefix: string,
    items: {
      setType?: SetType;
      weight?: number | null;
      min?: number | null;
      max?: number | null;
      dur?: number | null;
      dist?: number | null;
      rpe?: number | null;
    }[],
  ): SampleArchiveRoutineSet[] =>
    items.map((item, idx) => ({
      id: `${prefix}-s-${idx}`,
      setIndex: idx,
      setType: item.setType ?? "normal",
      targetWeightKg: item.weight ?? null,
      targetRepsMin: item.min ?? null,
      targetRepsMax: item.max ?? null,
      targetDurationS: item.dur ?? null,
      targetDistanceM: item.dist ?? null,
      targetRpe: item.rpe ?? null,
    }));

  const routines: SampleArchiveRoutine[] = [
    {
      id: DEMO_ROUTINE_IDS.push,
      folderId,
      name: "Push Day (Hypertrophy)",
      notes: "Chest, front/side delts, and triceps with progressive double-progression.",
      sortOrder: 0,
      exercises: [
        {
          id: "demo-rt-push-ex-0",
          exerciseId: "ex-barbell-bench-press",
          sortOrder: 0,
          supersetId: null,
          restSeconds: 150,
          notes: "Controlled eccentric, explode off chest",
          sets: makeSets("demo-rt-push-ex-0", [
            { setType: "warmup", weight: 50, min: 8, max: 8 },
            { weight: 85, min: 6, max: 8, rpe: 8 },
            { weight: 85, min: 6, max: 8, rpe: 8.5 },
            { weight: 87.5, min: 6, max: 8, rpe: 9 },
          ]),
        },
        {
          id: "demo-rt-push-ex-1",
          exerciseId: "ex-overhead-press-barbell",
          sortOrder: 1,
          supersetId: null,
          restSeconds: 150,
          notes: null,
          sets: makeSets("demo-rt-push-ex-1", [
            { weight: 52.5, min: 6, max: 8, rpe: 8 },
            { weight: 52.5, min: 6, max: 8, rpe: 8.5 },
            { weight: 55, min: 5, max: 7, rpe: 9 },
          ]),
        },
        {
          id: "demo-rt-push-ex-2",
          exerciseId: "ex-incline-dumbbell-press",
          sortOrder: 2,
          supersetId: null,
          restSeconds: 90,
          notes: "30° bench incline",
          sets: makeSets("demo-rt-push-ex-2", [
            { weight: 30, min: 8, max: 12, rpe: 8 },
            { weight: 30, min: 8, max: 12, rpe: 8.5 },
            { weight: 30, min: 8, max: 12, rpe: 9 },
          ]),
        },
        {
          id: "demo-rt-push-ex-3",
          exerciseId: "ex-db-lateral-raise",
          sortOrder: 3,
          supersetId: "ss-push-1",
          restSeconds: 60,
          notes: "Superset with rope pushdowns",
          sets: makeSets("demo-rt-push-ex-3", [
            { weight: 12.5, min: 12, max: 15, rpe: 8.5 },
            { weight: 12.5, min: 12, max: 15, rpe: 9 },
            { weight: 12.5, min: 12, max: 15, rpe: 9 },
          ]),
        },
        {
          id: "demo-rt-push-ex-4",
          exerciseId: "ex-tricep-pushdown-rope",
          sortOrder: 4,
          supersetId: "ss-push-1",
          restSeconds: 60,
          notes: "Split the rope at lockout",
          sets: makeSets("demo-rt-push-ex-4", [
            { weight: 27.5, min: 10, max: 14, rpe: 8.5 },
            { weight: 27.5, min: 10, max: 14, rpe: 9 },
            { setType: "dropset", weight: 20, min: 12, max: 15, rpe: 9.5 },
          ]),
        },
      ],
    },
    {
      id: DEMO_ROUTINE_IDS.pull,
      folderId,
      name: "Pull Day (Strength)",
      notes: "Back thickness, vertical pull, rear delts, and biceps.",
      sortOrder: 1,
      exercises: [
        {
          id: "demo-rt-pull-ex-0",
          exerciseId: "ex-barbell-bent-over-row",
          sortOrder: 0,
          supersetId: null,
          restSeconds: 120,
          notes: "Pull to lower sternum",
          sets: makeSets("demo-rt-pull-ex-0", [
            { setType: "warmup", weight: 50, min: 8, max: 8 },
            { weight: 80, min: 6, max: 8, rpe: 8 },
            { weight: 80, min: 6, max: 8, rpe: 8.5 },
            { weight: 82.5, min: 6, max: 8, rpe: 9 },
          ]),
        },
        {
          id: "demo-rt-pull-ex-1",
          exerciseId: "ex-pull-up",
          sortOrder: 1,
          supersetId: null,
          restSeconds: 120,
          notes: "Weighted dip belt",
          sets: makeSets("demo-rt-pull-ex-1", [
            { weight: 10, min: 6, max: 8, rpe: 8 },
            { weight: 10, min: 6, max: 8, rpe: 8.5 },
            { weight: 12.5, min: 6, max: 8, rpe: 9 },
          ]),
        },
        {
          id: "demo-rt-pull-ex-2",
          exerciseId: "ex-lat-pulldown",
          sortOrder: 2,
          supersetId: null,
          restSeconds: 90,
          notes: null,
          sets: makeSets("demo-rt-pull-ex-2", [
            { weight: 65, min: 10, max: 12, rpe: 8 },
            { weight: 65, min: 10, max: 12, rpe: 8.5 },
            { weight: 65, min: 10, max: 12, rpe: 9 },
          ]),
        },
        {
          id: "demo-rt-pull-ex-3",
          exerciseId: "ex-face-pull",
          sortOrder: 3,
          supersetId: "ss-pull-1",
          restSeconds: 60,
          notes: "External rotation at peak",
          sets: makeSets("demo-rt-pull-ex-3", [
            { weight: 22.5, min: 15, max: 18, rpe: 8 },
            { weight: 22.5, min: 15, max: 18, rpe: 8.5 },
            { weight: 22.5, min: 15, max: 18, rpe: 9 },
          ]),
        },
        {
          id: "demo-rt-pull-ex-4",
          exerciseId: "ex-ez-bar-preacher-curl",
          sortOrder: 4,
          supersetId: "ss-pull-1",
          restSeconds: 60,
          notes: null,
          sets: makeSets("demo-rt-pull-ex-4", [
            { weight: 32.5, min: 10, max: 12, rpe: 8.5 },
            { weight: 32.5, min: 10, max: 12, rpe: 9 },
            { weight: 32.5, min: 10, max: 12, rpe: 9 },
          ]),
        },
      ],
    },
    {
      id: DEMO_ROUTINE_IDS.legs,
      folderId,
      name: "Legs & Core",
      notes: "Squat, hinge, quads/hamstrings, calves, and weighted core.",
      sortOrder: 2,
      exercises: [
        {
          id: "demo-rt-legs-ex-0",
          exerciseId: "ex-barbell-back-squat",
          sortOrder: 0,
          supersetId: null,
          restSeconds: 180,
          notes: "2s controlled eccentric",
          sets: makeSets("demo-rt-legs-ex-0", [
            { setType: "warmup", weight: 60, min: 6, max: 6 },
            { weight: 110, min: 5, max: 6, rpe: 8 },
            { weight: 112.5, min: 5, max: 6, rpe: 8.5 },
            { weight: 115, min: 5, max: 6, rpe: 9 },
          ]),
        },
        {
          id: "demo-rt-legs-ex-1",
          exerciseId: "ex-conventional-deadlift",
          sortOrder: 1,
          supersetId: null,
          restSeconds: 180,
          notes: "Top strength sets",
          sets: makeSets("demo-rt-legs-ex-1", [
            { setType: "warmup", weight: 90, min: 5, max: 5 },
            { weight: 137.5, min: 5, max: 5, rpe: 8 },
            { weight: 142.5, min: 5, max: 5, rpe: 8.5 },
          ]),
        },
        {
          id: "demo-rt-legs-ex-2",
          exerciseId: "ex-romanian-deadlift-barbell",
          sortOrder: 2,
          supersetId: null,
          restSeconds: 120,
          notes: null,
          sets: makeSets("demo-rt-legs-ex-2", [
            { weight: 92.5, min: 8, max: 10, rpe: 8 },
            { weight: 92.5, min: 8, max: 10, rpe: 8.5 },
            { weight: 95, min: 8, max: 10, rpe: 9 },
          ]),
        },
        {
          id: "demo-rt-legs-ex-3",
          exerciseId: "ex-lying-leg-curl",
          sortOrder: 3,
          supersetId: "ss-legs-1",
          restSeconds: 75,
          notes: null,
          sets: makeSets("demo-rt-legs-ex-3", [
            { weight: 47.5, min: 10, max: 12, rpe: 8.5 },
            { weight: 47.5, min: 10, max: 12, rpe: 9 },
            { weight: 47.5, min: 10, max: 12, rpe: 9 },
          ]),
        },
        {
          id: "demo-rt-legs-ex-4",
          exerciseId: "ex-standing-calf-raise",
          sortOrder: 4,
          supersetId: "ss-legs-1",
          restSeconds: 60,
          notes: "Pause 1s at bottom stretch",
          sets: makeSets("demo-rt-legs-ex-4", [
            { weight: 75, min: 12, max: 15, rpe: 8.5 },
            { weight: 75, min: 12, max: 15, rpe: 9 },
            { weight: 75, min: 12, max: 15, rpe: 9 },
          ]),
        },
        {
          id: "demo-rt-legs-ex-5",
          exerciseId: "ex-plank",
          sortOrder: 5,
          supersetId: null,
          restSeconds: 60,
          notes: null,
          sets: makeSets("demo-rt-legs-ex-5", [
            { dur: 75, rpe: 8 },
            { dur: 75, rpe: 8.5 },
          ]),
        },
      ],
    },
    {
      id: DEMO_ROUTINE_IDS.cardio,
      folderId,
      name: "Zone 2 Run + Erg",
      notes: "Aerobic base conditioning + steady-state rowing.",
      sortOrder: 3,
      exercises: [
        {
          id: "demo-rt-cardio-ex-0",
          exerciseId: "ex-treadmill-run",
          sortOrder: 0,
          supersetId: null,
          restSeconds: 60,
          notes: "Keep HR in Zone 2 (138-148 bpm)",
          sets: makeSets("demo-rt-cardio-ex-0", [{ dur: 1500, dist: 5000 }]),
        },
        {
          id: "demo-rt-cardio-ex-1",
          exerciseId: "ex-rowing-machine",
          sortOrder: 1,
          supersetId: null,
          restSeconds: 60,
          notes: "22 spm steady cadence",
          sets: makeSets("demo-rt-cardio-ex-1", [{ dur: 510, dist: 2000 }]),
        },
      ],
    },
  ];

  return { folders, routines };
}

function buildDemoWorkouts(now: Date): SampleArchiveWorkout[] {
  const workouts: SampleArchiveWorkout[] = [];

  // 8 consecutive weeks (w = 0 is 7 weeks ago, w = 7 is the current week)
  // Offsets are chosen so every week has 4 sessions (Push, Pull, Legs, Cardio)
  // and the most recent sessions land 4d, 2d, 1d ago to showcase recovery pills cleanly.
  const totalWeeks = 8;

  for (let w = 0; w < totalWeeks; w++) {
    const weeksBack = totalWeeks - 1 - w; // 7 down to 0
    const baseDays = weeksBack * 7;
    const bw = round2(78.6 - w * 0.32);

    // Progressive overload increments across the 8-week block
    const benchW = roundPlate(72.5 + w * 2.5);
    const ohpW = roundPlate(42.5 + w * 1.75);
    const incDbW = roundPlate(24 + w * 1.0, 2);
    const latRaiseW = roundPlate(10 + Math.floor(w / 2) * 1.25, 1.25);
    const pushdownW = roundPlate(22.5 + w * 1.0, 2.5);

    const rowW = roundPlate(67.5 + w * 2.25);
    const pullupAddW = roundPlate(w * 2.0, 2.5);
    const pulldownW = roundPlate(55 + w * 1.5, 2.5);
    const facePullW = roundPlate(17.5 + Math.floor(w / 2) * 2.5, 2.5);
    const curlW = roundPlate(27.5 + Math.floor(w / 2) * 2.5, 2.5);

    const squatW = roundPlate(92.5 + w * 3.25);
    const deadliftW = roundPlate(115 + w * 4.0);
    const rdlW = roundPlate(75 + w * 2.75);
    const legCurlW = roundPlate(40 + Math.floor(w / 2) * 2.5, 2.5);
    const calfW = roundPlate(60 + w * 2.5, 2.5);

    // 1) Legs & Core (4 days ago in latest week -> Fresh recovery!)
    const legsDaysAgo = baseDays + 4;
    const legsId = `demo-wk-${w}-legs`;
    const legsExercises: SampleArchiveWorkoutExercise[] = [
      buildWorkoutExercise(
        legsId,
        0,
        "ex-barbell-back-squat",
        [
          { setType: "warmup", weightKg: 60, reps: 6 },
          { setType: "normal", weightKg: roundPlate(squatW - 2.5), reps: 6, rpe: 8 },
          { setType: "normal", weightKg: squatW, reps: 6, rpe: 8.5 },
          { setType: "normal", weightKg: squatW, reps: 5 + (w % 2), rpe: 9 },
        ],
        { restSeconds: 180, notes: w === totalWeeks - 1 ? "New 6RM PR — crisp depth!" : null },
      ),
      buildWorkoutExercise(
        legsId,
        1,
        "ex-conventional-deadlift",
        [
          { setType: "warmup", weightKg: 85, reps: 5 },
          { setType: "normal", weightKg: roundPlate(deadliftW - 5), reps: 5, rpe: 8 },
          { setType: "normal", weightKg: deadliftW, reps: 5, rpe: 8.5 },
        ],
        { restSeconds: 180 },
      ),
      buildWorkoutExercise(
        legsId,
        2,
        "ex-romanian-deadlift-barbell",
        [
          { setType: "normal", weightKg: rdlW, reps: 10, rpe: 8 },
          { setType: "normal", weightKg: rdlW, reps: 10, rpe: 8.5 },
          { setType: "normal", weightKg: rdlW, reps: 9, rpe: 9 },
        ],
        { restSeconds: 120 },
      ),
      buildWorkoutExercise(
        legsId,
        3,
        "ex-lying-leg-curl",
        [
          { setType: "normal", weightKg: legCurlW, reps: 12, rpe: 8.5 },
          { setType: "normal", weightKg: legCurlW, reps: 11, rpe: 9 },
          { setType: "normal", weightKg: legCurlW, reps: 10, rpe: 9 },
        ],
        { supersetId: "ss-legs-1", restSeconds: 75 },
      ),
      buildWorkoutExercise(
        legsId,
        4,
        "ex-standing-calf-raise",
        [
          { setType: "normal", weightKg: calfW, reps: 14, rpe: 8.5 },
          { setType: "normal", weightKg: calfW, reps: 14, rpe: 9 },
          { setType: "normal", weightKg: calfW, reps: 13, rpe: 9 },
        ],
        { supersetId: "ss-legs-1", restSeconds: 60 },
      ),
      buildWorkoutExercise(
        legsId,
        5,
        "ex-plank",
        [
          { setType: "normal", durationSeconds: 60 + w * 5, rpe: 8 },
          { setType: "normal", durationSeconds: 60 + w * 5, rpe: 8.5 },
        ],
        { restSeconds: 60 },
      ),
    ];
    workouts.push(
      finalizeWorkout(
        legsId,
        DEMO_ROUTINE_IDS.legs,
        "Legs & Core",
        w === totalWeeks - 1
          ? "Strong lower-body session — hip drive felt locked in."
          : `Week ${w + 1} progression block.`,
        isoOffsetDays(now, legsDaysAgo, 7, 15),
        3420 + w * 45,
        legsExercises,
      ),
    );

    // 2) Zone 2 Run + Erg (3 days ago in latest week)
    const cardioDaysAgo = baseDays + 3;
    const cardioId = `demo-wk-${w}-cardio`;
    const runSec = Math.max(1410, 1650 - w * 28); // 27:30 -> 24:14 for 5K
    const rowSec = Math.max(465, 520 - w * 7); // 8:40 -> 7:51 for 2000m
    const cardioExercises: SampleArchiveWorkoutExercise[] = [
      buildWorkoutExercise(
        cardioId,
        0,
        "ex-treadmill-run",
        [{ setType: "normal", durationSeconds: runSec, distanceMeters: 5000 }],
        { restSeconds: 60, notes: "Steady aerobic pace" },
      ),
      buildWorkoutExercise(
        cardioId,
        1,
        "ex-rowing-machine",
        [{ setType: "normal", durationSeconds: rowSec, distanceMeters: 2000 }],
        { restSeconds: 60, notes: "Negative split last 500m" },
      ),
    ];
    workouts.push(
      finalizeWorkout(
        cardioId,
        DEMO_ROUTINE_IDS.cardio,
        "Zone 2 Run + Erg",
        w === totalWeeks - 1 ? "Fastest 5K pace of the block!" : "Aerobic base maintenance.",
        isoOffsetDays(now, cardioDaysAgo, 17, 30),
        runSec + rowSec + 240,
        cardioExercises,
      ),
    );

    // 3) Pull Day (Strength) (2 days ago in latest week -> Recovering!)
    const pullDaysAgo = baseDays + 2;
    const pullId = `demo-wk-${w}-pull`;
    const pullExercises: SampleArchiveWorkoutExercise[] = [
      buildWorkoutExercise(
        pullId,
        0,
        "ex-barbell-bent-over-row",
        [
          { setType: "warmup", weightKg: 45, reps: 8 },
          { setType: "normal", weightKg: roundPlate(rowW - 2.5), reps: 8, rpe: 8 },
          { setType: "normal", weightKg: rowW, reps: 8, rpe: 8.5 },
          { setType: "normal", weightKg: rowW, reps: 7 + (w % 2), rpe: 9 },
        ],
        { restSeconds: 120 },
      ),
      buildWorkoutExercise(
        pullId,
        1,
        "ex-pull-up",
        [
          { setType: "normal", weightKg: pullupAddW, reps: 8, rpe: 8, bodyweightKg: bw },
          { setType: "normal", weightKg: pullupAddW, reps: 8, rpe: 8.5, bodyweightKg: bw },
          { setType: "normal", weightKg: pullupAddW, reps: 7, rpe: 9, bodyweightKg: bw },
        ],
        { restSeconds: 120, notes: pullupAddW > 0 ? `+${pullupAddW} kg belt` : "Bodyweight strict" },
      ),
      buildWorkoutExercise(
        pullId,
        2,
        "ex-lat-pulldown",
        [
          { setType: "normal", weightKg: pulldownW, reps: 11, rpe: 8 },
          { setType: "normal", weightKg: pulldownW, reps: 11, rpe: 8.5 },
          { setType: "normal", weightKg: pulldownW, reps: 10, rpe: 9 },
        ],
        { restSeconds: 90 },
      ),
      buildWorkoutExercise(
        pullId,
        3,
        "ex-face-pull",
        [
          { setType: "normal", weightKg: facePullW, reps: 16, rpe: 8 },
          { setType: "normal", weightKg: facePullW, reps: 16, rpe: 8.5 },
          { setType: "normal", weightKg: facePullW, reps: 15, rpe: 9 },
        ],
        { supersetId: "ss-pull-1", restSeconds: 60 },
      ),
      buildWorkoutExercise(
        pullId,
        4,
        "ex-ez-bar-preacher-curl",
        [
          { setType: "normal", weightKg: curlW, reps: 11, rpe: 8.5 },
          { setType: "normal", weightKg: curlW, reps: 10, rpe: 9 },
          { setType: "normal", weightKg: curlW, reps: 10, rpe: 9 },
        ],
        { supersetId: "ss-pull-1", restSeconds: 60 },
      ),
    ];
    workouts.push(
      finalizeWorkout(
        pullId,
        DEMO_ROUTINE_IDS.pull,
        "Pull Day (Strength)",
        w === totalWeeks - 1 ? "Great lat pump — weighted pull-ups feeling light." : null,
        isoOffsetDays(now, pullDaysAgo, 8, 0),
        3180 + w * 30,
        pullExercises,
      ),
    );

    // 4) Push Day (Hypertrophy) (1 day ago in latest week -> Fatigued/Recovering!)
    const pushDaysAgo = baseDays + 1;
    const pushId = `demo-wk-${w}-push`;
    const pushExercises: SampleArchiveWorkoutExercise[] = [
      buildWorkoutExercise(
        pushId,
        0,
        "ex-barbell-bench-press",
        [
          { setType: "warmup", weightKg: 50, reps: 8 },
          { setType: "normal", weightKg: roundPlate(benchW - 2.5), reps: 8, rpe: 8 },
          { setType: "normal", weightKg: benchW, reps: 8, rpe: 8.5 },
          { setType: "normal", weightKg: benchW, reps: 7 + (w % 2), rpe: 9 },
        ],
        { restSeconds: 150, notes: w === totalWeeks - 1 ? "Hit top target reps — ready to add 2.5 kg!" : null },
      ),
      buildWorkoutExercise(
        pushId,
        1,
        "ex-overhead-press-barbell",
        [
          { setType: "normal", weightKg: ohpW, reps: 7, rpe: 8 },
          { setType: "normal", weightKg: ohpW, reps: 7, rpe: 8.5 },
          { setType: "normal", weightKg: ohpW, reps: 6, rpe: 9 },
        ],
        { restSeconds: 150 },
      ),
      buildWorkoutExercise(
        pushId,
        2,
        "ex-incline-dumbbell-press",
        [
          { setType: "normal", weightKg: incDbW, reps: 10, rpe: 8 },
          { setType: "normal", weightKg: incDbW, reps: 10, rpe: 8.5 },
          { setType: "normal", weightKg: incDbW, reps: 9, rpe: 9 },
        ],
        { restSeconds: 90 },
      ),
      buildWorkoutExercise(
        pushId,
        3,
        "ex-db-lateral-raise",
        [
          { setType: "normal", weightKg: latRaiseW, reps: 14, rpe: 8.5 },
          { setType: "normal", weightKg: latRaiseW, reps: 14, rpe: 9 },
          { setType: "normal", weightKg: latRaiseW, reps: 13, rpe: 9 },
        ],
        { supersetId: "ss-push-1", restSeconds: 60 },
      ),
      buildWorkoutExercise(
        pushId,
        4,
        "ex-tricep-pushdown-rope",
        [
          { setType: "normal", weightKg: pushdownW, reps: 12, rpe: 8.5 },
          { setType: "normal", weightKg: pushdownW, reps: 12, rpe: 9 },
          { setType: "dropset", weightKg: roundPlate(pushdownW - 7.5, 2.5), reps: 14, rpe: 9.5 },
        ],
        { supersetId: "ss-push-1", restSeconds: 60 },
      ),
    ];
    workouts.push(
      finalizeWorkout(
        pushId,
        DEMO_ROUTINE_IDS.push,
        "Push Day (Hypertrophy)",
        w === totalWeeks - 1
          ? "Bar speed stayed snappy on bench. Ready for progressive overload next week."
          : null,
        isoOffsetDays(now, pushDaysAgo, 7, 45),
        3300 + w * 40,
        pushExercises,
      ),
    );
  }

  return workouts;
}

function buildDemoMeasurements(now: Date): SampleArchiveMeasurement[] {
  const measurements: SampleArchiveMeasurement[] = [];

  // 24 bodyweight check-ins over 56 days (every ~2-3 days) for a smooth EMA-7 curve
  const bwFluctuations = [0.2, -0.1, 0.3, -0.2, 0.1, -0.3, 0.2, 0.0];
  for (let i = 0; i < 24; i++) {
    const daysAgo = Math.round(((23 - i) * 55) / 23);
    const linearBw = 78.6 - (i / 23) * 2.4;
    const val = round2(linearBw + bwFluctuations[i % bwFluctuations.length]);
    measurements.push({
      id: `demo-m-bw-${i}`,
      metricId: "body_weight",
      valueCanonical: val,
      recordedAt: isoOffsetDays(now, daysAgo, 6, 30),
      notes: i === 23 ? "Morning fasted weigh-in" : null,
    });
  }

  // Weekly circumference & body composition checkpoints (8 weeks)
  const weeklyMetrics: {
    metricId: string;
    start: number;
    end: number;
  }[] = [
    { metricId: "body_fat_pct", start: 17.8, end: 15.6 },
    { metricId: "waist", start: 84.8, end: 81.2 },
    { metricId: "chest", start: 101.2, end: 102.9 },
    { metricId: "shoulders", start: 121.0, end: 122.8 },
    { metricId: "bicep_right", start: 36.1, end: 37.2 },
    { metricId: "bicep_left", start: 35.9, end: 37.0 },
    { metricId: "thigh_right", start: 57.6, end: 58.9 },
  ];

  for (const m of weeklyMetrics) {
    for (let w = 0; w < 8; w++) {
      const daysAgo = (7 - w) * 7 + 1;
      const t = w / 7;
      const val = round2(m.start + (m.end - m.start) * t);
      measurements.push({
        id: `demo-m-${m.metricId}-${w}`,
        metricId: m.metricId,
        valueCanonical: val,
        recordedAt: isoOffsetDays(now, daysAgo, 6, 45),
        notes: w === 7 ? "End-of-block check-in" : null,
      });
    }
  }

  return measurements;
}

export function buildSampleArchive(
  baseSettings: AppSettings,
  now: Date = new Date(),
): SampleFullJsonArchive {
  const { folders, routines } = buildDemoRoutines();
  const workouts = buildDemoWorkouts(now);
  const measurements = buildDemoMeasurements(now);

  const demoSettings: AppSettings = {
    ...baseSettings,
    weeklySchedule: { ...DEMO_WEEKLY_SCHEDULE },
    pinnedExerciseNotes: { ...DEMO_PINNED_NOTES },
  };

  return {
    schemaVersion: 1,
    exportedAt: now.toISOString(),
    settings: demoSettings,
    customExercises: [],
    customMeasurementMetrics: [],
    routineFolders: folders,
    routines,
    workouts,
    measurements,
  };
}
