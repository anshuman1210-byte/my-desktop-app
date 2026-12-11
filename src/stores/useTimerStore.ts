import { create } from "zustand";

interface TimerState {
  isRunning: boolean;
  totalSeconds: number;
  remainingSeconds: number;
  endsAtMs: number | null;
  label: string | null;
  start: (seconds: number, label?: string) => void;
  adjust: (deltaSeconds: number) => void;
  stop: () => void;
  tick: (playSound?: boolean, notifyDesktop?: boolean) => void;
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

function playChime() {
  try {
    const ctx = getAudioContext();
    if (!ctx) return;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(880, ctx.currentTime);
    osc.frequency.setValueAtTime(1174.66, ctx.currentTime + 0.12);
    gain.gain.setValueAtTime(0.12, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.35);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.onended = () => {
      osc.disconnect();
      gain.disconnect();
    };
    osc.start();
    osc.stop(ctx.currentTime + 0.35);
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
  totalSeconds: 0,
  remainingSeconds: 0,
  endsAtMs: null,
  label: null,

  start: (seconds, label) => {
    const clamped = Math.max(5, Math.round(seconds));
    set({
      isRunning: true,
      totalSeconds: clamped,
      remainingSeconds: clamped,
      endsAtMs: Date.now() + clamped * 1000,
      label: label ?? null,
    });
  },

  adjust: (deltaSeconds) => {
    const { isRunning, endsAtMs, totalSeconds } = get();
    if (!isRunning || !endsAtMs) return;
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
      totalSeconds: 0,
      remainingSeconds: 0,
      endsAtMs: null,
      label: null,
    }),

  tick: (playSound = true, notifyDesktop = true) => {
    const { isRunning, endsAtMs, label } = get();
    if (!isRunning || !endsAtMs) return;
    const rem = Math.ceil((endsAtMs - Date.now()) / 1000);
    if (rem <= 0) {
      if (playSound) playChime();
      if (notifyDesktop) sendRestNotification(label);
      set({
        isRunning: false,
        remainingSeconds: 0,
        endsAtMs: null,
      });
    } else {
      set({ remainingSeconds: rem });
    }
  },
}));
