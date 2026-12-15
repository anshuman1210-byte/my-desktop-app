import { useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, Pause, Play, RotateCcw } from "lucide-react";
import { renderExerciseFrame } from "../../lib/exerciseRigs";

function prefersReducedMotion(): boolean {
  try {
    return (
      typeof window !== "undefined" &&
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches
    );
  } catch {
    return false;
  }
}

const SPEEDS = [0.5, 1, 1.5] as const;

function phaseInfoFor(t: number): { label: string; colorCls: string } {
  const norm = ((t % 1) + 1) % 1;
  if (norm < 0.08 || norm > 0.92) {
    return { label: "Start / Setup", colorCls: "bg-slate-400" };
  }
  if (norm < 0.42) {
    return { label: "Concentric / Drive", colorCls: "bg-sky-400" };
  }
  if (norm <= 0.58) {
    return { label: "Peak Contraction", colorCls: "bg-emerald-400" };
  }
  return { label: "Eccentric / Control", colorCls: "bg-blue-400" };
}

export function ExerciseAnimator({ exerciseId }: { exerciseId: string }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [paused, setPaused] = useState(() => prefersReducedMotion());
  const [speed, setSpeed] = useState<(typeof SPEEDS)[number]>(1);
  const [progress, setProgress] = useState(0);
  const progressRef = useRef(0);
  const pausedRef = useRef(paused);
  const speedRef = useRef<number>(1);

  const stepFrame = (delta: number) => {
    const next = (((progressRef.current + delta) % 1) + 1) % 1;
    progressRef.current = next;
    setProgress(next);
    setPaused(true);
  };

  useEffect(() => {
    pausedRef.current = paused;
  }, [paused]);

  useEffect(() => {
    speedRef.current = speed;
  }, [speed]);

  useEffect(() => {
    progressRef.current = 0;
    setProgress(0);
    setPaused(prefersReducedMotion());
  }, [exerciseId]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target;
      if (
        target instanceof HTMLElement &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable)
      ) {
        return;
      }
      if (e.code === "Space") {
        e.preventDefault();
        setPaused((p) => !p);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    let rafId = 0;
    let lastTs = performance.now();
    let lastUiUpdate = 0;
    const BASE_CYCLE_MS = 2200; // smooth athletic rep tempo (~2.2s per full rep)

    const draw = (now: number) => {
      const dt = Math.min(80, now - lastTs);
      lastTs = now;

      if (!pausedRef.current) {
        progressRef.current =
          (progressRef.current + (dt * speedRef.current) / BASE_CYCLE_MS) % 1;
        if (now - lastUiUpdate > 60) {
          lastUiUpdate = now;
          setProgress(progressRef.current);
        }
      }

      const rect = canvas.getBoundingClientRect();
      const cssW = Math.max(240, Math.round(rect.width));
      const cssH = Math.max(180, Math.round(rect.height));
      const dpr = Math.min(3, window.devicePixelRatio || 1);
      const targetW = Math.round(cssW * dpr);
      const targetH = Math.round(cssH * dpr);

      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;
      }

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      renderExerciseFrame(ctx, cssW, cssH, exerciseId, progressRef.current);
      rafId = requestAnimationFrame(draw);
    };

    rafId = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(rafId);
  }, [exerciseId]);

  const phase = phaseInfoFor(progress);

  return (
    <div className="relative flex flex-col bg-[#080C14]">
      <div className="relative aspect-4/3 w-full overflow-hidden">
        <canvas ref={canvasRef} className="block h-full w-full" />

        {/* Top-left live phase indicator */}
        <div className="pointer-events-none absolute left-3 top-3 inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-slate-950/75 px-2.5 py-1 text-[11px] font-semibold text-slate-100 backdrop-blur-sm">
          <span className={`h-2 w-2 rounded-full ${phase.colorCls}`} />
          {phase.label}
        </div>

        {/* Top-right active muscle legend */}
        <div className="pointer-events-none absolute right-3 top-3 inline-flex items-center gap-1.5 rounded-full border border-sky-400/20 bg-slate-950/75 px-2.5 py-1 text-[10px] font-medium text-sky-300 backdrop-blur-sm">
          <span className="h-2 w-2 rounded-full bg-sky-400 shadow-[0_0_6px_#38BDF8]" />
          Active Muscle
        </div>
      </div>

      {/* Interactive Scrubber & Playback Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-800/80 bg-[#0B101B] px-3.5 py-2.5">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setPaused((p) => !p)}
            className="inline-flex items-center gap-1 rounded-lg bg-blue-600 px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-blue-500"
          >
            {paused ? (
              <>
                <Play className="h-3 w-3" /> Play
              </>
            ) : (
              <>
                <Pause className="h-3 w-3" /> Pause
              </>
            )}
          </button>
          <button
            type="button"
            onClick={() => stepFrame(-0.05)}
            title="Step backward 5%"
            aria-label="Step backward 5 percent"
            className="rounded-lg border border-slate-700/80 p-1.5 text-slate-300 hover:bg-slate-800"
          >
            <ChevronLeft className="h-3 w-3" />
          </button>
          <button
            type="button"
            onClick={() => stepFrame(0.05)}
            title="Step forward 5%"
            aria-label="Step forward 5 percent"
            className="rounded-lg border border-slate-700/80 p-1.5 text-slate-300 hover:bg-slate-800"
          >
            <ChevronRight className="h-3 w-3" />
          </button>
          <button
            type="button"
            onClick={() => {
              progressRef.current = 0;
              setProgress(0);
            }}
            title="Restart rep"
            aria-label="Restart rep"
            className="rounded-lg border border-slate-700/80 p-1.5 text-slate-300 hover:bg-slate-800"
          >
            <RotateCcw className="h-3 w-3" />
          </button>
        </div>

        {/* Rep Phase Scrubber */}
        <div className="flex min-w-[120px] flex-1 items-center gap-2 px-1">
          <input
            type="range"
            min={0}
            max={100}
            value={Math.round(progress * 100)}
            aria-label="Scrub rep phase"
            onChange={(e) => {
              const v = Number(e.target.value) / 100;
              progressRef.current = v;
              setProgress(v);
              setPaused(true);
            }}
            className="h-1.5 w-full cursor-pointer accent-sky-400"
          />
        </div>

        {/* Speed Selector */}
        <div className="flex items-center rounded-lg border border-slate-800 bg-slate-900/80 p-0.5">
          {SPEEDS.map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => setSpeed(s)}
              className={`rounded-md px-2 py-0.5 text-[10px] font-semibold transition ${
                speed === s
                  ? "bg-sky-500/20 text-sky-300"
                  : "text-slate-400 hover:text-slate-200"
              }`}
            >
              {s}×
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
