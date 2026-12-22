import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {
  buildSampleArchive,
  DEMO_WEEKLY_SCHEDULE,
} from "../src/lib/sampleData.ts";
import type { AppSettings } from "../src/lib/ipc.ts";

const SEED_PATH = path.resolve(
  import.meta.dirname,
  "../src-tauri/src/db/seed_exercises.json",
);
const SEED_DATA = JSON.parse(fs.readFileSync(SEED_PATH, "utf8")) as {
  exercises: { id: string }[];
  measurement_metrics: { id: string }[];
};

const BASE_SETTINGS: AppSettings = {
  schemaVersion: 1,
  theme: "dark",
  units: { weight: "kg", distance: "km", measurement: "cm" },
  analytics: {
    e1rmFormula: "epley",
    secondaryMuscleFactor: 0.5,
    weekStartsOn: "monday",
  },
  logger: {
    defaultRestSeconds: 90,
    autoStartRestTimer: true,
    timerSoundEnabled: true,
    timerDesktopNotification: true,
    showRpeColumn: true,
    keepScreenAwake: false,
    previousSetMode: "overall",
    timerSoundPreset: "beep",
  },
  plateCalculator: {
    barWeightKg: 20,
    availablePlatesKg: [25, 20, 15, 10, 5, 2.5, 1.25],
    barWeightLb: 45,
    availablePlatesLb: [45, 35, 25, 10, 5, 2.5],
  },
  backup: {
    autoBackupOnClose: true,
    retentionCount: 14,
    customExportDir: null,
  },
};

test("buildSampleArchive references only valid seeded exercise and measurement IDs", () => {
  const validExerciseIds = new Set(SEED_DATA.exercises.map((e) => e.id));
  const validMetricIds = new Set(SEED_DATA.measurement_metrics.map((m) => m.id));

  const fixedNow = new Date("2026-12-22T12:00:00.000Z");
  const archive = buildSampleArchive(BASE_SETTINGS, fixedNow);

  assert.equal(archive.schemaVersion, 1);
  assert.equal(archive.routineFolders.length, 1);
  assert.equal(archive.routines.length, 4);
  assert.equal(archive.workouts.length, 32);
  assert.equal(archive.measurements.length, 80);

  const routineIds = new Set(archive.routines.map((r) => r.id));
  for (const scheduledIds of Object.values(DEMO_WEEKLY_SCHEDULE)) {
    for (const rid of scheduledIds) {
      assert.ok(routineIds.has(rid), `Scheduled routine ${rid} missing from archive`);
    }
  }

  for (const rt of archive.routines) {
    for (const ex of rt.exercises) {
      assert.ok(
        validExerciseIds.has(ex.exerciseId),
        `Routine exercise ${ex.exerciseId} not in seed catalog`,
      );
    }
  }

  for (const wk of archive.workouts) {
    assert.ok(!Number.isNaN(Date.parse(wk.startedAt)), `Invalid startedAt on ${wk.id}`);
    assert.ok(wk.endedAt && !Number.isNaN(Date.parse(wk.endedAt)), `Invalid endedAt on ${wk.id}`);

    let expectedVolume = 0;
    let expectedWorkingSets = 0;
    let expectedReps = 0;

    for (const ex of wk.exercises) {
      assert.ok(
        validExerciseIds.has(ex.exerciseId),
        `Workout exercise ${ex.exerciseId} not in seed catalog`,
      );
      for (const s of ex.sets) {
        if (!s.isCompleted || s.setType === "warmup") continue;
        expectedWorkingSets += 1;
        if (s.reps != null) expectedReps += s.reps;
        if (s.setVolumeKg != null) expectedVolume += s.setVolumeKg;
      }
    }

    assert.equal(wk.totalWorkingSets, expectedWorkingSets, `Working sets mismatch on ${wk.id}`);
    assert.equal(wk.totalReps, expectedReps, `Reps mismatch on ${wk.id}`);
    assert.equal(
      Math.round(wk.totalVolumeKg * 100),
      Math.round(expectedVolume * 100),
      `Volume mismatch on ${wk.id}`,
    );
  }

  for (const m of archive.measurements) {
    assert.ok(
      validMetricIds.has(m.metricId),
      `Measurement metric ${m.metricId} not in seed catalog`,
    );
    assert.ok(!Number.isNaN(Date.parse(m.recordedAt)), `Invalid recordedAt on ${m.id}`);
  }
});

test("buildSampleArchive exhibits progressive overload across the 8-week block", () => {
  const archive = buildSampleArchive(BASE_SETTINGS, new Date("2026-12-22T12:00:00.000Z"));
  const benchWeights = archive.workouts
    .flatMap((w) => w.exercises)
    .filter((e) => e.exerciseId === "ex-barbell-bench-press")
    .map((e) => Math.max(...e.sets.filter((s) => s.setType === "normal").map((s) => s.weightKg ?? 0)));

  assert.equal(benchWeights.length, 8);
  assert.ok(
    benchWeights[benchWeights.length - 1] > benchWeights[0],
    `Expected bench weight progression, got ${benchWeights[0]} -> ${benchWeights[benchWeights.length - 1]}`,
  );
});
