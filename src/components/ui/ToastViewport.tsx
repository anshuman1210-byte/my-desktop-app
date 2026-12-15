import { AlertCircle, CheckCircle2, Sparkles, Trophy, X } from "lucide-react";
import { ToastVariant, useToastStore } from "../../stores/useToastStore";

const VARIANT_STYLES: Record<
  ToastVariant,
  { border: string; iconBg: string; iconColor: string; Icon: typeof CheckCircle2 }
> = {
  success: {
    border: "border-emerald-500/35",
    iconBg: "bg-emerald-500/15",
    iconColor: "text-emerald-500",
    Icon: CheckCircle2,
  },
  info: {
    border: "border-blue-500/35",
    iconBg: "bg-blue-500/15",
    iconColor: "text-blue-500",
    Icon: Sparkles,
  },
  pr: {
    border: "border-amber-500/45",
    iconBg: "bg-amber-500/15",
    iconColor: "text-amber-500",
    Icon: Trophy,
  },
  error: {
    border: "border-rose-500/40",
    iconBg: "bg-rose-500/15",
    iconColor: "text-rose-500",
    Icon: AlertCircle,
  },
};

export function ToastViewport() {
  const toasts = useToastStore((s) => s.toasts);
  const dismiss = useToastStore((s) => s.dismiss);
  const pause = useToastStore((s) => s.pause);
  const resume = useToastStore((s) => s.resume);

  if (toasts.length === 0) return null;

  return (
    <div
      aria-live="polite"
      className="pointer-events-none fixed inset-x-3 top-[calc(env(safe-area-inset-top,0px)+3.75rem)] z-50 flex flex-col gap-2 md:inset-x-auto md:bottom-5 md:right-5 md:top-auto md:w-88"
    >
      {toasts.map((item) => {
        const style = VARIANT_STYLES[item.variant];
        const Icon = style.Icon;
        return (
          <div
            key={item.id}
            role="status"
            onMouseEnter={() => pause(item.id)}
            onMouseLeave={() => resume(item.id)}
            className={`animate-toast-in pointer-events-auto flex items-start gap-2.5 rounded-xl border ${style.border} bg-white/95 px-3.5 py-2.5 shadow-xl backdrop-blur-md dark:bg-[#131822]/95`}
          >
            <div
              className={`mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg ${style.iconBg} ${style.iconColor}`}
            >
              <Icon className="h-4 w-4" />
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                {item.title}
              </p>
              {item.description && (
                <p className="mt-0.5 line-clamp-2 text-[11px] leading-snug text-slate-500 dark:text-slate-400">
                  {item.description}
                </p>
              )}
              {item.action && (
                <button
                  type="button"
                  onClick={() => {
                    item.action?.onClick();
                    dismiss(item.id);
                  }}
                  className="mt-1.5 rounded-md bg-blue-600/10 px-2 py-0.5 text-[11px] font-semibold text-blue-600 transition hover:bg-blue-600 hover:text-white dark:text-blue-400 dark:hover:bg-blue-600 dark:hover:text-white"
                >
                  {item.action.label}
                </button>
              )}
            </div>
            <button
              type="button"
              onClick={() => dismiss(item.id)}
              aria-label="Dismiss notification"
              className="shrink-0 rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600 dark:hover:bg-slate-800 dark:hover:text-slate-200"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        );
      })}
    </div>
  );
}
