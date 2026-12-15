import { create } from "zustand";
import type { TimerSoundPreset } from "../lib/ipc";

interface TimerState {
  isRunning: boolean;
  isPaused: boolean;
  totalSeconds: number;
  remainingSeconds: number;
  endsAtMs: number | null;
  label: string | null;
  start: (seconds: number, label?: string) => void;
  pause: () => void;
  resume: () => void;
  togglePause: () => void;
  adjust: (deltaSeconds: number) => void;
  stop: () => void;
  tick: (
    playSound?: boolean,
    notifyDesktop?: boolean,
    soundPreset?: TimerSoundPreset,
  ) => void;
}

let sharedAudioCtx: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext })
        .webkitAudioContext;
    if (!AudioCtx) return null;
    if (!sharedAudioCtx || sharedAudioCtx.state === "closed") {
      sharedAudioCtx = new AudioCtx();
    }
    if (sharedAudioCtx.state === "suspended") {
      void sharedAudioCtx.resume();
    }
    return sharedAudioCtx;
  } catch {
    return null;
  }
}

function scheduleTone(
  ctx: AudioContext,
  type: OscillatorType,
  freq: number,
  startOffset: number,
  duration: number,
  peakGain: number,
) {
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  const t0 = ctx.currentTime + startOffset;
  osc.type = type;
  osc.frequency.setValueAtTime(freq, t0);
  gain.gain.setValueAtTime(0.0001, t0);
  gain.gain.linearRampToValueAtTime(peakGain, t0 + 0.012);
  gain.gain.exponentialRampToValueAtTime(0.0008, t0 + duration);
  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.onended = () => {
    osc.disconnect();
    gain.disconnect();
  };
  osc.start(t0);
  osc.stop(t0 + duration + 0.01);
}

export function playTimerChime(preset: TimerSoundPreset = "beep") {
  try {
    if (typeof navigator !== "undefined" && typeof navigator.vibrate === "function") {
      navigator.vibrate(preset === "pulse" ? [100, 60, 100, 60, 140] : [140, 60, 140]);
    }
    const ctx = getAudioContext();
    if (!ctx) return;

    if (preset === "bell") {
      // Metallic boxing bell with bright inharmonic overtones
      scheduleTone(ctx, "triangle", 740, 0, 0.75, 0.18);
      scheduleTone(ctx, "sine", 1480, 0, 0.55, 0.1);
      scheduleTone(ctx, "sine", 2217, 0, 0.35, 0.06);
      scheduleTone(ctx, "triangle", 740, 0.22, 0.65, 0.14);
    } else if (preset === "chime") {
      // Soft ascending major triad
      scheduleTone(ctx, "sine", 523.25, 0, 0.35, 0.11);
      scheduleTone(ctx, "sine", 659.25, 0.12, 0.38, 0.11);
      scheduleTone(ctx, "sine", 783.99, 0.24, 0.45, 0.12);
    } else if (preset === "pulse") {
      // Energetic triple pulse
      scheduleTone(ctx, "square", 880, 0, 0.1, 0.08);
      scheduleTone(ctx, "square", 880, 0.14, 0.1, 0.08);
      scheduleTone(ctx, "square", 1174.66, 0.28, 0.22, 0.1);
    } else {
      // Classic IronLog dual-tone digital beep
      scheduleTone(ctx, "sine", 880, 0, 0.14, 0.12);
      scheduleTone(ctx, "sine", 1174.66, 0.12, 0.26, 0.12);
    }
  } catch {
    // Ignore audio context errors when autoplay is blocked
  }
}

function sendRestNotification(label: string | null) {
  try {
    if (typeof Notification === "undefined") return;
    const body = label
      ? `Next up: ${label}`
      : "Rest interval finished — ready for your next set!";
    if (Notification.permission === "granted") {
      new Notification("Rest Complete — IronLog", { body });
    } else if (Notification.permission === "default") {
      void Notification.requestPermission().then((perm) => {
        if (perm === "granted") {
          new Notification("Rest Complete — IronLog", { body });
        }
      });
    }
  } catch {
    // Ignore notification errors in restricted WebViews
  }
}

export const useTimerStore = create<TimerState>((set, get) => ({
  isRunning: false,
  isPaused: false,
  totalSeconds: 0,
  remainingSeconds: 0,
  endsAtMs: null,
  label: null,

  start: (seconds, label) => {
    const clamped = Math.max(5, Math.round(seconds));
    set({
      isRunning: true,
      isPaused: false,
      totalSeconds: clamped,
      remainingSeconds: clamped,
      endsAtMs: Date.now() + clamped * 1000,
      label: label ?? null,
    });
  },

  pause: () => {
    const { isRunning, isPaused, endsAtMs, remainingSeconds } = get();
    if (!isRunning || isPaused) return;
    const rem = endsAtMs
      ? Math.max(1, Math.ceil((endsAtMs - Date.now()) / 1000))
      : remainingSeconds;
    set({ isPaused: true, remainingSeconds: rem, endsAtMs: null });
  },

  resume: () => {
    const { isRunning, isPaused, remainingSeconds } = get();
    if (!isRunning || !isPaused) return;
    const rem = Math.max(1, remainingSeconds);
    set({
      isPaused: false,
      remainingSeconds: rem,
      endsAtMs: Date.now() + rem * 1000,
    });
  },

  togglePause: () => {
    if (get().isPaused) {
      get().resume();
    } else {
      get().pause();
    }
  },

  adjust: (deltaSeconds) => {
    const { isRunning, isPaused, endsAtMs, totalSeconds, remainingSeconds } = get();
    if (!isRunning) return;
    if (isPaused || !endsAtMs) {
      const nextRem = Math.max(1, remainingSeconds + deltaSeconds);
      set({
        remainingSeconds: nextRem,
        totalSeconds: Math.max(totalSeconds, nextRem),
      });
      return;
    }
    const nextEnd = Math.max(Date.now() + 1000, endsAtMs + deltaSeconds * 1000);
    const nextRem = Math.ceil((nextEnd - Date.now()) / 1000);
    set({
      endsAtMs: nextEnd,
      remainingSeconds: nextRem,
      totalSeconds: Math.max(totalSeconds, nextRem),
    });
  },

  stop: () =>
    set({
      isRunning: false,
      isPaused: false,
      totalSeconds: 0,
      remainingSeconds: 0,
      endsAtMs: null,
      label: null,
    }),

  tick: (playSound = true, notifyDesktop = true, soundPreset = "beep") => {
    const { isRunning, isPaused, endsAtMs, label } = get();
    if (!isRunning || isPaused || !endsAtMs) return;
    const remaining = Math.ceil((endsAtMs - Date.now()) / 1000);
    if (remaining <= 0) {
      if (playSound) playTimerChime(soundPreset);
      if (notifyDesktop) sendRestNotification(label);
      set({
        isRunning: false,
        isPaused: false,
        totalSeconds: 0,
        remainingSeconds: 0,
        endsAtMs: null,
        label: null,
      });
    } else {
      set({ remainingSeconds: remaining });
    }
  },
}));
