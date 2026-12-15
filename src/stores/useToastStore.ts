import { create } from "zustand";

export type ToastVariant = "success" | "info" | "pr" | "error";

export interface ToastItem {
  id: string;
  variant: ToastVariant;
  title: string;
  description?: string;
}

interface ToastStoreState {
  toasts: ToastItem[];
  push: (item: Omit<ToastItem, "id">, durationMs?: number) => string;
  dismiss: (id: string) => void;
}

let seq = 0;

export const useToastStore = create<ToastStoreState>((set) => ({
  toasts: [],

  push: (item, durationMs) => {
    const id = `toast-${Date.now()}-${++seq}`;
    const ttl =
      durationMs ?? (item.variant === "error" || item.variant === "pr" ? 4500 : 3000);
    set((state) => ({
      toasts: [...state.toasts.slice(-2), { ...item, id }],
    }));
    if (ttl > 0 && typeof window !== "undefined") {
      window.setTimeout(() => {
        set((state) => ({
          toasts: state.toasts.filter((t) => t.id !== id),
        }));
      }, ttl);
    }
    return id;
  },

  dismiss: (id) =>
    set((state) => ({
      toasts: state.toasts.filter((t) => t.id !== id),
    })),
}));

export const toast = {
  success: (title: string, description?: string) =>
    useToastStore.getState().push({ variant: "success", title, description }),
  info: (title: string, description?: string) =>
    useToastStore.getState().push({ variant: "info", title, description }),
  pr: (title: string, description?: string) =>
    useToastStore.getState().push({ variant: "pr", title, description }, 4800),
  error: (title: string, description?: string) =>
    useToastStore.getState().push({ variant: "error", title, description }, 5000),
};
