import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  ChevronLeft,
  ChevronRight,
  RotateCcw,
  Trophy,
} from "lucide-react";
import { ipc, WorkoutHistoryItem } from "../../lib/ipc";
import {
  formatDuration,
  formatVolume,
  todayLocalIsoDate,
} from "../../lib/units";
import { useSettingsStore } from "../../stores/useSettingsStore";

function toLocalDateKey(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso.slice(0, 10);
  return todayLocalIsoDate(d);
}

export function WorkoutCalendar({
  unit,
  onInspectWorkout,
  onRepeatWorkout,
  repeatPending,
}: {
  unit: "kg" | "lb";
  onInspectWorkout: (workoutId: string) => void;
  onRepeatWorkout: (workoutId: string) => void;
  repeatPending: boolean;
}) {
  const weekStartsOn = useSettingsStore(
    (s) => s.settings?.analytics.weekStartsOn ?? "monday",
  );
  const todayStr = todayLocalIsoDate();
  const [cursor, setCursor] = useState(() => {
    const now = new Date();
    return { year: now.getFullYear(), month: now.getMonth() };
  });
  const [selectedDay, setSelectedDay] = useState<string | null>(todayStr);

  const calendarQuery = useQuery({
    queryKey: ["workoutHistory", "calendar", 200],
    queryFn: () => ipc.listWorkouts({ limit: 200, offset: 0 }),
  });

  const byDate = useMemo(() => {
    const map = new Map<string, WorkoutHistoryItem[]>();
    for (const item of calendarQuery.data?.items ?? []) {
      const key = toLocalDateKey(item.startedAt);
      const list = map.get(key) ?? [];
      list.push(item);
      map.set(key, list);
    }
    return map;
  }, [calendarQuery.data]);

  const monthPrefix = `${cursor.year}-${String(cursor.month + 1).padStart(2, "0")}`;

  const monthStats = useMemo(() => {
    let sessions = 0;
    let prs = 0;
    let volumeKg = 0;
    let maxDayVolumeKg = 0;
    for (const [dateKey, items] of byDate.entries()) {
      if (!dateKey.startsWith(monthPrefix)) continue;
      let dayVol = 0;
      for (const w of items) {
        sessions += 1;
        prs += w.prCount;
        volumeKg += w.totalVolumeKg;
        dayVol += w.totalVolumeKg;
      }
      if (dayVol > maxDayVolumeKg) maxDayVolumeKg = dayVol;
    }
    const avgSessionVolumeKg = sessions > 0 ? volumeKg / sessions : 0;
    return { sessions, prs, volumeKg, maxDayVolumeKg, avgSessionVolumeKg };
  }, [byDate, monthPrefix]);

  const weekdayHeaders =
    weekStartsOn === "sunday"
      ? ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"]
      : ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

  const cells = useMemo(() => {
    const first = new Date(cursor.year, cursor.month, 1);
    const daysInMonth = new Date(cursor.year, cursor.month + 1, 0).getDate();
    const firstDow = first.getDay(); // 0=Sun..6=Sat
    const leadingBlanks =
      weekStartsOn === "sunday" ? firstDow : (firstDow + 6) % 7;

    const list: { dateKey: string | null; dayNum: number | null }[] = [];
    for (let i = 0; i < leadingBlanks; i += 1) {
      list.push({ dateKey: null, dayNum: null });
    }
    for (let d = 1; d <= daysInMonth; d += 1) {
      const dateKey = `${cursor.year}-${String(cursor.month + 1).padStart(
        2,
        "0",
      )}-${String(d).padStart(2, "0")}`;
      list.push({ dateKey, dayNum: d });
    }
    return list;
  }, [cursor.year, cursor.month, weekStartsOn]);

  const monthLabel = new Date(cursor.year, cursor.month, 1).toLocaleDateString(
    undefined,
    { month: "long", year: "numeric" },
  );

  const shiftMonth = (delta: number) => {
    const next = new Date(cursor.year, cursor.month + delta, 1);
    setCursor({ year: next.getFullYear(), month: next.getMonth() });
  };

  const selectedWorkouts = selectedDay ? (byDate.get(selectedDay) ?? []) : [];

  return (
    <div className="space-y-4">
      <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800/80 dark:bg-[#131822]">
        {/* Month Header */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => shiftMonth(-1)}
              aria-label="Previous month"
              className="rounded-lg border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <h3 className="min-w-[140px] text-center text-sm font-semibold text-slate-900 dark:text-slate-100">
              {monthLabel}
            </h3>
            <button
              type="button"
              onClick={() => shiftMonth(1)}
              aria-label="Next month"
              className="rounded-lg border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => {
                const now = new Date();
                setCursor({ year: now.getFullYear(), month: now.getMonth() });
                setSelectedDay(todayStr);
              }}
              className="rounded-lg border border-slate-200 px-2.5 py-1 text-[11px] font-medium text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              Today
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-3 text-xs text-slate-500">
            <span>
              <strong className="text-slate-800 dark:text-slate-200">
                {monthStats.sessions}
              </strong>{" "}
              workouts
            </span>
            <span>
              <strong className="text-slate-800 dark:text-slate-200">
                {formatVolume(monthStats.volumeKg, unit)}
              </strong>
            </span>
            {monthStats.sessions > 0 && (
              <span className="hidden sm:inline">
                avg{" "}
                <strong className="text-slate-800 dark:text-slate-200">
                  {formatVolume(monthStats.avgSessionVolumeKg, unit)}
                </strong>
                /session
              </span>
            )}
            {monthStats.prs > 0 && (
              <span className="inline-flex items-center gap-1 text-amber-500">
                <Trophy className="h-3 w-3" />
                <strong>{monthStats.prs}</strong> PR{monthStats.prs > 1 ? "s" : ""}
              </span>
            )}
          </div>
        </div>

        {/* Weekday Headers */}
        <div className="mt-4 grid grid-cols-7 gap-1 text-center text-[11px] font-semibold uppercase text-slate-400">
          {weekdayHeaders.map((day) => (
            <div key={day} className="py-1">
              {day}
            </div>
          ))}
        </div>

        {/* Days Grid */}
        <div className="mt-1 grid grid-cols-7 gap-1">
          {cells.map((cell, idx) => {
            if (!cell.dateKey || cell.dayNum === null) {
              return <div key={`blank-${idx}`} className="h-11 sm:h-12" />;
            }
            const items = byDate.get(cell.dateKey) ?? [];
            const hasWorkout = items.length > 0;
            const hasPr = items.some((w) => w.prCount > 0);
            const dayVol = items.reduce((acc, w) => acc + w.totalVolumeKg, 0);
            const ratio =
              monthStats.maxDayVolumeKg > 0 ? dayVol / monthStats.maxDayVolumeKg : 0;
            const intensityCls =
              ratio >= 0.85
                ? "border-emerald-500/70 bg-emerald-500/30 text-emerald-900 dark:bg-emerald-500/35 dark:text-emerald-100"
                : ratio >= 0.5
                  ? "border-emerald-500/45 bg-emerald-500/20 text-emerald-800 dark:text-emerald-200"
                  : "border-emerald-500/25 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300";
            const isToday = cell.dateKey === todayStr;
            const isSelected = cell.dateKey === selectedDay;

            return (
              <button
                key={cell.dateKey}
                type="button"
                title={
                  hasWorkout
                    ? `${cell.dateKey}: ${items.length} workout${items.length > 1 ? "s" : ""} · ${formatVolume(dayVol, unit)}`
                    : `${cell.dateKey}: Rest day`
                }
                onClick={() => {
                  if (isSelected && items.length === 1) {
                    onInspectWorkout(items[0].id);
                  } else {
                    setSelectedDay(cell.dateKey);
                  }
                }}
                className={`relative flex h-11 flex-col items-center justify-center rounded-lg border text-xs font-medium transition sm:h-12 ${
                  isSelected
                    ? "border-blue-500 bg-blue-600/15 text-blue-600 dark:text-blue-400"
                    : hasWorkout
                      ? `${intensityCls} hover:border-emerald-500/80`
                      : "border-transparent text-slate-600 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800/60"
                } ${isToday && !isSelected ? "ring-1 ring-blue-500/60" : ""}`}
              >
                <span>{cell.dayNum}</span>
                {hasWorkout && (
                  <span className="mt-0.5 flex items-center gap-0.5">
                    {items.slice(0, 3).map((w) => (
                      <span
                        key={w.id}
                        className="h-1.5 w-1.5 rounded-full bg-emerald-500"
                      />
                    ))}
                    {hasPr && <Trophy className="ml-0.5 h-2.5 w-2.5 text-amber-500" />}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {/* Intensity Legend */}
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-2.5 text-[10px] text-slate-500 dark:border-slate-800/80">
          <span>Volume intensity</span>
          <div className="flex items-center gap-2">
            <span className="inline-flex items-center gap-1">
              <span className="h-2.5 w-2.5 rounded-xs border border-slate-300 bg-transparent dark:border-slate-700" />
              Rest
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="h-2.5 w-2.5 rounded-xs border border-emerald-500/25 bg-emerald-500/10" />
              Light
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="h-2.5 w-2.5 rounded-xs border border-emerald-500/45 bg-emerald-500/20" />
              Mod
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="h-2.5 w-2.5 rounded-xs border border-emerald-500/70 bg-emerald-500/35" />
              Heavy
            </span>
            <span className="inline-flex items-center gap-0.5 text-amber-500">
              <Trophy className="h-2.5 w-2.5" />
              PR
            </span>
          </div>
        </div>
      </div>

      {/* Selected Day Sessions */}
      {selectedDay && (
        <div className="space-y-2.5">
          <div className="text-xs font-semibold uppercase tracking-wider text-slate-500">
            {selectedDay} · {selectedWorkouts.length} workout
            {selectedWorkouts.length === 1 ? "" : "s"}
          </div>
          {selectedWorkouts.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-200 px-4 py-6 text-center text-xs text-slate-500 dark:border-slate-800">
              Rest day — no workouts logged on {selectedDay}.
            </div>
          ) : (
            selectedWorkouts.map((item) => (
              <div
                key={item.id}
                onClick={() => onInspectWorkout(item.id)}
                className="cursor-pointer rounded-xl border border-slate-200 bg-white p-4 transition hover:border-blue-500/40 dark:border-slate-800/80 dark:bg-[#131822]"
              >
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <h4 className="font-semibold text-slate-900 dark:text-slate-100">
                        {item.title}
                      </h4>
                      {item.prCount > 0 && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/15 px-2 py-0.5 text-[11px] font-semibold text-amber-500">
                          <Trophy className="h-3 w-3" />
                          {item.prCount} PR{item.prCount > 1 ? "s" : ""}
                        </span>
                      )}
                    </div>
                    <div className="mt-1 flex flex-wrap items-center gap-2.5 text-xs text-slate-500">
                      <span>{formatDuration(item.durationSeconds)}</span>
                      <span>• {formatVolume(item.totalVolumeKg, unit)}</span>
                      <span>• {item.totalWorkingSets} sets</span>
                      <span className="text-blue-500">• Tap to inspect/edit</span>
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={repeatPending}
                    onClick={(e) => {
                      e.stopPropagation();
                      onRepeatWorkout(item.id);
                    }}
                    className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-[11px] font-medium text-slate-600 hover:border-blue-500/50 hover:text-blue-500 dark:border-slate-700 dark:text-slate-300"
                  >
                    <RotateCcw className="h-3 w-3" />
                    Repeat
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      )}
    </div>
  );
}
