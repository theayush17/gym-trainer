"use client";

import { Suspense, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Flame, PanelRightOpen, Sparkles, X } from "lucide-react";
import { db } from "@/lib/firebase";
import { getPlanById, getPlanLabelFromLevel, getPlanLevelFromPlanId } from "@/lib/plans";
import { useRouteProtection } from "@/hooks/use-route-protection";
import type { ContentItem, ContentType } from "@/lib/content";
import {
  getBmiCategoryLabel,
  getContentTypeLabel,
  getPlanLevelLabel,
  getPublishedDays,
  isContentVisible,
} from "@/lib/content";
import {
  canRenewSubscription,
  getCurrentSubscriptionDay,
  getEffectiveSubscription,
  getExpiryCountdown,
  getSubscriptionExpiryDate,
  getSubscriptionStartDate,
  hasPendingRenewal,
  type DailyLog,
  type DietPreference,
  type FitnessGoal,
  type UserProfile,
  type WorkoutExerciseLog,
} from "@/lib/auth";
import { getBmiCategory } from "@/lib/bmi";
import {
  computeMacroTargets,
  computeNextStreak,
  DEFAULT_NOTIFICATION_PREFS,
  DEFAULT_WATER_TIMES,
  evaluateWorkoutAndPrs,
  getLocalDateKey,
  getTodayDailyLog,
  saveDailyLogPatch,
  saveNotificationPrefs,
  saveWorkoutSessionLog,
  toggleContentCompletion,
  updateNutritionPreferences,
} from "@/lib/fitness";
import { AppShell } from "@/components/app-shell";
import { UserAvatar } from "@/components/user-avatar";
import { notifyError, notifySuccess, notifyWarning } from "@/lib/toast";
import { ContentModal } from "@/components/content-modal";

type SectionFilter = "all" | ContentType;

const SECTION_TABS: { key: SectionFilter; label: string }[] = [
  { key: "all", label: "All" },
  { key: "workout", label: "Workouts" },
  { key: "diet", label: "Diet Plans" },
  { key: "tip", label: "Tips" },
];

export default function DashboardPage() {
  return (
    <Suspense fallback={<PageLoader label="Loading dashboard..." />}>
      <DashboardPageContent />
    </Suspense>
  );
}

