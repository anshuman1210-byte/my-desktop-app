import test from "node:test";
import assert from "node:assert/strict";
import {
  buildRepMaxTable,
  calculatePlates,
  cmToIn,
  displayDistanceNumber,
  extractErrorMessage,
  formatDuration,
  formatDurationInput,
  formatTonnageComparison,
  generateWarmupRamp,
  initialsFor,
  inToCm,
  kgToLb,
  lbToKg,
  parseDistanceToMeters,
  parseDurationInput,
  parseWeightToKg,
  todayLocalIsoDate,
} from "../src/lib/units.ts";

test("kg/lb and cm/in conversions roundtrip cleanly", () => {
  assert.equal(kgToLb(100), 220.5);
  assert.equal(lbToKg(220.462262185), 100);
  assert.equal(parseWeightToKg("225", "lb"), 102.06);
  assert.equal(parseWeightToKg("-10", "kg"), null);
  assert.equal(parseWeightToKg("", "kg"), null);

  assert.equal(cmToIn(100), 39.4);
  assert.equal(Math.round(inToCm(39.37007874)), 100);
});

test("distance and duration parsing handle seconds, mm:ss, hh:mm:ss, km, and mi", () => {
  assert.equal(parseDurationInput("90"), 90);
  assert.equal(parseDurationInput("1:30"), 90);
  assert.equal(parseDurationInput("1:05:30"), 3930);
  assert.equal(parseDurationInput("bad"), null);
  assert.equal(formatDurationInput(90), "1:30");
  assert.equal(formatDurationInput(45), "45");
  assert.equal(formatDuration(3665), "1:01:05");

  assert.equal(parseDistanceToMeters("5", "km"), 5000);
  assert.equal(displayDistanceNumber(5000, "km"), "5");
  assert.equal(displayDistanceNumber(1609.344, "mi"), "1");
});

test("calculatePlates computes greedy symmetric barbell plates accurately", () => {
  const res = calculatePlates(100, 20, [25, 20, 15, 10, 5, 2.5, 1.25]);
  assert.deepEqual(res.perSide, [25, 15]);
  assert.equal(res.achievableTotal, 100);
  assert.equal(res.remainder, 0);

  const empty = calculatePlates(15, 20, [25, 20]);
  assert.deepEqual(empty.perSide, []);
  assert.equal(empty.achievableTotal, 20);
});

test("generateWarmupRamp builds deduplicated progressive warmup steps", () => {
  const ramp = generateWarmupRamp(100, 20, 2.5, true);
  assert.equal(ramp.length, 4);
  assert.equal(ramp[0].weight, 20);
  assert.equal(ramp[0].reps, 10);
  assert.equal(ramp[3].weight, 85);
  assert.equal(ramp[3].reps, 2);

  // Light working weight near empty bar should not produce duplicate or >= working sets
  const light = generateWarmupRamp(25, 20, 2.5, true);
  assert.ok(light.every((s) => s.weight < 25));
  assert.equal(new Set(light.map((s) => s.weight)).size, light.length);
});

test("utility helpers format local date, initials, and Tauri errors", () => {
  assert.equal(todayLocalIsoDate(new Date(2026, 11, 5)), "2026-12-05");
  assert.equal(initialsFor("Alex Mercer"), "AM");
  assert.equal(initialsFor("Athlete"), "AT");
  assert.equal(extractErrorMessage({ code: "VALIDATION_ERROR", message: "Bad RPE" }), "Bad RPE");
  assert.equal(extractErrorMessage(null, "Fallback"), "Fallback");
});

test("buildRepMaxTable and tonnage comparison compute accurate training tables", () => {
  const table = buildRepMaxTable(100);
  assert.equal(table.repMaxes[0].reps, 1);
  assert.equal(table.repMaxes[0].weightKg, 100);
  assert.equal(table.repMaxes.find((r) => r.reps === 10)?.weightKg, 75);
  assert.equal(table.percentages.find((p) => p.pct === 80)?.weightKg, 80);
  assert.equal(formatTonnageComparison(50), null);
  assert.ok(formatTonnageComparison(12500)?.includes("School Bus"));
});
