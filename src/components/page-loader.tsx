"use client";

export function PageLoader({ label }: { label: string }) {
  return (
    <main className="flex min-h-screen flex-col items-center justify-center gap-5 px-4">
      <div className="relative flex h-24 w-24 items-center justify-center">
        <span className="absolute inset-0 animate-ping rounded-3xl bg-amber-400/20" />
        <span className="absolute inset-2 animate-pulse rounded-3xl bg-purple-600/20" />
        <div className="relative flex h-16 w-16 items-center justify-center rounded-2xl border border-amber-400/35 bg-[#09090D] p-2.5 shadow-xl">
          <img
            src="/eco-gym-logo.png"
            alt="Eco Gym"
            className="h-full w-full object-contain"
          />
        </div>
      </div>
      <div className="text-center">
        <p className="bg-gradient-to-r from-purple-400 via-rose-300 to-amber-400 bg-clip-text text-xs font-extrabold uppercase tracking-[0.26em] text-transparent">
          Eco Gym
        </p>
        <p className="mt-1.5 text-sm font-medium text-slate-600 dark:text-gray-400">
          {label}
        </p>
      </div>
    </main>
  );
}