function DashboardPageContent() {
  const router = useRouter();
  const { profile, loading, canRender, refreshProfile, patchProfileLocal, subscriptionState } =
    useRouteProtection("dashboard");
  const [contentItems, setContentItems] = useState<ContentItem[]>([]);
  const [allVisibleItems, setAllVisibleItems] = useState<ContentItem[]>([]);
  const [contentLoading, setContentLoading] = useState(true);
  const [selectedDay, setSelectedDay] = useState<number | "">("");
  const [sectionFilter, setSectionFilter] = useState<SectionFilter>("all");
  const [hubOpen, setHubOpen] = useState(false);
  const [activeModalItem, setActiveModalItem] = useState<ContentItem | null>(null);
  const [habitModal, setHabitModal] = useState<"water" | "steps" | "sleep" | null>(null);
  const [stepsInput, setStepsInput] = useState("");
  const [bedtimeInput, setBedtimeInput] = useState("23:00");
  const [wakeInput, setWakeInput] = useState("06:30");
  const [waterReminderEnabled, setWaterReminderEnabled] = useState(true);
  const [waterTimes, setWaterTimes] = useState<string[]>(DEFAULT_WATER_TIMES);
  const [newWaterTime, setNewWaterTime] = useState("09:30");

  const activeSubscription = getEffectiveSubscription(profile?.subscription);
  const activePlan = getPlanById(activeSubscription?.planId);
  const userPlanLevel =
    activeSubscription?.planLevel || getPlanLevelFromPlanId(activeSubscription?.planId);
  const derivedBmiCategory =
    profile?.bmiCategory || (profile?.bmi ? getBmiCategory(profile.bmi) : undefined);
  const computedSubscriptionDay = getCurrentSubscriptionDay(profile?.subscription);
  const currentDay = computedSubscriptionDay || (subscriptionState === "active" ? 1 : 0);
  const derivedStartDate = getSubscriptionStartDate(profile?.subscription);
  const expiryDate = getSubscriptionExpiryDate(profile?.subscription);
  const canRenew = canRenewSubscription(profile?.subscription);
  const publishedDays = useMemo(() => getPublishedDays(allVisibleItems), [allVisibleItems]);
  const workouts = contentItems.filter((item) => item.type === "workout");
  const diets = contentItems.filter((item) => item.type === "diet");
  const tips = contentItems.filter((item) => item.type === "tip");

  const todayLog = useMemo(() => getTodayDailyLog(profile), [profile]);
  const macroTargets = useMemo(
    () =>
      computeMacroTargets({
        weight: profile?.weight,
        height: profile?.height,
        bmiCategory: derivedBmiCategory,
        goal: profile?.fitnessGoal,
      }),
    [derivedBmiCategory, profile?.fitnessGoal, profile?.height, profile?.weight]
  );

  const nextFocusText = useMemo(() => {
    const pendingWorkout = workouts.find(
      (w) => !todayLog.completedContentIds.includes(w.id)
    );
    const pendingDiet = diets.find((d) => !todayLog.completedContentIds.includes(d.id));
    if (pendingWorkout) {
      return `Next up: ${pendingWorkout.title} • ${macroTargets.calories} kcal target`;
    }
    if (pendingDiet) {
      return `Workout done ✓ • Focus: ${macroTargets.protein}g protein & meal plan`;
    }
    if (contentItems.length > 0) {
      return "All daily goals completed today!";
    }
    return `Daily target: ${macroTargets.calories} kcal • ${macroTargets.protein}g protein`;
  }, [
    contentItems.length,
    diets,
    macroTargets.calories,
    macroTargets.protein,
    todayLog.completedContentIds,
    workouts,
  ]);

  const handleDayChange = (day: number) => {
    if (day > currentDay) {
      notifyWarning(`Day ${day} is an advance post. It will unlock on that day only.`);
      return;
    }
    setSelectedDay(day);
  };

  useEffect(() => {
    if (!currentDay || publishedDays.length === 0) {
      setSelectedDay("");
      return;
    }

    if (publishedDays.includes(currentDay)) {
      setSelectedDay(currentDay);
      return;
    }

    const latestUnlocked = [...publishedDays].reverse().find((d) => d <= currentDay);
    setSelectedDay(latestUnlocked ?? "");
  }, [currentDay, publishedDays]);

  useEffect(() => {
    if (loading || !canRender) {
      return;
    }

    if (!userPlanLevel || !derivedBmiCategory) {
      setContentItems([]);
      setAllVisibleItems([]);
      setContentLoading(false);
      return;
    }

    let active = true;

    const loadContent = async () => {
      setContentLoading(true);
      try {
        const { collection, getDocs } = await import("firebase/firestore");
        const snapshot = await getDocs(collection(db, "content"));
        if (!active) return;

        const visibleItems = snapshot.docs
          .map((doc) => ({
            id: doc.id,
            ...(doc.data() as Omit<ContentItem, "id">),
          }))
          .filter(
            (item) =>
              isContentVisible(item.createdAt) &&
              item.planLevel <= userPlanLevel &&
              (!item.bmiCategory || item.bmiCategory === derivedBmiCategory)
          )
          .sort((a, b) => {
            const firstTime = a.createdAt ? new Date(a.createdAt).getTime() : 0;
            const secondTime = b.createdAt ? new Date(b.createdAt).getTime() : 0;
            return secondTime - firstTime;
          });

        const items = selectedDay
          ? visibleItems.filter((item) => item.dayNumber === selectedDay)
          : [];

        setAllVisibleItems(visibleItems);
        setContentItems(items);
      } catch (error) {
        notifyError(error instanceof Error ? error.message : "Failed to load content");
      } finally {
        if (active) setContentLoading(false);
      }
    };

    void loadContent();
    return () => {
      active = false;
    };
  }, [canRender, derivedBmiCategory, loading, selectedDay, userPlanLevel]);

  const handleUpdateDailyLog = async (patch: Partial<DailyLog>) => {
    if (!profile?.uid) return;
    const todayKey = getLocalDateKey();
    const snapshotProfile = profile;

    patchProfileLocal((prev) => {
      if (!prev) return prev;
      const curDayLog = getTodayDailyLog(prev, todayKey);
      const nextDayLog: DailyLog = {
        ...curDayLog,
        ...patch,
        date: todayKey,
        updatedAt: new Date().toISOString(),
      };
      const hasActivity =
        nextDayLog.waterGlasses > 0 ||
        nextDayLog.stepsCount > 0 ||
        nextDayLog.sleepHours > 0 ||
        nextDayLog.completedContentIds.length > 0 ||
        nextDayLog.eatenMeals.length > 0;
      const nextStreak = hasActivity
        ? computeNextStreak(prev.streak, prev.lastActiveDate, todayKey)
        : prev.streak || 0;

      return {
        ...prev,
        streak: nextStreak,
        lastActiveDate: hasActivity ? todayKey : prev.lastActiveDate,
        dailyLogs: {
          ...(prev.dailyLogs || {}),
          [todayKey]: nextDayLog,
        },
      };
    });

    void saveDailyLogPatch(profile.uid, snapshotProfile, patch).catch(() => {
      void refreshProfile(true);
    });
  };

  const handleToggleComplete = async (item: ContentItem) => {
    if (!profile?.uid) return;
    const todayKey = getLocalDateKey();
    const snapshotProfile = profile;

    patchProfileLocal((prev) => {
      if (!prev) return prev;
      const curDayLog = getTodayDailyLog(prev, todayKey);
      const alreadyDone = curDayLog.completedContentIds.includes(item.id);
      const completedContentIds = alreadyDone
        ? curDayLog.completedContentIds.filter((id) => id !== item.id)
        : [...curDayLog.completedContentIds, item.id];
      const nextStreak =
        !alreadyDone || completedContentIds.length > 0
          ? computeNextStreak(prev.streak, prev.lastActiveDate, todayKey)
          : prev.streak || 0;

      return {
        ...prev,
        streak: !alreadyDone ? nextStreak : prev.streak,
        lastActiveDate: !alreadyDone ? todayKey : prev.lastActiveDate,
        dailyLogs: {
          ...(prev.dailyLogs || {}),
          [todayKey]: {
            ...curDayLog,
            completedContentIds,
            updatedAt: new Date().toISOString(),
          },
        },
      };
    });

    void toggleContentCompletion(profile.uid, snapshotProfile, item.id).catch(() => {
      void refreshProfile(true);
    });
  };

  const handleSaveWorkoutLog = async (
    item: ContentItem,
    exercises: WorkoutExerciseLog[]
  ) => {
    if (!profile?.uid) {
      return {
        totalVolume: 0,
        newPrExercises: [],
        skippedMachineExercises: [],
      };
    }
    const snapshotProfile = profile;
    const res = await saveWorkoutSessionLog(profile.uid, snapshotProfile, {
      contentId: item.id,
      title: item.title,
      dayNumber: item.dayNumber,
      exercises,
    });

    const todayKey = getLocalDateKey();
    const nowIso = new Date().toISOString();
    const { totalVolume, updatedPrs } = evaluateWorkoutAndPrs({
      exercises,
      existingPrs: snapshotProfile.personalRecords,
      nowIso,
    });

    patchProfileLocal((prev) => {
      if (!prev) return prev;
      const curDayLog = getTodayDailyLog(prev, todayKey);
      const completedContentIds = curDayLog.completedContentIds.includes(item.id)
        ? curDayLog.completedContentIds
        : [...curDayLog.completedContentIds, item.id];
      const nextStreak = computeNextStreak(prev.streak, prev.lastActiveDate, todayKey);
      return {
        ...prev,
        workoutLogs: [
          {
            id: `wlog_${Date.now()}`,
            contentId: item.id,
            title: item.title,
            dayNumber: item.dayNumber,
            date: todayKey,
            exercises,
            totalVolume,
            loggedAt: nowIso,
          },
          ...(prev.workoutLogs || []),
        ].slice(0, 50),
        personalRecords: updatedPrs,
        streak: nextStreak,
        lastActiveDate: todayKey,
        dailyLogs: {
          ...(prev.dailyLogs || {}),
          [todayKey]: {
            ...curDayLog,
            completedContentIds,
            updatedAt: nowIso,
          },
        },
      };
    });

    return res;
  };

  const computeSleepHours = (bed: string, wake: string) => {
    const [bh, bm] = bed.split(":").map(Number);
    const [wh, wm] = wake.split(":").map(Number);
    if (!Number.isFinite(bh) || !Number.isFinite(bm) || !Number.isFinite(wh) || !Number.isFinite(wm)) {
      return 0;
    }
    const bedMins = bh * 60 + bm;
    let wakeMins = wh * 60 + wm;
    if (wakeMins <= bedMins) wakeMins += 24 * 60;
    return Number(Math.min(24, Math.max(0, (wakeMins - bedMins) / 60)).toFixed(1));
  };

  const handleUpdateNutritionPrefs = async (patch: {
    fitnessGoal?: FitnessGoal;
    dietPreference?: DietPreference;
  }) => {
    if (!profile?.uid) return;
    patchProfileLocal((prev) => (prev ? { ...prev, ...patch } : prev));
    void updateNutritionPreferences(profile.uid, patch).catch(() => {
      void refreshProfile(true);
    });
  };

  if (loading || !canRender) {
    return <PageLoader label="Loading dashboard..." />;
  }

  return (
    <AppShell title="Dashboard">
      <div className="flex flex-col gap-5">
        {/* Top Clean Action Bar */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-500/30 bg-amber-500/15 px-3 py-1 text-xs font-bold text-amber-500">
              <Flame className="h-3.5 w-3.5" />
              {profile?.streak || 0}d Streak
            </span>
            <span className="text-muted text-xs font-medium">
              {selectedDay ? `Day ${selectedDay}` : `Day ${currentDay || 1} of 30`}
            </span>
          </div>

          <button
            type="button"
            onClick={() => setHubOpen(true)}
            className="dark-button-secondary inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold"
          >
            <PanelRightOpen className="h-4 w-4" />
            Membership & BMI
          </button>
        </div>

        {/* Compact Daily Habit Strip */}
        <section className="panel-surface flex flex-wrap items-center justify-between gap-3 !py-3.5">
          <button
            type="button"
            onClick={() => {
              const prefs = profile?.notificationPrefs || DEFAULT_NOTIFICATION_PREFS;
              setWaterReminderEnabled(prefs.mealHydrationReminder);
              setWaterTimes(
                prefs.waterReminderTimes && prefs.waterReminderTimes.length > 0
                  ? prefs.waterReminderTimes
                  : DEFAULT_WATER_TIMES
              );
              setHabitModal("water");
            }}
            className={`rounded-xl border px-3 py-1.5 text-xs font-semibold transition ${
              todayLog.waterGlasses > 0
                ? "border-emerald-500/40 bg-emerald-500/15 text-emerald-500"
                : "border-slate-200 text-slate-600 dark:border-gray-800 dark:text-gray-300"
            }`}
          >
            💧 {todayLog.waterGlasses}/{todayLog.waterGoal || 8} Water
          </button>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setStepsInput(todayLog.stepsCount > 0 ? String(todayLog.stepsCount) : "");
                setHabitModal("steps");
              }}
              className={`rounded-xl border px-3 py-1.5 text-xs font-semibold transition ${
                todayLog.stepsCount > 0
                  ? "border-emerald-500/40 bg-emerald-500/15 text-emerald-500"
                  : "border-slate-200 text-slate-600 dark:border-gray-800 dark:text-gray-300"
              }`}
            >
              👟 {todayLog.stepsCount > 0 ? `${todayLog.stepsCount.toLocaleString()} steps` : "Log Steps"}
            </button>

            <button
              type="button"
              onClick={() => setHabitModal("sleep")}
              className={`rounded-xl border px-3 py-1.5 text-xs font-semibold transition ${
                todayLog.sleepHours > 0
                  ? "border-emerald-500/40 bg-emerald-500/15 text-emerald-500"
                  : "border-slate-200 text-slate-600 dark:border-gray-800 dark:text-gray-300"
              }`}
            >
              🌙 {todayLog.sleepHours > 0 ? `${todayLog.sleepHours}h sleep` : "Log Sleep"}
            </button>
          </div>
        </section>

        {/* Daily Focus Strip */}
        <div className="flex items-center gap-2 rounded-2xl border border-rose-500/30 bg-rose-500/10 px-4 py-2.5 text-sm font-medium">
          <Sparkles className="h-4 w-4 shrink-0 text-rose-500" />
          <span className="truncate">{nextFocusText}</span>
        </div>

        {/* Section Chooser + Day Chips */}
        <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
          <div className="inline-flex rounded-full border border-slate-200 bg-white p-1 dark:border-gray-800 dark:bg-gray-900">
            {SECTION_TABS.map((tab) => (
              <button
                key={tab.key}
                type="button"
                onClick={() => setSectionFilter(tab.key)}
                className={`rounded-full px-4 py-1.5 text-xs font-semibold transition ${
                  sectionFilter === tab.key
                    ? "bg-rose-600 text-white"
                    : "text-slate-600 hover:text-slate-900 dark:text-gray-400 dark:hover:text-white"
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap gap-2">
            {publishedDays.map((day) => {
              const locked = day > currentDay;
              const active = selectedDay === day;
              return (
                <button
                  key={day}
                  type="button"
                  onClick={() => handleDayChange(day)}
                  className={`rounded-full px-3.5 py-1.5 text-xs font-semibold transition ${
                    active
                      ? "bg-rose-600 text-white"
                      : locked
                      ? "border border-slate-200 opacity-50 dark:border-gray-800"
                      : "border border-slate-200 bg-white dark:border-gray-800 dark:bg-gray-900"
                  }`}
                >
                  {locked ? `Day ${day} 🔒` : `Day ${day}`}
                </button>
              );
            })}
          </div>
        </div>

        {/* Clean Daily Program Sections */}
        <section className="grid grid-cols-1 gap-6 md:grid-cols-2 lg:grid-cols-3">
          {sectionFilter === "all" || sectionFilter === "workout" ? (
            <article className="panel-surface">
              <h3 className="heading-primary mb-4 text-xl font-semibold">Workouts</h3>
              <ContentList
                items={workouts}
                loading={contentLoading}
                currentDay={selectedDay}
                todayLog={todayLog}
                onSelect={setActiveModalItem}
                onToggleComplete={handleToggleComplete}
              />
            </article>
          ) : null}

          {sectionFilter === "all" || sectionFilter === "diet" ? (
            <article className="panel-surface">
              <h3 className="heading-primary mb-4 text-xl font-semibold">Diet Plans</h3>
              <ContentList
                items={diets}
                loading={contentLoading}
                currentDay={selectedDay}
                todayLog={todayLog}
                onSelect={setActiveModalItem}
                onToggleComplete={handleToggleComplete}
              />
            </article>
          ) : null}

          {sectionFilter === "all" || sectionFilter === "tip" ? (
            <article className="panel-surface">
              <h3 className="heading-primary mb-4 text-xl font-semibold">Tips</h3>
              <ContentList
                items={tips}
                loading={contentLoading}
                currentDay={selectedDay}
                todayLog={todayLog}
                onSelect={setActiveModalItem}
                onToggleComplete={handleToggleComplete}
              />
            </article>
          ) : null}
        </section>
      </div>

      {/* Right Slide-Over Member Hub Drawer (Membership + BMI) */}
      {hubOpen ? (
        <div className="fixed inset-0 z-50 flex justify-end">
          <div
            className="fixed inset-0 bg-black/60 backdrop-blur-sm"
            onClick={() => setHubOpen(false)}
          />
          <aside className="relative z-10 flex h-full w-full max-w-md flex-col gap-5 overflow-y-auto border-l border-slate-200 bg-white p-6 dark:border-gray-800 dark:bg-gray-950">
            <div className="flex items-center justify-between border-b border-slate-100 pb-4 dark:border-gray-800">
              <div className="flex items-center gap-3">
                <UserAvatar
                  name={profile?.name}
                  email={profile?.email}
                  photoUrl={profile?.photoUrl}
                  sizeClass="h-11 w-11"
                  textClass="text-base"
                />
                <div>
                  <p className="text-xs font-bold uppercase tracking-widest text-rose-500">
                    Member Hub
                  </p>
                  <h2 className="heading-primary text-xl font-bold">
                    {profile?.name || "Member"}
                  </h2>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setHubOpen(false)}
                className="flex h-9 w-9 items-center justify-center rounded-xl border border-slate-200 dark:border-gray-800"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="rounded-2xl border border-slate-200 p-4 dark:border-gray-800">
              <div className="flex items-start justify-between">
                <div>
                  <p className="text-soft text-xs uppercase tracking-wider">Membership</p>
                  <h3 className="heading-primary mt-1 text-xl font-bold">
                    {activePlan?.name || "No active plan"}
                  </h3>
                  <p className="text-muted mt-1 text-xs">
                    Day {currentDay || 0} of 30 • Level {activeSubscription?.planLevel || 0}
                  </p>
                </div>
                <span className="rounded-full bg-emerald-500/15 px-3 py-1 text-xs font-bold text-emerald-500">
                  {getExpiryCountdown(profile?.subscription)}d left
                </span>
              </div>
              <div className="mt-4 grid grid-cols-2 gap-2 border-t border-slate-100 pt-3 text-xs dark:border-gray-800">
                <div>
                  <p className="text-muted">Started</p>
                  <p className="font-semibold">
                    {derivedStartDate ? derivedStartDate.toLocaleDateString() : "—"}
                  </p>
                </div>
                <div>
                  <p className="text-muted">Expires</p>
                  <p className="font-semibold">
                    {expiryDate ? expiryDate.toLocaleDateString() : "—"}
                  </p>
                </div>
              </div>
              {hasPendingRenewal(profile?.subscription) &&
              (profile?.subscription?.renewalPlanLevel || 0) <
                (activeSubscription?.planLevel || 0) ? (
                <p className="mt-3 rounded-lg bg-amber-500/10 p-2 text-xs text-amber-500">
                  Downgrade to {getPlanLabelFromLevel(profile?.subscription?.renewalPlanLevel)} scheduled next cycle.
                </p>
              ) : null}
              <button
                type="button"
                onClick={() => {
                  setHubOpen(false);
                  router.push("/plans");
                }}
                className="dark-button-primary mt-4 w-full py-2.5 text-xs font-bold"
              >
                {canRenew ? "Renew Now" : "Manage or Upgrade Plan"}
              </button>
            </div>

            <div className="rounded-2xl border border-slate-200 p-4 dark:border-gray-800">
              <div className="flex items-center justify-between">
                <p className="text-sm font-bold">Body Metrics & BMI</p>
                <Link
                  href="/profile"
                  onClick={() => setHubOpen(false)}
                  className="text-xs font-bold text-rose-500"
                >
                  Update
                </Link>
              </div>
              <div className="mt-3 grid grid-cols-3 gap-2 text-center">
                <div className="rounded-xl bg-slate-50 p-2.5 dark:bg-gray-900">
                  <p className="text-muted text-[11px]">Weight</p>
                  <p className="text-sm font-bold">{profile?.weight ? `${profile.weight} kg` : "—"}</p>
                </div>
                <div className="rounded-xl bg-slate-50 p-2.5 dark:bg-gray-900">
                  <p className="text-muted text-[11px]">Height</p>
                  <p className="text-sm font-bold">{profile?.height ? `${profile.height} cm` : "—"}</p>
                </div>
                <div className="rounded-xl bg-slate-50 p-2.5 dark:bg-gray-900">
                  <p className="text-muted text-[11px]">BMI</p>
                  <p className="text-sm font-bold">{profile?.bmi ? profile.bmi.toFixed(1) : "—"}</p>
                </div>
              </div>
              <p className="text-muted mt-3 text-xs">
                Category:{" "}
                <span className="font-bold uppercase text-emerald-500">
                  {derivedBmiCategory || "—"}
                </span>
              </p>
            </div>

            <div className="space-y-2">
              <Link
                href="/progress"
                onClick={() => setHubOpen(false)}
                className="dark-button-secondary block w-full px-4 py-3 text-center text-xs font-semibold"
              >
                Open Progress Hub & Weekly Check-In
              </Link>
              <Link
                href="/leaderboard"
                onClick={() => setHubOpen(false)}
                className="dark-button-secondary block w-full px-4 py-3 text-center text-xs font-semibold"
              >
                Gym Challenge & Leaderboard
              </Link>
            </div>
          </aside>
        </div>
      ) : null}

      {activeModalItem ? (
        <ContentModal
          item={activeModalItem}
          profile={profile}
          todayLog={todayLog}
          onClose={() => setActiveModalItem(null)}
          onToggleComplete={handleToggleComplete}
          onSaveWorkoutLog={handleSaveWorkoutLog}
          onUpdateDailyLog={handleUpdateDailyLog}
          onUpdateNutritionPrefs={handleUpdateNutritionPrefs}
        />
      ) : null}

      {habitModal ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div className="fixed inset-0 bg-black/60" onClick={() => setHabitModal(null)} />
          <div className="relative z-10 w-full max-w-sm rounded-2xl border border-gray-800 bg-gray-900 p-6 space-y-4">
            {habitModal === "water" ? (
              <>
                <div className="flex items-center justify-between">
                  <h3 className="text-lg font-bold text-white">Water Intake & Schedule</h3>
                  <span className="rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-xs font-bold text-emerald-400">
                    {todayLog.waterGlasses}/{todayLog.waterGoal || 8}
                  </span>
                </div>

                <div className="rounded-xl border border-gray-800 bg-gray-950/70 p-4 text-center space-y-3">
                  <p className="text-3xl font-extrabold text-emerald-400">
                    {todayLog.waterGlasses} / {todayLog.waterGoal || 8}
                  </p>
                  <p className="text-xs text-gray-400">
                    ~{((todayLog.waterGlasses * 250) / 1000).toFixed(2)} L /{" "}
                    {(((todayLog.waterGoal || 8) * 250) / 1000).toFixed(2)} L
                  </p>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        const times = [...(todayLog.waterIntakeTimes || [])];
                        if (times.length > 0) times.pop();
                        void handleUpdateDailyLog({
                          waterGlasses: Math.max(0, todayLog.waterGlasses - 1),
                          waterIntakeTimes: times,
                        });
                      }}
                      className="dark-button-secondary flex-1 py-2 text-xs font-bold"
                    >
                      − 1
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        const now = new Date();
                        const stamp = `${String(now.getHours()).padStart(2, "0")}:${String(
                          now.getMinutes()
                        ).padStart(2, "0")}`;
                        void handleUpdateDailyLog({
                          waterGlasses: Math.min(16, todayLog.waterGlasses + 1),
                          waterIntakeTimes: [...(todayLog.waterIntakeTimes || []), stamp].slice(-16),
                        });
                      }}
                      className="dark-button-primary flex-[1.5] py-2 text-xs font-bold"
                    >
                      + 1 Glass
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        const now = new Date();
                        const stamp = `${String(now.getHours()).padStart(2, "0")}:${String(
                          now.getMinutes()
                        ).padStart(2, "0")}`;
                        void handleUpdateDailyLog({
                          waterGlasses: Math.min(16, todayLog.waterGlasses + 2),
                          waterIntakeTimes: [...(todayLog.waterIntakeTimes || []), stamp].slice(-16),
                        });
                      }}
                      className="dark-button-secondary flex-1 py-2 text-xs font-bold"
                    >
                      + 2
                    </button>
                  </div>
                </div>

                <div>
                  <p className="mb-1.5 text-xs font-semibold text-gray-400">Daily Goal</p>
                  <div className="grid grid-cols-4 gap-2">
                    {[6, 8, 10, 12].map((g) => (
                      <button
                        key={g}
                        type="button"
                        onClick={() => void handleUpdateDailyLog({ waterGoal: g })}
                        className={`rounded-lg py-1.5 text-xs font-bold ${
                          (todayLog.waterGoal || 8) === g
                            ? "bg-rose-600 text-white"
                            : "bg-gray-800 text-gray-300"
                        }`}
                      >
                        {g}
                      </button>
                    ))}
                  </div>
                </div>

                {(todayLog.waterIntakeTimes || []).length > 0 ? (
                  <div>
                    <p className="mb-1.5 text-xs font-semibold text-gray-400">Logged Today</p>
                    <div className="flex flex-wrap gap-1.5">
                      {(todayLog.waterIntakeTimes || []).map((t, i) => (
                        <span
                          key={`${t}_${i}`}
                          className="rounded-full bg-sky-500/15 px-2.5 py-0.5 text-[11px] font-semibold text-sky-400"
                        >
                          💧 {t}
                        </span>
                      ))}
                    </div>
                  </div>
                ) : null}

                <div className="space-y-2 border-t border-gray-800 pt-3">
                  <label className="flex items-center justify-between text-xs font-semibold text-gray-300">
                    <span>Reminder Times</span>
                    <input
                      type="checkbox"
                      checked={waterReminderEnabled}
                      onChange={(e) => setWaterReminderEnabled(e.target.checked)}
                      className="h-4 w-4 accent-rose-600"
                    />
                  </label>
                  <div className="flex flex-wrap gap-1.5">
                    {waterTimes.map((t) => (
                      <button
                        key={t}
                        type="button"
                        onClick={() =>
                          setWaterTimes((prev) => prev.filter((item) => item !== t))
                        }
                        className="rounded-full border border-emerald-500/40 bg-emerald-500/15 px-2.5 py-0.5 text-xs font-semibold text-emerald-300"
                      >
                        {t} ×
                      </button>
                    ))}
                  </div>
                  <div className="flex gap-2">
                    <input
                      type="time"
                      value={newWaterTime}
                      onChange={(e) => setNewWaterTime(e.target.value)}
                      className="dark-input flex-1"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        if (newWaterTime && !waterTimes.includes(newWaterTime)) {
                          setWaterTimes((prev) => [...prev, newWaterTime].sort());
                        }
                      }}
                      className="dark-button-secondary px-3 py-2 text-xs font-semibold"
                    >
                      + Add
                    </button>
                  </div>
                </div>

                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => setHabitModal(null)}
                    className="dark-button-secondary flex-1 py-2 text-xs font-semibold"
                  >
                    Close
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      if (!profile?.uid) return;
                      const base = profile.notificationPrefs || DEFAULT_NOTIFICATION_PREFS;
                      void saveNotificationPrefs(profile.uid, {
                        ...base,
                        mealHydrationReminder: waterReminderEnabled,
                        waterReminderTimes: waterTimes,
                      }).then(async () => {
                        await refreshProfile();
                        notifySuccess("Water schedule saved!");
                        setHabitModal(null);
                      });
                    }}
                    className="dark-button-primary flex-1 py-2 text-xs font-semibold"
                  >
                    Save Schedule
                  </button>
                </div>
              </>
            ) : habitModal === "steps" ? (
              <>
                <h3 className="text-lg font-bold text-white">Log Today&apos;s Steps</h3>
                <p className="text-xs text-gray-400">
                  Enter your exact step count from your phone or smartwatch.
                </p>
                <input
                  type="number"
                  value={stepsInput}
                  onChange={(e) => setStepsInput(e.target.value)}
                  placeholder="e.g. 6450"
                  className="dark-input w-full"
                />
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => setHabitModal(null)}
                    className="dark-button-secondary flex-1 py-2 text-xs font-semibold"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const val = Number(stepsInput);
                      if (!Number.isFinite(val) || val < 0) return;
                      void handleUpdateDailyLog({ stepsCount: Math.round(val) });
                      setHabitModal(null);
                    }}
                    className="dark-button-primary flex-1 py-2 text-xs font-semibold"
                  >
                    Save Steps
                  </button>
                </div>
              </>
            ) : (
              <>
                <h3 className="text-lg font-bold text-white">Sleep Cycle Logger</h3>
                <p className="text-xs text-gray-400">
                  Enter bedtime and wake-up time to calculate exact sleep hours.
                </p>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="form-label">Bedtime</label>
                    <input
                      type="time"
                      value={bedtimeInput}
                      onChange={(e) => setBedtimeInput(e.target.value)}
                      className="dark-input w-full"
                    />
                  </div>
                  <div>
                    <label className="form-label">Wake-up</label>
                    <input
                      type="time"
                      value={wakeInput}
                      onChange={(e) => setWakeInput(e.target.value)}
                      className="dark-input w-full"
                    />
                  </div>
                </div>
                <p className="text-center text-sm font-bold text-emerald-400">
                  Calculated: {computeSleepHours(bedtimeInput, wakeInput)} hrs
                </p>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => setHabitModal(null)}
                    className="dark-button-secondary flex-1 py-2 text-xs font-semibold"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const hrs = computeSleepHours(bedtimeInput, wakeInput);
                      if (hrs <= 0) return;
                      void handleUpdateDailyLog({ sleepHours: hrs });
                      setHabitModal(null);
                    }}
                    className="dark-button-primary flex-1 py-2 text-xs font-semibold"
                  >
                    Save Sleep
                  </button>
                </div>
              </>
            )}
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

function ContentList({
  items,
  loading,
  currentDay,
  todayLog,
  onSelect,
  onToggleComplete,
}: {
  items: ContentItem[];
  loading: boolean;
  currentDay: number | "";
  todayLog: DailyLog;
  onSelect: (item: ContentItem) => void;
  onToggleComplete: (item: ContentItem) => Promise<void>;
}) {
  if (loading) {
    return <div className="panel-muted px-4 py-3 text-sm">Loading content...</div>;
  }

  if (items.length === 0) {
    return (
      <div className="panel-muted px-4 py-3 text-sm">
        {currentDay
          ? `No content available for Day ${currentDay} in your plan and BMI category yet.`
          : "Select a published day to view content."}
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {items.map((item) => {
        const done = todayLog.completedContentIds.includes(item.id);
        return (
          <div
            key={item.id}
            className={`dark-card px-4 py-4 text-sm transition-all ${
              done ? "border-emerald-500/40" : ""
            }`}
          >
            <div className="cursor-pointer" onClick={() => onSelect(item)}>
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h4 className="heading-primary text-lg font-semibold transition-colors hover:text-blue-500">
                    {item.title}
                  </h4>
                  <p className="text-muted mt-1 line-clamp-2 leading-6">{item.description}</p>
                </div>
                <span className="theme-badge shrink-0">
                  {getPlanLevelLabel(item.planLevel)}
                </span>
              </div>
            </div>

            <div className="mt-3 flex items-center justify-between border-t border-slate-100 pt-2.5 dark:border-gray-800">
              <span className="text-faint text-xs uppercase tracking-[0.14em]">
                {getContentTypeLabel(item.type)} • Day {item.dayNumber} •{" "}
                {getBmiCategoryLabel(item.bmiCategory)}
              </span>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => void onToggleComplete(item)}
                  className={`rounded-full px-3 py-1 text-xs font-bold transition ${
                    done
                      ? "bg-emerald-500 text-white"
                      : "bg-slate-100 text-slate-600 dark:bg-gray-800 dark:text-gray-300"
                  }`}
                >
                  {done ? "Done ✓" : "Mark Done"}
                </button>
                <button
                  type="button"
                  onClick={() => onSelect(item)}
                  className="text-xs font-bold text-rose-500 hover:underline"
                >
                  {item.type === "workout" ? "Log" : item.type === "diet" ? "Track" : "Open"}
                </button>
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}
