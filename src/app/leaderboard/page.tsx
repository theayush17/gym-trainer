"use client";

import { Suspense, useCallback, useEffect, useMemo, useState } from "react";
import { Flame, PlusCircle, Trophy } from "lucide-react";
import { AppShell } from "@/components/app-shell";
import { UserAvatar } from "@/components/user-avatar";
import { useRouteProtection } from "@/hooks/use-route-protection";
import type {
  LeaderboardEntry,
  MuscleGroup,
  RawPrEquipment,
} from "@/lib/auth";
import { getPlanLevelLabel } from "@/lib/content";
import {
  classifyExercise,
  fetchLeaderboardEntries,
  formatPrDisplay,
  getAvailableEquipmentTypes,
  getEquipmentLabel,
  getFilteredRawExercises,
  getMonthlyWorkoutsCount,
  getMuscleGroupLabel,
  MUSCLE_GROUPS,
  rankLeaderboardByPr,
  saveRawPersonalRecord,
  type RawPrExerciseOption,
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
  const [muscleFilter, setMuscleFilter] = useState<"all" | MuscleGroup | null>(null);
  const [equipmentFilter, setEquipmentFilter] = useState<"all" | RawPrEquipment | null>(null);
  const [liftFilter, setLiftFilter] = useState<string | null>(null);

  const [prModalOpen, setPrModalOpen] = useState(false);
  const [prCategoryFilter, setPrCategoryFilter] = useState<"all" | MuscleGroup | null>(null);
  const [prEquipmentFilter, setPrEquipmentFilter] = useState<"all" | RawPrEquipment | null>(null);
  const [selectedExercise, setSelectedExercise] = useState<RawPrExerciseOption | null>(null);
  const [prWeight, setPrWeight] = useState("");
  const [prReps, setPrReps] = useState("1");
  const [prDurationSeconds, setPrDurationSeconds] = useState("");
  const [savingPr, setSavingPr] = useState(false);

  const loadRows = useCallback(async () => {
    setFetching(true);
    try {
      const rows = await fetchLeaderboardEntries(profile, user?.uid);
      setEntries(rows);
    } finally {
      setFetching(false);
    }
  }, [profile, user]);

  useEffect(() => {
    if (loading || !canRender) return;
    void loadRows();
  }, [canRender, loadRows, loading]);

  const openPrModal = () => {
    setPrCategoryFilter(null);
    setPrEquipmentFilter(null);
    setSelectedExercise(null);
    setPrWeight("");
    setPrReps("1");
    setPrDurationSeconds("");
    setPrModalOpen(true);
  };

  const availableEquipmentTypes = useMemo(() => {
    if (muscleFilter === null) return [] as RawPrEquipment[];
    return getAvailableEquipmentTypes(muscleFilter);
  }, [muscleFilter]);

  const availableLiftChips = useMemo(() => {
    if (muscleFilter === null || equipmentFilter === null) return [] as string[];
    const names = new Set<string>(
      getFilteredRawExercises(muscleFilter, equipmentFilter).map((ex) => ex.name)
    );
    for (const entry of entries) {
      for (const pr of Object.values(entry.personalRecords || {})) {
        if (!pr.exerciseName) continue;
        const classified = classifyExercise(
          pr.exerciseName,
          pr.equipment,
          pr.muscleGroup
        );
        if (!classified.prEligible) continue;
        if (muscleFilter !== "all" && classified.muscleGroup !== muscleFilter) continue;
        if (equipmentFilter !== "all" && classified.equipment !== equipmentFilter) continue;
        names.add(pr.exerciseName);
      }
    }
    return ["all", ...Array.from(names)];
  }, [entries, equipmentFilter, muscleFilter]);

  const handleSelectMuscleFilter = (nextCat: "all" | MuscleGroup) => {
    setMuscleFilter(nextCat);
    setEquipmentFilter(null);
    setLiftFilter(null);
  };

  const handleSelectEquipmentFilter = (nextEq: "all" | RawPrEquipment) => {
    setEquipmentFilter(nextEq);
    setLiftFilter(null);
  };

  const modalEquipmentTypes = useMemo(() => {
    if (prCategoryFilter === null) return [] as RawPrEquipment[];
    return getAvailableEquipmentTypes(prCategoryFilter);
  }, [prCategoryFilter]);

  const modalExercises = useMemo(() => {
    if (prCategoryFilter === null || prEquipmentFilter === null) {
      return [] as RawPrExerciseOption[];
    }
    return getFilteredRawExercises(prCategoryFilter, prEquipmentFilter);
  }, [prCategoryFilter, prEquipmentFilter]);

  const applyModalExercise = (ex: RawPrExerciseOption) => {
    setSelectedExercise(ex);
    if (ex.metricType === "reps_only" || ex.metricType === "duration") {
      setPrWeight("");
    }
  };

  const handleSelectModalCategory = (nextCat: "all" | MuscleGroup) => {
    setPrCategoryFilter(nextCat);
    setPrEquipmentFilter(null);
    setSelectedExercise(null);
  };

  const handleSelectModalEquipment = (nextEq: "all" | RawPrEquipment) => {
    setPrEquipmentFilter(nextEq);
    setSelectedExercise(null);
  };

  const prRankings = useMemo(
    () =>
      rankLeaderboardByPr(entries, {
        muscleFilter: muscleFilter ?? "all",
        equipmentFilter: equipmentFilter ?? "all",
        liftFilter: liftFilter ?? "all",
      }),
    [entries, equipmentFilter, liftFilter, muscleFilter]
  );

  const handleSaveRawPr = async () => {
    if (!user?.uid || !selectedExercise) return;
    setSavingPr(true);
    try {
      const saved = await saveRawPersonalRecord(user.uid, profile, {
        exerciseName: selectedExercise.name,
        equipment: selectedExercise.equipment,
        muscleGroup: selectedExercise.muscleGroup,
        metricType: selectedExercise.metricType,
        weight: Number(prWeight) || 0,
        reps: Number(prReps) || 0,
        durationSeconds: Number(prDurationSeconds) || 0,
      });
      await refreshProfile();
      await loadRows();
      setPrModalOpen(false);
      setPrCategoryFilter(null);
      setPrEquipmentFilter(null);
      setSelectedExercise(null);
      setPrWeight("");
      setPrReps("1");
      setPrDurationSeconds("");
      const formatted = formatPrDisplay(saved);
      notifySuccess(`PR saved: ${saved.exerciseName} (${formatted.primary})`);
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
            onClick={openPrModal}
            className="dark-button-primary inline-flex items-center gap-2 px-4 py-2 text-xs font-bold"
          >
            <PlusCircle className="h-4 w-4" />
            Log Raw PR
          </button>
        </div>

        {viewMode === "pr" ? (
          <section className="panel-surface space-y-4">
            <div>
              <p className="text-xs font-bold uppercase tracking-widest text-rose-500">
                Barbell, Dumbbell, Plates & Free Body
              </p>
              <h2 className="heading-primary mt-1 text-2xl font-bold">
                Highest Raw PR Rankings
              </h2>
              <p className="text-muted text-xs">
                Select muscle category, then equipment type, then lift. Machine weights are excluded.
              </p>
            </div>

            {/* 1. Muscle Category Filter */}
            <div className="flex flex-wrap gap-2">
              {(["all", ...MUSCLE_GROUPS.map((m) => m.key)] as const).map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => handleSelectMuscleFilter(cat)}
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

            {/* 2. Equipment Type Filter (shown after Muscle Category chosen) */}
            {muscleFilter !== null ? (
              <div className="inline-flex flex-wrap rounded-xl border border-slate-200 p-1 dark:border-gray-800">
                {(
                  [
                    { key: "all" as const, label: "All Types" },
                    ...availableEquipmentTypes.map((eq) => ({
                      key: eq,
                      label: getEquipmentLabel(eq),
                    })),
                  ]
                ).map((eq) => (
                  <button
                    key={eq.key}
                    type="button"
                    onClick={() => handleSelectEquipmentFilter(eq.key)}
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
            ) : (
              <p className="text-muted text-xs italic">
                Choose a muscle category above to select equipment type and specific lifts.
              </p>
            )}

            {/* 3. Specific Lift Filter (shown after Equipment Type chosen) */}
            {muscleFilter !== null && equipmentFilter !== null ? (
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
            ) : null}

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
                        <UserAvatar
                          name={row.name}
                          photoUrl={row.photoUrl}
                          sizeClass="h-9 w-9"
                          textClass="text-xs"
                        />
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
                          {formatPrDisplay(row.bestPr).primary}
                        </p>
                        <p className="text-muted text-[11px]">
                          {formatPrDisplay(row.bestPr).secondary}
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
                        <UserAvatar
                          name={entry.name}
                          photoUrl={entry.photoUrl}
                          sizeClass="h-9 w-9"
                          textClass="text-xs"
                        />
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
          <div className="relative z-10 max-h-[88vh] w-full max-w-lg space-y-4 overflow-y-auto rounded-2xl border border-gray-800 bg-gray-900 p-6">
            <div>
              <h3 className="text-lg font-bold text-white">Log Raw PR</h3>
              <p className="mt-1 text-xs text-gray-400">
                Choose a muscle category and equipment type to view its sub-category exercises. Machine weights are excluded.
              </p>
            </div>

            <div className="space-y-1.5">
              <p className="text-xs font-semibold text-gray-400">1. Muscle Category</p>
              <div className="flex flex-wrap gap-1.5">
                {(["all", ...MUSCLE_GROUPS.map((m) => m.key)] as const).map((cat) => (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => handleSelectModalCategory(cat)}
                    className={`rounded-full px-3 py-1 text-xs font-semibold ${
                      prCategoryFilter === cat
                        ? "bg-rose-600 text-white"
                        : "bg-gray-800 text-gray-300"
                    }`}
                  >
                    {cat === "all" ? "All Muscles" : getMuscleGroupLabel(cat)}
                  </button>
                ))}
              </div>
            </div>

            {prCategoryFilter !== null ? (
              <div className="space-y-1.5">
                <p className="text-xs font-semibold text-gray-400">2. Equipment Type</p>
                <div className="flex flex-wrap gap-1.5">
                  {(
                    [
                      { key: "all" as const, label: "All Types" },
                      ...modalEquipmentTypes.map((eq) => ({
                        key: eq,
                        label: getEquipmentLabel(eq),
                      })),
                    ]
                  ).map((eq) => (
                    <button
                      key={eq.key}
                      type="button"
                      onClick={() => handleSelectModalEquipment(eq.key)}
                      className={`rounded-xl px-3.5 py-2 text-xs font-bold ${
                        prEquipmentFilter === eq.key
                          ? "bg-emerald-600 text-white"
                          : "bg-gray-800 text-gray-300"
                      }`}
                    >
                      {eq.label}
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              <p className="text-xs italic text-gray-400">
                Step 1: Choose a muscle category to select equipment type.
              </p>
            )}

            {prCategoryFilter !== null && prEquipmentFilter !== null ? (
              <div className="space-y-1.5">
                <p className="text-xs font-semibold text-gray-400">
                  3. Exercise Sub-Category ({modalExercises.length})
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {modalExercises.map((ex) => (
                    <button
                      key={ex.name}
                      type="button"
                      onClick={() => applyModalExercise(ex)}
                      className={`rounded-lg px-2.5 py-1 text-xs ${
                        selectedExercise?.name === ex.name
                          ? "border border-rose-500/40 bg-rose-500/20 font-semibold text-rose-300"
                          : "bg-gray-800 text-gray-400"
                      }`}
                    >
                      {ex.name}
                    </button>
                  ))}
                </div>
              </div>
            ) : prCategoryFilter !== null ? (
              <p className="text-xs italic text-gray-400">
                Step 2: Choose an equipment type to select an exercise.
              </p>
            ) : null}

            {selectedExercise ? (
              selectedExercise.metricType === "duration" ||
              selectedExercise.metricType === "weighted_duration" ? (
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  {selectedExercise.metricType === "weighted_duration" ? (
                    <input
                      type="number"
                      step="0.5"
                      value={prWeight}
                      onChange={(e) => setPrWeight(e.target.value)}
                      placeholder="Added Weight (kg)"
                      className="dark-input w-full"
                    />
                  ) : null}
                  <input
                    type="number"
                    value={prDurationSeconds}
                    onChange={(e) => setPrDurationSeconds(e.target.value)}
                    placeholder="Plank Time (seconds, e.g. 120)"
                    className="dark-input w-full"
                  />
                </div>
              ) : selectedExercise.metricType === "reps_only" ? (
                <div className="grid grid-cols-2 gap-3">
                  <input
                    type="number"
                    value={prReps}
                    onChange={(e) => setPrReps(e.target.value)}
                    placeholder="Total Reps (e.g. 40)"
                    className="dark-input w-full"
                  />
                  <input
                    type="number"
                    step="0.5"
                    value={prWeight}
                    onChange={(e) => setPrWeight(e.target.value)}
                    placeholder="Extra kg (optional)"
                    className="dark-input w-full"
                  />
                </div>
              ) : (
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
              )
            ) : prCategoryFilter !== null && prEquipmentFilter !== null ? (
              <p className="text-xs italic text-gray-400">
                Step 3: Pick an exercise above to enter your PR.
              </p>
            ) : null}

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
                disabled={savingPr || !selectedExercise}
                onClick={() => void handleSaveRawPr()}
                className="dark-button-primary flex-1 py-2.5 text-xs font-semibold disabled:opacity-50"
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
