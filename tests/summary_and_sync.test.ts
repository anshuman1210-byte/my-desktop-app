import test from "node:test";
import assert from "node:assert/strict";
import { buildWorkoutTextSummary } from "../src/lib/workoutSummary.ts";
import {
  friendlyNetworkError,
  isTransientGatewayStatus,
  isTransientNetworkError,
  redactSecrets,
} from "../src/lib/syncErrors.ts";
import type { AchievedPr, WorkoutDetail } from "../src/lib/ipc.ts";

test("buildWorkoutTextSummary formats exercises, set types, cardio, RPE, and PRs cleanly", () => {
  const workout: WorkoutDetail = {
    id: "wk-1",
    routineId: null,
    title: "Push Power",
    notes: "Paused reps on bench",
    status: "completed",
    startedAt: "2026-12-15T10:00:00Z",
    endedAt: "2026-12-15T10:50:00Z",
    durationSeconds: 3000,
    totalVolumeKg: 4200,
    totalWorkingSets: 6,
    totalReps: 42,
    exercises: [
      {
        id: "we-1",
        exerciseId: "ex-barbell-bench-press",
        exerciseName: "Bench Press (Barbell)",
        exerciseType: "weight_reps",
        equipment: "barbell",
        defaultRestSec: 150,
        weightUnitOverride: null,
        supersetId: null,
        restSeconds: 150,
        notes: null,
        sets: [
          {
            id: "s-1",
            workoutExerciseId: "we-1",
            setIndex: 0,
            setType: "warmup",
            weightKg: 60,
            reps: 8,
            durationSeconds: null,
            distanceMeters: null,
            rpe: null,
            rir: null,
            e1rmKg: 76,
            setVolumeKg: 480,
            isCompleted: true,
            previous: null,
          },
          {
            id: "s-2",
            workoutExerciseId: "we-1",
            setIndex: 1,
            setType: "failure",
            weightKg: 100,
            reps: 5,
            durationSeconds: null,
            distanceMeters: null,
            rpe: 9.5,
            rir: 0,
            e1rmKg: 116.7,
            setVolumeKg: 500,
            isCompleted: true,
            previous: null,
          },
        ],
      },
      {
        id: "we-2",
        exerciseId: "ex-treadmill-run",
        exerciseName: "Treadmill Run",
        exerciseType: "distance_duration",
        equipment: "machine",
        defaultRestSec: 60,
        weightUnitOverride: null,
        supersetId: null,
        restSeconds: 60,
        notes: null,
        sets: [
          {
            id: "s-3",
            workoutExerciseId: "we-2",
            setIndex: 0,
            setType: "normal",
            weightKg: null,
            reps: null,
            durationSeconds: 1200,
            distanceMeters: 3000,
            rpe: null,
            rir: null,
            e1rmKg: null,
            setVolumeKg: null,
            isCompleted: true,
            previous: null,
          },
        ],
      },
    ],
  };

  const prs: AchievedPr[] = [
    {
      id: "pr-1",
      exerciseId: "ex-barbell-bench-press",
      exerciseName: "Bench Press (Barbell)",
      recordType: "estimated_1rm",
      value: 116.7,
      previousValue: 112.5,
    },
  ];

  const text = buildWorkoutTextSummary(workout, "kg", "km", prs);
  assert.ok(text.includes("**Push Power**"));
  assert.ok(text.includes("Notes: Paused reps on bench"));
  assert.ok(text.includes("🏆 Personal Records (1):"));
  assert.ok(text.includes("estimated 1rm: 116.7 kg"));
  assert.ok(text.includes("1. 60 kg × 8 [W]"));
  assert.ok(text.includes("2. 100 kg × 5 [F] @ RPE 9.5"));
  assert.ok(text.includes("3 km · 20:00"));
});

test("syncErrors classifies transient gateway/network errors and redacts credentials", () => {
  assert.equal(isTransientGatewayStatus(526), true);
  assert.equal(isTransientGatewayStatus(503), true);
  assert.equal(isTransientGatewayStatus(502), true);
  assert.equal(isTransientGatewayStatus(504), true);
  assert.equal(isTransientGatewayStatus(401), false);
  assert.equal(isTransientGatewayStatus(200), false);
  assert.equal(isTransientGatewayStatus(404), false);

  assert.equal(isTransientNetworkError(new TypeError("Load failed")), true);
  assert.equal(isTransientNetworkError(new TypeError("Failed to fetch")), true);
  assert.equal(isTransientNetworkError(new Error("Invalid password")), false);

  const friendly = friendlyNetworkError(new TypeError("Load failed"));
  assert.ok(friendly.message.includes("Could not reach Supabase Cloud"));

  const leaked =
    "Auth failed with Bearer abc.123.xyz and token ilaw_supersecret123456 and key sb_publishable_1234567890";
  const redacted = redactSecrets(leaked);
  assert.ok(!redacted.includes("abc.123.xyz"));
  assert.ok(!redacted.includes("ilaw_supersecret123456"));
  assert.ok(!redacted.includes("sb_publishable_1234567890"));
  assert.ok(redacted.includes("[REDACTED]"));
  assert.ok(redacted.includes("[TOKEN_REDACTED]"));
});
