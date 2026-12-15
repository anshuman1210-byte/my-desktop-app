import type { SaveRoutinePayload } from "./ipc";

export interface ProgramRoutineTemplate {
  name: string;
  notes: string;
  /** Default JS weekday indices (0=Sun, 1=Mon, ..., 6=Sat) */
  defaultDays: number[];
  exercises: {
    exerciseId: string;
    sets: number;
    repsMin: number;
    repsMax: number;
    restSeconds: number;
  }[];
}

export interface ProgramTemplate {
  id: string;
  name: string;
  folderName: string;
  tag: string;
  daysPerWeek: string;
  description: string;
  routines: ProgramRoutineTemplate[];
}

export const WEEKDAYS: { dayIndex: number; short: string; letter: string }[] = [
  { dayIndex: 1, short: "Mon", letter: "M" },
  { dayIndex: 2, short: "Tue", letter: "T" },
  { dayIndex: 3, short: "Wed", letter: "W" },
  { dayIndex: 4, short: "Thu", letter: "T" },
  { dayIndex: 5, short: "Fri", letter: "F" },
  { dayIndex: 6, short: "Sat", letter: "S" },
  { dayIndex: 0, short: "Sun", letter: "S" },
];

export const PROGRAM_TEMPLATES: ProgramTemplate[] = [
  {
    id: "ppl",
    name: "Push / Pull / Legs",
    folderName: "Push Pull Legs",
    tag: "Hypertrophy",
    daysPerWeek: "3–6 days/wk",
    description:
      "Classic high-frequency hypertrophy split separating pushing, pulling, and lower-body patterns.",
    routines: [
      {
        name: "Push Day",
        notes: "Chest, front/side delts, and triceps.",
        defaultDays: [1, 4],
        exercises: [
          { exerciseId: "ex-barbell-bench-press", sets: 4, repsMin: 6, repsMax: 8, restSeconds: 150 },
          { exerciseId: "ex-incline-dumbbell-press", sets: 3, repsMin: 8, repsMax: 12, restSeconds: 120 },
          { exerciseId: "ex-seated-db-shoulder-press", sets: 3, repsMin: 8, repsMax: 10, restSeconds: 120 },
          { exerciseId: "ex-db-lateral-raise", sets: 4, repsMin: 12, repsMax: 15, restSeconds: 60 },
          { exerciseId: "ex-tricep-pushdown-rope", sets: 3, repsMin: 10, repsMax: 14, restSeconds: 60 },
        ],
      },
      {
        name: "Pull Day",
        notes: "Lats, upper back, rear delts, and biceps.",
        defaultDays: [2, 5],
        exercises: [
          { exerciseId: "ex-lat-pulldown", sets: 4, repsMin: 8, repsMax: 12, restSeconds: 90 },
          { exerciseId: "ex-barbell-bent-over-row", sets: 4, repsMin: 6, repsMax: 10, restSeconds: 120 },
          { exerciseId: "ex-seated-cable-row", sets: 3, repsMin: 10, repsMax: 12, restSeconds: 90 },
          { exerciseId: "ex-face-pull", sets: 3, repsMin: 12, repsMax: 15, restSeconds: 60 },
          { exerciseId: "ex-hammer-curl", sets: 3, repsMin: 10, repsMax: 12, restSeconds: 60 },
        ],
      },
      {
        name: "Legs Day",
        notes: "Quads, hamstrings, glutes, and calves.",
        defaultDays: [3, 6],
        exercises: [
          { exerciseId: "ex-barbell-back-squat", sets: 4, repsMin: 6, repsMax: 8, restSeconds: 180 },
          { exerciseId: "ex-romanian-deadlift-barbell", sets: 3, repsMin: 8, repsMax: 10, restSeconds: 150 },
          { exerciseId: "ex-leg-press", sets: 3, repsMin: 10, repsMax: 12, restSeconds: 120 },
          { exerciseId: "ex-lying-leg-curl", sets: 3, repsMin: 10, repsMax: 14, restSeconds: 75 },
          { exerciseId: "ex-standing-calf-raise", sets: 4, repsMin: 12, repsMax: 15, restSeconds: 60 },
        ],
      },
    ],
  },
  {
    id: "upper-lower",
    name: "Upper / Lower Split",
    folderName: "Upper Lower",
    tag: "Balanced",
    daysPerWeek: "4 days/wk",
    description:
      "Time-efficient 4-day split hitting every muscle group twice weekly with plenty of recovery.",
    routines: [
      {
        name: "Upper A (Strength)",
        notes: "Horizontal press & pull focus.",
        defaultDays: [1],
        exercises: [
          { exerciseId: "ex-barbell-bench-press", sets: 4, repsMin: 5, repsMax: 8, restSeconds: 150 },
          { exerciseId: "ex-barbell-bent-over-row", sets: 4, repsMin: 6, repsMax: 8, restSeconds: 120 },
          { exerciseId: "ex-overhead-press-barbell", sets: 3, repsMin: 6, repsMax: 8, restSeconds: 120 },
          { exerciseId: "ex-pull-up", sets: 3, repsMin: 6, repsMax: 10, restSeconds: 120 },
          { exerciseId: "ex-ez-bar-skullcrusher", sets: 3, repsMin: 8, repsMax: 12, restSeconds: 75 },
        ],
      },
      {
        name: "Lower A (Quad Focus)",
        notes: "Squat-led lower session.",
        defaultDays: [2],
        exercises: [
          { exerciseId: "ex-barbell-back-squat", sets: 4, repsMin: 5, repsMax: 8, restSeconds: 180 },
          { exerciseId: "ex-romanian-deadlift-db", sets: 3, repsMin: 8, repsMax: 12, restSeconds: 120 },
          { exerciseId: "ex-leg-extension", sets: 3, repsMin: 12, repsMax: 15, restSeconds: 75 },
          { exerciseId: "ex-standing-calf-raise", sets: 4, repsMin: 12, repsMax: 15, restSeconds: 60 },
          { exerciseId: "ex-hanging-leg-raise", sets: 3, repsMin: 10, repsMax: 15, restSeconds: 60 },
        ],
      },
      {
        name: "Upper B (Hypertrophy)",
        notes: "Incline press, pulldowns, arms & delts.",
        defaultDays: [4],
        exercises: [
          { exerciseId: "ex-incline-dumbbell-press", sets: 4, repsMin: 8, repsMax: 12, restSeconds: 120 },
          { exerciseId: "ex-lat-pulldown", sets: 4, repsMin: 8, repsMax: 12, restSeconds: 90 },
          { exerciseId: "ex-chest-supported-row", sets: 3, repsMin: 10, repsMax: 12, restSeconds: 90 },
          { exerciseId: "ex-cable-lateral-raise", sets: 4, repsMin: 12, repsMax: 15, restSeconds: 60 },
          { exerciseId: "ex-incline-db-curl", sets: 3, repsMin: 10, repsMax: 12, restSeconds: 60 },
        ],
      },
      {
        name: "Lower B (Posterior Chain)",
        notes: "Hinge & glute-led lower session.",
        defaultDays: [5],
        exercises: [
          { exerciseId: "ex-conventional-deadlift", sets: 3, repsMin: 5, repsMax: 6, restSeconds: 180 },
          { exerciseId: "ex-bulgarian-split-squat", sets: 3, repsMin: 8, repsMax: 10, restSeconds: 120 },
          { exerciseId: "ex-seated-leg-curl", sets: 3, repsMin: 10, repsMax: 14, restSeconds: 75 },
          { exerciseId: "ex-hip-thrust-barbell", sets: 3, repsMin: 8, repsMax: 12, restSeconds: 120 },
          { exerciseId: "ex-cable-crunch", sets: 3, repsMin: 12, repsMax: 15, restSeconds: 60 },
        ],
      },
    ],
  },
  {
    id: "full-body",
    name: "Full Body 3-Day",
    folderName: "Full Body",
    tag: "Busy Schedule",
    daysPerWeek: "3 days/wk",
    description:
      "Hit all major compound lifts 3 days a week with 48h recovery between sessions.",
    routines: [
      {
        name: "Full Body A",
        notes: "Squat, bench, row & core.",
        defaultDays: [1],
        exercises: [
          { exerciseId: "ex-barbell-back-squat", sets: 3, repsMin: 6, repsMax: 8, restSeconds: 150 },
          { exerciseId: "ex-barbell-bench-press", sets: 3, repsMin: 6, repsMax: 8, restSeconds: 150 },
          { exerciseId: "ex-seated-cable-row", sets: 3, repsMin: 8, repsMax: 12, restSeconds: 90 },
          { exerciseId: "ex-db-lateral-raise", sets: 3, repsMin: 12, repsMax: 15, restSeconds: 60 },
          { exerciseId: "ex-cable-crunch", sets: 3, repsMin: 12, repsMax: 15, restSeconds: 60 },
        ],
      },
      {
        name: "Full Body B",
        notes: "RDL, overhead press & pulldown.",
        defaultDays: [3],
        exercises: [
          { exerciseId: "ex-romanian-deadlift-barbell", sets: 3, repsMin: 6, repsMax: 10, restSeconds: 150 },
          { exerciseId: "ex-overhead-press-barbell", sets: 3, repsMin: 6, repsMax: 8, restSeconds: 120 },
          { exerciseId: "ex-lat-pulldown", sets: 3, repsMin: 8, repsMax: 12, restSeconds: 90 },
          { exerciseId: "ex-leg-press", sets: 3, repsMin: 10, repsMax: 12, restSeconds: 120 },
          { exerciseId: "ex-barbell-bicep-curl", sets: 3, repsMin: 10, repsMax: 12, restSeconds: 60 },
        ],
      },
      {
        name: "Full Body C",
        notes: "Incline press, split squat & back.",
        defaultDays: [5],
        exercises: [
          { exerciseId: "ex-incline-dumbbell-press", sets: 3, repsMin: 8, repsMax: 12, restSeconds: 120 },
          { exerciseId: "ex-bulgarian-split-squat", sets: 3, repsMin: 8, repsMax: 10, restSeconds: 120 },
          { exerciseId: "ex-single-arm-db-row", sets: 3, repsMin: 8, repsMax: 12, restSeconds: 90 },
          { exerciseId: "ex-face-pull", sets: 3, repsMin: 12, repsMax: 15, restSeconds: 60 },
          { exerciseId: "ex-tricep-pushdown-rope", sets: 3, repsMin: 10, repsMax: 14, restSeconds: 60 },
        ],
      },
    ],
  },
  {
    id: "strength-5x5",
    name: "Strength 5×5 Foundation",
    folderName: "Strength 5x5",
    tag: "Strength",
    daysPerWeek: "3 days/wk",
    description:
      "Classic linear-progression barbell strength program alternating Workout A and Workout B.",
    routines: [
      {
        name: "5×5 Workout A",
        notes: "Add 2.5 kg / 5 lb each session when all 5×5 sets are completed cleanly.",
        defaultDays: [1, 5],
        exercises: [
          { exerciseId: "ex-barbell-back-squat", sets: 5, repsMin: 5, repsMax: 5, restSeconds: 180 },
          { exerciseId: "ex-barbell-bench-press", sets: 5, repsMin: 5, repsMax: 5, restSeconds: 180 },
          { exerciseId: "ex-barbell-bent-over-row", sets: 5, repsMin: 5, repsMax: 5, restSeconds: 150 },
        ],
      },
      {
        name: "5×5 Workout B",
        notes: "Focus on crisp bar speed and tight bracing.",
        defaultDays: [3],
        exercises: [
          { exerciseId: "ex-barbell-back-squat", sets: 5, repsMin: 5, repsMax: 5, restSeconds: 180 },
          { exerciseId: "ex-overhead-press-barbell", sets: 5, repsMin: 5, repsMax: 5, restSeconds: 180 },
          { exerciseId: "ex-conventional-deadlift", sets: 1, repsMin: 5, repsMax: 5, restSeconds: 180 },
        ],
      },
    ],
  },
  {
    id: "arnold-split",
    name: "Arnold Antagonist Split",
    folderName: "Arnold Split",
    tag: "High Volume",
    daysPerWeek: "6 days/wk",
    description:
      "Classic Golden-Era antagonist split pairing Chest & Back, Shoulders & Arms, and Legs twice weekly.",
    routines: [
      {
        name: "Chest & Back",
        notes: "Pair opposing push/pull movements for great pump and recovery.",
        defaultDays: [1, 4],
        exercises: [
          { exerciseId: "ex-barbell-bench-press", sets: 4, repsMin: 6, repsMax: 10, restSeconds: 150 },
          { exerciseId: "ex-pull-up", sets: 4, repsMin: 6, repsMax: 10, restSeconds: 120 },
          { exerciseId: "ex-incline-dumbbell-press", sets: 3, repsMin: 8, repsMax: 12, restSeconds: 120 },
          { exerciseId: "ex-chest-supported-row", sets: 4, repsMin: 8, repsMax: 12, restSeconds: 90 },
          { exerciseId: "ex-cable-chest-fly", sets: 3, repsMin: 12, repsMax: 15, restSeconds: 60 },
        ],
      },
      {
        name: "Shoulders & Arms",
        notes: "Dedicated delt and arm hypertrophy focus.",
        defaultDays: [2, 5],
        exercises: [
          { exerciseId: "ex-arnold-press", sets: 4, repsMin: 8, repsMax: 12, restSeconds: 120 },
          { exerciseId: "ex-db-lateral-raise", sets: 4, repsMin: 12, repsMax: 15, restSeconds: 60 },
          { exerciseId: "ex-ez-bar-preacher-curl", sets: 3, repsMin: 8, repsMax: 12, restSeconds: 75 },
          { exerciseId: "ex-overhead-cable-tricep-ext", sets: 3, repsMin: 10, repsMax: 14, restSeconds: 75 },
          { exerciseId: "ex-hammer-curl", sets: 3, repsMin: 10, repsMax: 12, restSeconds: 60 },
        ],
      },
      {
        name: "Legs & Calves",
        notes: "Balanced quad, hamstring, and calf volume.",
        defaultDays: [3, 6],
        exercises: [
          { exerciseId: "ex-barbell-back-squat", sets: 4, repsMin: 6, repsMax: 8, restSeconds: 180 },
          { exerciseId: "ex-romanian-deadlift-barbell", sets: 3, repsMin: 8, repsMax: 10, restSeconds: 150 },
          { exerciseId: "ex-hack-squat", sets: 3, repsMin: 10, repsMax: 12, restSeconds: 120 },
          { exerciseId: "ex-seated-leg-curl", sets: 3, repsMin: 10, repsMax: 14, restSeconds: 75 },
          { exerciseId: "ex-standing-calf-raise", sets: 4, repsMin: 12, repsMax: 15, restSeconds: 60 },
        ],
      },
    ],
  },
  {
    id: "dumbbell-home",
    name: "Dumbbell-Only Home Split",
    folderName: "Dumbbell Home",
    tag: "Home Gym",
    daysPerWeek: "4 days/wk",
    description:
      "Complete 4-day Upper/Lower hypertrophy plan requiring only dumbbells and a bench.",
    routines: [
      {
        name: "DB Upper A",
        notes: "Flat press, single-arm rows, shoulders & biceps.",
        defaultDays: [1, 4],
        exercises: [
          { exerciseId: "ex-dumbbell-bench-press", sets: 4, repsMin: 8, repsMax: 12, restSeconds: 120 },
          { exerciseId: "ex-single-arm-db-row", sets: 4, repsMin: 8, repsMax: 12, restSeconds: 90 },
          { exerciseId: "ex-seated-db-shoulder-press", sets: 3, repsMin: 8, repsMax: 12, restSeconds: 120 },
          { exerciseId: "ex-db-lateral-raise", sets: 3, repsMin: 12, repsMax: 15, restSeconds: 60 },
          { exerciseId: "ex-incline-db-curl", sets: 3, repsMin: 10, repsMax: 14, restSeconds: 60 },
        ],
      },
      {
        name: "DB Lower & Core",
        notes: "Unilateral leg strength, hinges, and core stability.",
        defaultDays: [2, 5],
        exercises: [
          { exerciseId: "ex-bulgarian-split-squat", sets: 4, repsMin: 8, repsMax: 12, restSeconds: 120 },
          { exerciseId: "ex-romanian-deadlift-db", sets: 4, repsMin: 8, repsMax: 12, restSeconds: 120 },
          { exerciseId: "ex-standing-calf-raise", sets: 4, repsMin: 12, repsMax: 16, restSeconds: 60 },
          { exerciseId: "ex-push-up", sets: 2, repsMin: 12, repsMax: 20, restSeconds: 60 },
          { exerciseId: "ex-plank", sets: 3, repsMin: 1, repsMax: 1, restSeconds: 60 },
        ],
      },
    ],
  },
];

export function buildSaveRoutinePayload(
  tpl: ProgramRoutineTemplate,
  folderId: string | null,
): SaveRoutinePayload {
  return {
    id: null,
    folderId,
    name: tpl.name,
    notes: tpl.notes,
    exercises: tpl.exercises.map((ex) => ({
      exerciseId: ex.exerciseId,
      supersetId: null,
      restSeconds: ex.restSeconds,
      notes: null,
      sets: Array.from({ length: ex.sets }, (_, idx) => ({
        setIndex: idx,
        setType: "normal" as const,
        targetWeightKg: null,
        targetRepsMin: ex.repsMin,
        targetRepsMax: ex.repsMax,
        targetDurationS: null,
        targetDistanceM: null,
        targetRpe: null,
      })),
    })),
  };
}
