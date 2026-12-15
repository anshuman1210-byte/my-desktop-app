import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  buildSaveRoutinePayload,
  PROGRAM_TEMPLATES,
  WEEKDAYS,
} from "../src/lib/programTemplates.ts";
import {
  buildImportedRoutinePayload,
  decodeRoutineShareInput,
  encodeRoutineShareCode,
} from "../src/lib/routineShare.ts";
import {
  READINESS_TAG_MAP,
  READINESS_TAGS,
  tagChipClasses,
} from "../src/lib/readinessTags.ts";
import type { Exercise, RoutineDetail } from "../src/lib/ipc.ts";

test("all starter program templates reference valid seeded exercise IDs and valid schedules", () => {
  const seedRaw = readFileSync(
    new URL("../src-tauri/src/db/seed_exercises.json", import.meta.url),
    "utf-8",
  );
  const seed = JSON.parse(seedRaw) as { exercises: { id: string }[] };
  const validExerciseIds = new Set(seed.exercises.map((e) => e.id));
  assert.ok(validExerciseIds.size >= 40, "expected seeded exercises catalog");

  assert.equal(WEEKDAYS.length, 7);
  assert.equal(new Set(WEEKDAYS.map((w) => w.dayIndex)).size, 7);
  assert.ok(PROGRAM_TEMPLATES.length >= 6);

  const templateIds = new Set<string>();
  for (const program of PROGRAM_TEMPLATES) {
    assert.ok(!templateIds.has(program.id), `duplicate template id: ${program.id}`);
    templateIds.add(program.id);
    assert.ok(program.routines.length > 0);

    for (const routine of program.routines) {
      assert.ok(routine.exercises.length > 0);
      for (const dayIdx of routine.defaultDays) {
        assert.ok(dayIdx >= 0 && dayIdx <= 6, `invalid dayIndex ${dayIdx}`);
      }
      for (const ex of routine.exercises) {
        assert.ok(
          validExerciseIds.has(ex.exerciseId),
          `unknown exerciseId "${ex.exerciseId}" in ${program.id}/${routine.name}`,
        );
        assert.ok(ex.sets >= 1);
        assert.ok(ex.repsMin >= 1 && ex.repsMax >= ex.repsMin);
        assert.ok(ex.restSeconds >= 30);
      }

      const payload = buildSaveRoutinePayload(routine, "folder-1");
      assert.equal(payload.folderId, "folder-1");
      assert.equal(payload.name, routine.name);
      assert.equal(payload.exercises.length, routine.exercises.length);
      assert.equal(payload.exercises[0].sets.length, routine.exercises[0].sets);
    }
  }
});

test("routineShare encodes and decodes IRONLOG-R1 codes with Unicode and rejects malformed input", () => {
  const sample: RoutineDetail = {
    id: "rt-1",
    folderId: null,
    name: "Upper Hypertrophy — Day A 💪",
    notes: "Keep 2 RIR on compounds",
    exercises: [
      {
        id: "re-1",
        exerciseId: "ex-barbell-bench-press",
        exerciseName: "Bench Press (Barbell)",
        exerciseType: "weight_reps",
        supersetId: null,
        restSeconds: 150,
        notes: "Pause 1s on chest",
        sets: [
          {
            setIndex: 0,
            setType: "warmup",
            targetWeightKg: 60,
            targetRepsMin: 8,
            targetRepsMax: 10,
            targetDurationS: null,
            targetDistanceM: null,
            targetRpe: 6,
          },
          {
            setIndex: 1,
            setType: "normal",
            targetWeightKg: 100,
            targetRepsMin: 6,
            targetRepsMax: 8,
            targetDurationS: null,
            targetDistanceM: null,
            targetRpe: 8.5,
          },
        ],
      },
    ],
  };

  const code = encodeRoutineShareCode(sample);
  assert.ok(code.startsWith("IRONLOG-R1:"));

  const decoded = decodeRoutineShareInput(code);
  assert.equal(decoded.format, "ironlog-routine-v1");
  assert.equal(decoded.name, sample.name);
  assert.equal(decoded.exercises.length, 1);
  assert.equal(decoded.exercises[0].sets.length, 2);
  assert.equal(decoded.exercises[0].sets[1].targetWeightKg, 100);

  // Reject empty, invalid base64, invalid JSON, and wrong format
  assert.throws(() => decodeRoutineShareInput("   "));
  assert.throws(() => decodeRoutineShareInput("IRONLOG-R1:%%%not-base64%%%"));
  assert.throws(() => decodeRoutineShareInput("{not json"));
  assert.throws(() =>
    decodeRoutineShareInput(JSON.stringify({ format: "unknown", name: "x", exercises: [] })),
  );

  // Sanitize unrecognized setType to "normal"
  const sanitized = decodeRoutineShareInput(
    JSON.stringify({
      format: "ironlog-routine-v1",
      name: "Sanitized",
      exercises: [
        {
          exerciseId: "ex-barbell-bench-press",
          exerciseName: "Bench Press (Barbell)",
          sets: [{ setType: "invalid_type", targetRepsMin: 8 }],
        },
      ],
    }),
  );
  assert.equal(sanitized.exercises[0].sets[0].setType, "normal");
});

test("buildImportedRoutinePayload matches by ID or name and reports skipped exercises", () => {
  const catalog: Exercise[] = [
    {
      id: "ex-barbell-bench-press",
      name: "Bench Press (Barbell)",
      equipment: "barbell",
      exerciseType: "weight_reps",
      primaryMuscles: ["chest"],
      secondaryMuscles: ["triceps"],
      instructions: null,
      defaultRestSec: 150,
      weightUnitOverride: null,
      isCustom: false,
    },
    {
      id: "ex-pull-up",
      name: "Pull-Up",
      equipment: "bodyweight",
      exerciseType: "bodyweight_reps",
      primaryMuscles: ["lats"],
      secondaryMuscles: ["biceps"],
      instructions: null,
      defaultRestSec: 120,
      weightUnitOverride: null,
      isCustom: false,
    },
  ];

  const pkg = decodeRoutineShareInput(
    JSON.stringify({
      format: "ironlog-routine-v1",
      name: "Mixed Import",
      notes: null,
      exercises: [
        { exerciseId: "ex-barbell-bench-press", exerciseName: "Bench", sets: [{ setType: "normal" }] },
        { exerciseId: "custom-999", exerciseName: "  pull-up ", sets: [{ setType: "normal" }] },
        { exerciseId: "missing-1", exerciseName: "Mystery Lift", sets: [{ setType: "normal" }] },
      ],
    }),
  );

  const { payload, matchedCount, skippedNames } = buildImportedRoutinePayload(
    pkg,
    catalog,
    "folder-x",
  );
  assert.equal(matchedCount, 2);
  assert.deepEqual(skippedNames, ["Mystery Lift"]);
  assert.equal(payload.folderId, "folder-x");
  assert.equal(payload.exercises[0].exerciseId, "ex-barbell-bench-press");
  assert.equal(payload.exercises[1].exerciseId, "ex-pull-up");
});

test("readiness tags maintain unique IDs and distinct tone styling", () => {
  assert.equal(READINESS_TAG_MAP.size, READINESS_TAGS.length);
  for (const tag of READINESS_TAGS) {
    assert.equal(READINESS_TAG_MAP.get(tag.id), tag);
  }
  assert.ok(tagChipClasses("positive", true).includes("emerald"));
  assert.ok(tagChipClasses("caution", true).includes("amber"));
  assert.ok(tagChipClasses("neutral", true).includes("blue"));
  assert.ok(tagChipClasses("positive", false).includes("slate"));
});
