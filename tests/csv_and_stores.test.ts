import test from "node:test";
import assert from "node:assert/strict";
import { buildCsv, escapeCsvCell } from "../src/lib/csv.ts";
import { useTimerStore } from "../src/stores/useTimerStore.ts";
import { useToastStore } from "../src/stores/useToastStore.ts";

test("escapeCsvCell neutralizes spreadsheet formula injection and escapes quotes per RFC-4180", () => {
  assert.equal(escapeCsvCell("Bench Press"), '"Bench Press"');
  assert.equal(escapeCsvCell('He said "go"'), '"He said ""go"""');
  assert.equal(escapeCsvCell("=CMD|' /C calc'!A0"), `"'=CMD|' /C calc'!A0"`);
  assert.equal(escapeCsvCell("+2+3"), `"' +2+3"`.replace(" ", ""));
  assert.equal(escapeCsvCell("-10"), `"'-10"`);
  assert.equal(escapeCsvCell("@SUM(1,2)"), `"'@SUM(1,2)"`);
  assert.equal(escapeCsvCell("   =HYPERLINK()"), `"'   =HYPERLINK()"`);
  assert.equal(escapeCsvCell("\t=1+1"), `"'\t=1+1"`);
  assert.equal(escapeCsvCell(null), '""');
  assert.equal(escapeCsvCell(undefined), '""');
});

test("buildCsv serializes headers and rows cleanly", () => {
  const csv = buildCsv(
    ["Date", "Exercise", "Notes"],
    [
      ["2026-12-15", "Back Squat", "Felt strong, no belt"],
      ["2026-12-15", "Bench Press", "=evil()"],
    ],
  );
  const lines = csv.split("\n");
  assert.equal(lines.length, 3);
  assert.equal(lines[0], '"Date","Exercise","Notes"');
  assert.equal(lines[1], '"2026-12-15","Back Squat","Felt strong, no belt"');
  assert.equal(lines[2], '"2026-12-15","Bench Press","\'=evil()"');
});

test("useTimerStore handles start, pause, resume, adjust, and stop accurately", () => {
  const store = useTimerStore;
  store.getState().stop();

  // Clamps sub-5s values to minimum 5s
  store.getState().start(2, "Quick");
  assert.equal(store.getState().isRunning, true);
  assert.equal(store.getState().isPaused, false);
  assert.equal(store.getState().remainingSeconds, 5);
  assert.equal(store.getState().label, "Quick");

  // Start 90s, pause, adjust while paused, resume
  store.getState().start(90, "Squat Rest");
  store.getState().pause();
  assert.equal(store.getState().isPaused, true);
  assert.equal(store.getState().endsAtMs, null);
  const pausedRem = store.getState().remainingSeconds;
  assert.ok(pausedRem >= 89 && pausedRem <= 90);

  store.getState().adjust(15);
  assert.equal(store.getState().remainingSeconds, pausedRem + 15);
  assert.equal(store.getState().totalSeconds, pausedRem + 15);

  store.getState().togglePause();
  assert.equal(store.getState().isPaused, false);
  assert.ok(store.getState().endsAtMs !== null);

  store.getState().stop();
  assert.equal(store.getState().isRunning, false);
  assert.equal(store.getState().isPaused, false);
  assert.equal(store.getState().remainingSeconds, 0);
});

test("useToastStore caps queue size, supports action callbacks, and cleans up on dismiss/clear", () => {
  const store = useToastStore;
  store.getState().clear();

  let clicked = false;
  const id1 = store.getState().push({ variant: "info", title: "One" }, 0);
  store.getState().push({ variant: "info", title: "Two" }, 0);
  store.getState().push({ variant: "success", title: "Three" }, 0);
  const id4 = store.getState().push(
    {
      variant: "pr",
      title: "Four",
      action: { label: "View", onClick: () => { clicked = true; } },
    },
    0,
  );

  // Queue keeps the latest 3 toasts
  const active = store.getState().toasts;
  assert.equal(active.length, 3);
  assert.ok(!active.some((t) => t.id === id1));
  const fourth = active.find((t) => t.id === id4);
  assert.ok(fourth?.action);
  fourth.action.onClick();
  assert.equal(clicked, true);

  store.getState().dismiss(id4);
  assert.equal(store.getState().toasts.length, 2);

  store.getState().clear();
  assert.equal(store.getState().toasts.length, 0);
});
