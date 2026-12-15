import { create } from "zustand";

export type ToastVariant = "success" | "info" | "pr" | "error";

export interface ToastAction {
  label: string;
  onClick: () => void;
}

export interface ToastItem {
  id: string;
  variant: ToastVariant;
  title: string;
  description?: string;
  action?: ToastAction;
}

interface ToastStoreState {
  toasts: ToastItem[];
  push: (item: Omit<ToastItem, "id">, durationMs?: number) => string;
  dismiss: (id: string) => void;
  pause: (id: string) => void;
  resume: (id: string, remainingMs?: number) => void;
  clear: () => void;
}

let seq = 0;
const timers = new Map<string, ReturnType<typeof setTimeout>>();

function clearTimer(id: string) {
  const handle = timers.get(id);
  if (handle !== undefined) {
    clearTimeout(handle);
    timers.delete(id);
  }
}

export const useToastStore = create<ToastStoreState>((set, get) => ({
  toasts: [],

  push: (item, durationMs) => {
    const id = `toast-${Date.now()}-${++seq}`;
    const ttl =
      durationMs ?? (item.variant === "error" || item.variant === "pr" ? 4500 : 3000);
    set((state) => {
      const kept = state.toasts.slice(-2);
      const evicted = state.toasts.slice(0, Math.max(0, state.toasts.length - 2));
      for (const t of evicted) clearTimer(t.id);
      return { toasts: [...kept, { ...item, id }] };
    });
    if (ttl > 0) {
      const handle = setTimeout(() => {
        timers.delete(id);
        set((state) => ({
          toasts: state.toasts.filter((t) => t.id !== id),
        }));
      }, ttl);
      timers.set(id, handle);
    }
    return id;
  },

  dismiss: (id) => {
    clearTimer(id);
    set((state) => ({
      toasts: state.toasts.filter((t) => t.id !== id),
    }));
  },

  pause: (id) => {
    clearTimer(id);
  },

  resume: (id, remainingMs = 1800) => {
    const exists = get().toasts.some((t) => t.id === id);
    if (!exists || remainingMs <= 0) return;
    clearTimer(id);
    const handle = setTimeout(() => {
      timers.delete(id);
      set((state) => ({
        toasts: state.toasts.filter((t) => t.id !== id),
      }));
    }, remainingMs);
    timers.set(id, handle);
  },

  clear: () => {
    for (const id of timers.keys()) clearTimer(id);
    set({ toasts: [] });
  },
}));

export const toast = {
  success: (title: string, description?: string, action?: ToastAction) =>
    useToastStore.getState().push({ variant: "success", title, description, action }),
  info: (title: string, description?: string, action?: ToastAction) =>
    useToastStore.getState().push({ variant: "info", title, description, action }),
  pr: (title: string, description?: string, action?: ToastAction) =>
    useToastStore.getState().push({ variant: "pr", title, description, action }, 4800),
  error: (title: string, description?: string, action?: ToastAction) =>
    useToastStore.getState().push({ variant: "error", title, description, action }, 5000),
};
