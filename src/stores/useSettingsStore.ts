import { create } from "zustand";
import { AppSettings, ipc } from "../lib/ipc";

interface SettingsState {
  settings: AppSettings | null;
  loading: boolean;
  error: string | null;
  hydrate: (initial?: AppSettings) => Promise<void>;
  save: (next: AppSettings) => Promise<void>;
}

function applyThemeClass(theme: "dark" | "light") {
  const root = document.documentElement;
  if (theme === "dark") {
    root.classList.add("dark");
  } else {
    root.classList.remove("dark");
  }
}

export const useSettingsStore = create<SettingsState>((set) => ({
  settings: null,
  loading: false,
  error: null,

  hydrate: async (initial) => {
    if (initial) {
      applyThemeClass(initial.theme);
      set({ settings: initial, loading: false, error: null });
      return;
    }
    set({ loading: true, error: null });
    try {
      const settings = await ipc.getSettings();
      applyThemeClass(settings.theme);
      set({ settings, loading: false });
    } catch (err) {
      set({
        loading: false,
        error: err instanceof Error ? err.message : "Failed to load settings",
      });
    }
  },

  save: async (next) => {
    applyThemeClass(next.theme);
    set({ settings: next, error: null });
    try {
      const saved = await ipc.updateSettings(next);
      applyThemeClass(saved.theme);
      set({ settings: saved });
    } catch (err) {
      set({
        error: err instanceof Error ? err.message : "Failed to save settings",
      });
    }
  },
}));
