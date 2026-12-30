"use client";

import { Suspense, useCallback, useEffect, useMemo, useState } from "react";
import { Flame, PlusCircle, Trophy } from "lucide-react";
import { AppShell } from "@/components/app-shell";
import { useRouteProtection } from "@/hooks/use-route-protection";
import type { LeaderboardEntry, MuscleGroup, RawPrEquipment } from "@/lib/auth";
import { getPlanLevelLabel } from "@/lib/content";
import {
  fetchLeaderboardEntries,
  getEquipmentLabel,
  getMonthlyWorkoutsCount,
  getMuscleGroupLabel,
  MUSCLE_GROUPS,
  rankLeaderboardByPr,
  RAW_PR_PRESET_LIFTS,
  saveRawPersonalRecord,
} from "@/lib/fitness";
import { notifyError, notifySuccess } from "@/lib/toast";

export default function LeaderboardPage() {
  return (
    <Suspense fallback={<PageLoader label="Loading PR leaderboard..." />}>
      <LeaderboardPageContent />
    </Suspense>
  );
}

function LeaderboardPageContent() {
  const { user, profile, loading, canRender, refreshProfile } =
    useRouteProtection("authenticated");
  const [entries, setEntries] = useState<LeaderboardEntry[]>([]);
  const [fetching, setFetching] = useState(true);

  const [viewMode, setViewMode] = useState<"pr" | "consistency">("pr");
  const [muscleFilter, setMuscleFilter] = useState<"all" | MuscleGroup>("all");
  const [equipmentFilter, setEquipmentFilter] = useState<"all" | RawPrEquipment>("all");
  const [liftFilter, setLiftFilter] = useState<string>("all");

  const [prModalOpen, setPrModalOpen] = useState(false);
  const [prEquipment, setPrEquipment] = useState<RawPrEquipment>("barbell");
  const [prMuscle, setPrMuscle] = useState<MuscleGroup>("chest");
  const [prExerciseName, setPrExerciseName] = useState("Bench Press");
  const [prWeight, setPrWeight] = useState("");
  const [prReps, setPrReps] = useState("1");
  const [savingPr, setSavingPr] = useState(false);

  const loadRows = useCallback(async () => {
    setFetching(true);
    try {
      const rows = await fetchLeaderboardEntries(profile, user?.uid);
      setEntries(rows);
    } finally {
      setFetching(false);
    }
  }, [profile, user?.uid]);

  useEffect(() => {
    if (loading || !canRender) return;
    void loadRows();
  }, [canRender, loadRows, loading]);

  const availableLiftChips = useMemo(() => {
    const names = new Set<string>(RAW_PR_PRESET_LIFTS);
    for (const entry of entries) {
      for (const pr of Object.values(entry.personalRecords || {})) {
        if (pr.exerciseName) names.add(pr.exerciseName);
      }
    }
    return ["all", ...Array.from(names).slice(0, 12)];
  }, [entries]);

  const prRankings = useMemo(
    () =>
      rankLeaderboardByPr(entries, {
        muscleFilter,
        equipmentFilter,
        liftFilter,
      }),
    [entries, equipmentFilter, liftFilter, muscleFilter]
  );

  const handleSaveRawPr = async () => {
    if (!user?.uid) return;
    setSavingPr(true);
    try {
      const saved = await saveRawPersonalRecord(user.uid, profile, {
        exerciseName: prExerciseName,
        equipment: prEquipment,
        muscleGroup: prMuscle,
        weight: Number(prWeight),
        reps: Number(prReps) || 1,
      });
      await refreshProfile();
      await loadRows();
      setPrModalOpen(false);
      setPrWeight("");
      setPrReps("1");
      notifySuccess(
        `Raw PR saved: ${saved.exerciseName} (${saved.maxWeight} kg × ${saved.maxReps})`
      );
    } catch (error) {
      notifyError(error instanceof Error ? error.message : "Could not save PR");
    } finally {
      setSavingPr(false);
    }
  };

  if (loading || !canRender) {
    return <PageLoader label="Loading PR leaderboard..." />;
  }

  const myWorkoutsThisMonth = getMonthlyWorkoutsCount(profile);
  const challengeGoal = 20;
  const challengePct = Math.min(
    100,
    Math.round((myWorkoutsThisMonth / challengeGoal) * 100)
  );

  return (
    <AppShell title="PR Leaderboard">
      <div className="mx-auto max-w-4xl space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="inline-flex rounded-full border border-slate-200 bg-white p-1 dark:border-gray-800 dark:bg-gray-900">
            <button
              type="button"
              onClick={() => setViewMode("pr")}
              className={`rounded-full px-4 py-1.5 text-xs font-bold ${
                viewMode === "pr"
                  ? "bg-rose-600 text-white"
                  : "text-slate-600 dark:text-gray-300"
              }`}
            >
              🏆 PR Rankings
            </button>
            <button
              type="button"
              onClick={() => setViewMode("consistency")}
              className={`rounded-full px-4 py-1.5 text-xs font-bold ${
                viewMode === "consistency"
                  ? "bg-rose-600 text-white"
                  : "text-slate-600 dark:text-gray-300"
              }`}
            >
              🔥 Consistency
            </button>
          </div>

          <button
            type="button"
            onClick={() => setPrModalOpen(true)}
            className="dark-button-primary inline-flex items-center gap-2 px-4 py-2 text-xs font-bold"
          >
            <PlusCircle className="h-4 w-4" />
            Log Raw PR (Barbell / Dumbbell)
          </button>
        </div>

        {viewMode === "pr" ? (
          <section className="panel-surface space-y-4">
            <div>
              <p className="text-xs font-bold uppercase tracking-widest text-rose-500">
                Barbell & Dumbbell Only
              </p>
              <h2 className="heading-primary mt-1 text-2xl font-bold">
                Highest Raw PR Rankings
              </h2>
              <p className="text-muted text-xs">
                Filter by muscle category, equipment, or lift. Machine weights are excluded.
              </p>
            </div>

            {/* Muscle Category Filter */}
            <div className="flex flex-wrap gap-2">
              {(["all", ...MUSCLE_GROUPS.map((m) => m.key)] as const).map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setMuscleFilter(cat)}
                  className={`rounded-full px-3.5 py-1.5 text-xs font-semibold ${
                    muscleFilter === cat
                      ? "bg-rose-600 text-white"
                      : "border border-slate-200 dark:border-gray-800"
                  }`}
                >
                  {cat === "all" ? "All Muscles" : getMuscleGroupLabel(cat)}
                </button>
              ))}
            </div>

            {/* Equipment Filter */}
            <div className="inline-flex rounded-xl border border-slate-200 p-1 dark:border-gray-800">
              {(
                [
                  { key: "all", label: "All Raw" },
                  { key: "barbell", label: "Barbell" },
                  { key: "dumbbell", label: "Dumbbell" },
                ] as const
              ).map((eq) => (
                <button
                  key={eq.key}
                  type="button"
                  onClick={() => setEquipmentFilter(eq.key)}
                  className={`rounded-lg px-4 py-1.5 text-xs font-semibold ${
                    equipmentFilter === eq.key
                      ? "bg-emerald-500/20 text-emerald-500"
                      : "text-slate-600 dark:text-gray-400"
                  }`}
                >
                  {eq.label}
                </button>
              ))}
            </div>

            {/* Specific Lift Filter */}
            <div className="flex flex-wrap gap-2">
              {availableLiftChips.map((lift) => (
                <button
                  key={lift}
                  type="button"
                  onClick={() => setLiftFilter(lift)}
                  className={`rounded-lg px-3 py-1 text-xs font-semibold ${
                    liftFilter === lift
                      ? "border border-rose-500/50 bg-rose-500/15 text-rose-500"
                      : "bg-slate-100 text-slate-600 dark:bg-gray-900 dark:text-gray-400"
                  }`}
                >
                  {lift === "all" ? "All Lifts" : lift}
                </button>
              ))}
            </div>

            {fetching ? (
              <div className="panel-muted px-4 py-3 text-sm">Loading PR rankings...</div>
            ) : prRankings.length === 0 ? (
              <div className="panel-muted px-4 py-4 text-sm">
                No raw Barbell or Dumbbell PRs match this filter yet. Click &quot;Log Raw PR&quot; to add yours!
              </div>
            ) : (
              <div className="space-y-3">
                {prRankings.map((row, idx) => {
                  const isMe = row.uid === user?.uid;
                  return (
                    <div
                      key={`${row.uid}_${row.bestPr.exerciseName}`}
                      className={`dark-card flex items-center justify-between px-4 py-3.5 ${
                        isMe ? "border-rose-500/50 bg-rose-500/5" : ""
                      }`}
                    >
                      <div className="flex items-center gap-3">
                        <span className="flex h-8 w-8 items-center justify-center rounded-full bg-slate-100 text-xs font-bold dark:bg-gray-800">
                          #{idx + 1}
                        </span>
                        <div>
                          <p className="font-bold">
                            {row.name} {isMe ? "(You)" : ""}
                          </p>
                          <p className="text-muted text-xs">
                            {row.bestPr.exerciseName} •{" "}
                            {getEquipmentLabel(row.bestPr.equipment)} •{" "}
                            {getMuscleGroupLabel(row.bestPr.muscleGroup)}
                          </p>
                        </div>
                      </div>
                      <div className="text-right">
                        <p className="text-sm font-bold text-rose-500">
                          {row.bestPr.maxWeight} kg × {row.bestPr.maxReps}
                        </p>
                        <p className="text-muted text-[11px]">
                          1RM ~{row.bestPr.estimated1RM}kg
                        </p>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        ) : (
          <>
            <section className="panel-surface space-y-4">
              <div className="flex items-start justify-between gap-4">
                <div>
                  <p className="text-xs font-bold uppercase tracking-widest text-rose-500">
                    Monthly Challenge
                  </p>
                  <h2 className="heading-primary mt-1 text-2xl font-bold">
                    30-Day Consistency Challenge
                  </h2>
                  <p className="text-muted mt-1 text-sm">
                    Complete {challengeGoal} active training days this month
                  </p>
                </div>
                <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-500/15 px-3 py-1 text-xs font-bold text-amber-500">
                  <Flame className="h-3.5 w-3.5" />
                  {profile?.streak || 0}d streak
                </span>
              </div>

              <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-gray-800">
                <div
                  className="h-full rounded-full bg-rose-500 transition-all"
                  style={{ width: `${challengePct}%` }}
                />
              </div>
              <p className="text-sm font-semibold text-rose-500">
                {myWorkoutsThisMonth} / {challengeGoal} active days ({challengePct}%)
              </p>
            </section>

            <section className="panel-surface space-y-4">
              <div className="flex items-center gap-2">
                <Trophy className="h-5 w-5 text-amber-500" />
                <h2 className="heading-primary text-xl font-bold">Consistency Rankings</h2>
              </div>
              <div className="space-y-3">
                {entries.map((entry, idx) => {
                  const isMe = entry.uid === user?.uid;
                  return (
                    <div
                      key={entry.uid}
                      className={`dark-card flex items-center justify-between px-4 py-3.5 ${
                        isMe ? "border-rose-500/50 bg-rose-500/5" : ""
                      }`}
                    >
                      <div className="flex items-center gap-3">
                        <span className="flex h-8 w-8 items-center justify-center rounded-full bg-slate-100 text-xs font-bold dark:bg-gray-800">
                          #{idx + 1}
                        </span>
                        <div>
                          <p className="font-bold">
                            {entry.name} {isMe ? "(You)" : ""}
                          </p>
                          <p className="text-muted text-xs">
                            🔥 {entry.streak}d streak • {entry.monthlyWorkouts} active days •{" "}
                            {getPlanLevelLabel(entry.planLevel)}
                          </p>
                        </div>
                      </div>
                      <span className="text-sm font-bold text-rose-500">
                        {entry.monthlyPoints} pts
                      </span>
                    </div>
                  );
                })}
              </div>
            </section>
          </>
        )}
      </div>

      {prModalOpen ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div
            className="fixed inset-0 bg-black/60"
            onClick={() => !savingPr && setPrModalOpen(false)}
          />
          <div className="relative z-10 w-full max-w-md space-y-4 rounded-2xl border border-gray-800 bg-gray-900 p-6">
            <div>
              <h3 className="text-lg font-bold text-white">
                Log Raw PR (Barbell / Dumbbell Only)
              </h3>
              <p className="mt-1 text-xs text-gray-400">
                Machine and cable weights are excluded from PRs.
              </p>
            </div>

            <div className="flex gap-2">
              {(["barbell", "dumbbell"] as RawPrEquipment[]).map((eq) => (
                <button
                  key={eq}
                  type="button"
                  onClick={() => setPrEquipment(eq)}
                  className={`flex-1 rounded-xl py-2 text-xs font-bold ${
                    prEquipment === eq
                      ? "bg-rose-600 text-white"
                      : "bg-gray-800 text-gray-300"
                  }`}
                >
                  {eq === "barbell" ? "Barbell" : "Dumbbell"}
                </button>
              ))}
            </div>

            <div className="flex flex-wrap gap-1.5">
              {MUSCLE_GROUPS.map((m) => (
                <button
                  key={m.key}
                  type="button"
                  onClick={() => setPrMuscle(m.key)}
                  className={`rounded-full px-3 py-1 text-xs font-semibold ${
                    prMuscle === m.key
                      ? "bg-emerald-600 text-white"
                      : "bg-gray-800 text-gray-300"
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>

            <div className="flex flex-wrap gap-1.5">
              {RAW_PR_PRESET_LIFTS.map((lift) => (
                <button
                  key={lift}
                  type="button"
                  onClick={() => setPrExerciseName(lift)}
                  className={`rounded-lg px-2.5 py-1 text-xs ${
                    prExerciseName === lift
                      ? "bg-rose-500/20 text-rose-300 border border-rose-500/40"
                      : "bg-gray-800 text-gray-400"
                  }`}
                >
                  {lift}
                </button>
              ))}
            </div>

            <input
              type="text"
              value={prExerciseName}
              onChange={(e) => setPrExerciseName(e.target.value)}
              placeholder="Lift name (e.g. Bench Press)"
              className="dark-input w-full"
            />

            <div className="grid grid-cols-2 gap-3">
              <input
                type="number"
                step="0.5"
                value={prWeight}
                onChange={(e) => setPrWeight(e.target.value)}
                placeholder="Weight (kg)"
                className="dark-input w-full"
              />
              <input
                type="number"
                value={prReps}
                onChange={(e) => setPrReps(e.target.value)}
                placeholder="Reps"
                className="dark-input w-full"
              />
            </div>

            <div className="flex gap-2">
              <button
                type="button"
                disabled={savingPr}
                onClick={() => setPrModalOpen(false)}
                className="dark-button-secondary flex-1 py-2.5 text-xs font-semibold"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={savingPr}
                onClick={() => void handleSaveRawPr()}
                className="dark-button-primary flex-1 py-2.5 text-xs font-semibold"
              >
                {savingPr ? "Saving..." : "Save Raw PR"}
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </AppShell>
  );
}

function PageLoader({ label }: { label: string }) {
  return (
    <main className="flex min-h-[400px] w-full items-center justify-center p-6">
      <div className="panel-surface text-muted mx-auto max-w-md px-6 py-4 text-sm">{label}</div>
    </main>
  );
}
