import { useEffect } from "react";
import { Keyboard, X } from "lucide-react";

interface ShortcutsModalProps {
  onClose: () => void;
}

const SHORTCUT_GROUPS: {
  title: string;
  items: { keys: string[]; description: string }[];
}[] = [
  {
    title: "Global Navigation",
    items: [
      { keys: ["⌘K", "Ctrl+K"], description: "Open Quick Jump Command Palette" },
      { keys: ["?"], description: "Toggle this keyboard shortcuts sheet" },
      { keys: ["1", "–", "7"], description: "Switch tabs (Logger → Settings)" },
      { keys: ["Esc"], description: "Close open modals & menus" },
    ],
  },
  {
    title: "Workout Logger & Tools",
    items: [
      { keys: ["Enter"], description: "Save & complete the active set input" },
      { keys: ["←", "→"], description: "Slide Before / After comparison photo" },
    ],
  },
];

export function ShortcutsModal({ onClose }: ShortcutsModalProps) {
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label="Keyboard Shortcuts"
        className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl dark:border-slate-800 dark:bg-[#131822]"
      >
        <div className="flex items-center justify-between gap-2 border-b border-slate-100 pb-3 dark:border-slate-800">
          <div className="flex items-center gap-2">
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-blue-500/15 text-blue-500">
              <Keyboard className="h-4 w-4" />
            </span>
            <div>
              <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                Keyboard Shortcuts
              </h2>
              <p className="text-[11px] text-slate-500">
                Navigate IronLog faster without lifting your hands
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close shortcuts"
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-4 space-y-4">
          {SHORTCUT_GROUPS.map((group) => (
            <div key={group.title}>
              <h3 className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                {group.title}
              </h3>
              <ul className="space-y-2">
                {group.items.map((item) => (
                  <li
                    key={item.description}
                    className="flex items-center justify-between gap-3 rounded-lg bg-slate-50 px-3 py-2 text-xs dark:bg-[#0B0E14]"
                  >
                    <span className="text-slate-700 dark:text-slate-300">
                      {item.description}
                    </span>
                    <span className="flex shrink-0 items-center gap-1">
                      {item.keys.map((k, idx) =>
                        k === "–" ? (
                          <span key={idx} className="text-slate-400">
                            –
                          </span>
                        ) : (
                          <kbd
                            key={idx}
                            className="rounded border border-slate-200 bg-white px-1.5 py-0.5 font-mono text-[10px] font-semibold text-slate-700 shadow-2xs dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                          >
                            {k}
                          </kbd>
                        ),
                      )}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
