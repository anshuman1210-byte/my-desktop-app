export function ViewSkeleton() {
  return (
    <div className="mx-auto max-w-6xl animate-pulse space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-2">
          <div className="h-6 w-44 rounded-lg bg-slate-200 dark:bg-slate-800" />
          <div className="h-3.5 w-64 rounded-md bg-slate-200/70 dark:bg-slate-800/70" />
        </div>
        <div className="flex gap-2">
          <div className="h-8 w-24 rounded-lg bg-slate-200 dark:bg-slate-800" />
          <div className="h-8 w-24 rounded-lg bg-slate-200 dark:bg-slate-800" />
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {[0, 1, 2, 3].map((i) => (
          <div
            key={i}
            className="h-24 rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800/80 dark:bg-[#131822]"
          >
            <div className="h-3 w-20 rounded bg-slate-200 dark:bg-slate-800" />
            <div className="mt-3 h-6 w-24 rounded bg-slate-200 dark:bg-slate-800" />
            <div className="mt-2 h-2.5 w-16 rounded bg-slate-200/70 dark:bg-slate-800/70" />
          </div>
        ))}
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <div className="h-64 rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800/80 dark:bg-[#131822]">
          <div className="h-4 w-36 rounded bg-slate-200 dark:bg-slate-800" />
          <div className="mt-4 h-44 rounded-lg bg-slate-100 dark:bg-slate-800/50" />
        </div>
        <div className="h-64 rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800/80 dark:bg-[#131822]">
          <div className="h-4 w-40 rounded bg-slate-200 dark:bg-slate-800" />
          <div className="mt-4 h-44 rounded-lg bg-slate-100 dark:bg-slate-800/50" />
        </div>
      </div>
    </div>
  );
}
