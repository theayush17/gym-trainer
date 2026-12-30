"use client";

import { PlayCircle, Timer, Trophy, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import type { ContentItem } from "@/lib/content";
import { getBmiCategoryLabel, getContentTypeLabel, getPlanLevelLabel } from "@/lib/content";
import type {
  DailyLog,
  DietPreference,
  EquipmentType,
  FitnessGoal,
  MuscleGroup,
  RawPrEquipment,
  UserProfile,
  WorkoutExerciseLog,
} from "@/lib/auth";
import {
  classifyExercise,
  computeMacroTargets,
  estimate1RM,
  getDietPreferenceLabel,
  getEquipmentLabel,
  getGoalLabel,
  getLastExercisePerformance,
  isMachineExerciseName,
  MUSCLE_GROUPS,
  normalizeExerciseKey,
  parseDietMealsFromContent,
  parseExercisesFromContent,
} from "@/lib/fitness";
import { notifySuccess, notifyWarning } from "@/lib/toast";

type ContentModalProps = {
  item: ContentItem;
  profile: UserProfile | null;
  todayLog: DailyLog;
  onClose: () => void;
  onToggleComplete: (item: ContentItem) => Promise<void>;
  onSaveWorkoutLog: (
    item: ContentItem,
    exercises: WorkoutExerciseLog[]
  ) => Promise<{
    totalVolume: number;
    newPrExercises: string[];
    skippedMachineExercises: string[];
  }>;
  onUpdateDailyLog: (patch: Partial<DailyLog>) => Promise<void>;
  onUpdateNutritionPrefs: (patch: {
    fitnessGoal?: FitnessGoal;
    dietPreference?: DietPreference;
  }) => Promise<void>;
};

type ExerciseDraft = {
  name: string;
  target: string;
  equipment: EquipmentType;
  muscleGroup: MuscleGroup;
  sets: { weight: string; reps: string }[];
};

const REST_PRESETS = [30, 60, 90, 120];

export function ContentModal({
  item,
  profile,
  todayLog,
  onClose,
  onToggleComplete,
  onSaveWorkoutLog,
  onUpdateDailyLog,
  onUpdateNutritionPrefs,
}: ContentModalProps) {
  const [exerciseDrafts, setExerciseDrafts] = useState<ExerciseDraft[]>(() => {
    if (item.type !== "workout") return [];
    const parsed = parseExercisesFromContent(item.content, item.title);
    return parsed.map((ex) => {
      const last = getLastExercisePerformance(profile?.workoutLogs, ex.name);
      const classified = classifyExercise(ex.name);
      return {
        name: ex.name,
        target: ex.target,
        equipment: classified.equipment,
        muscleGroup: classified.muscleGroup,
        sets: Array.from({ length: Math.min(ex.defaultSets, 4) }, () => ({
          weight: last?.weight ? String(last.weight) : "",
          reps: String(last?.reps || ex.defaultReps || 10),
        })),
      };
    });
  });
  const [customExName, setCustomExName] = useState("");
  const [customExEquipment, setCustomExEquipment] = useState<RawPrEquipment>("barbell");
  const [customExMuscle, setCustomExMuscle] = useState<MuscleGroup>("chest");
  const [savingWorkout, setSavingWorkout] = useState(false);

  const [restDuration, setRestDuration] = useState(60);
  const [restRemaining, setRestRemaining] = useState(60);
  const [restRunning, setRestRunning] = useState(false);
  const [restDoneBanner, setRestDoneBanner] = useState(false);
  const restEndAtRef = useRef<number | null>(null);

  const [extraCalInput, setExtraCalInput] = useState("");
  const [extraProtInput, setExtraProtInput] = useState("");

  useEffect(() => {
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = "unset";
    };
  }, []);

  useEffect(() => {
    if (!restRunning) return;
    const timer = setInterval(() => {
      if (!restEndAtRef.current) return;
      const secsLeft = Math.ceil((restEndAtRef.current - Date.now()) / 1000);
      if (secsLeft <= 0) {
        restEndAtRef.current = null;
        setRestRemaining(0);
        setRestRunning(false);
        setRestDoneBanner(true);
        notifySuccess("Rest complete — start your next set!");
        try {
          const AudioCtx =
            window.AudioContext ||
            (window as unknown as { webkitAudioContext?: typeof AudioContext })
              .webkitAudioContext;
          if (AudioCtx) {
            const ctx = new AudioCtx();
            [0, 0.22, 0.44].forEach((offset) => {
              const osc = ctx.createOscillator();
              const gain = ctx.createGain();
              osc.type = "sine";
              osc.frequency.value = 880;
              gain.gain.setValueAtTime(0.18, ctx.currentTime + offset);
              gain.gain.exponentialRampToValueAtTime(
                0.001,
                ctx.currentTime + offset + 0.16
              );
              osc.connect(gain);
              gain.connect(ctx.destination);
              osc.start(ctx.currentTime + offset);
              osc.stop(ctx.currentTime + offset + 0.17);
            });
          }
          if ("Notification" in window && Notification.permission === "granted") {
            new Notification("Rest Complete! 💪", {
              body: `Start your next set on ${item.title}`,
            });
          }
        } catch {
          // Ignore browser notification/audio restrictions
        }
      } else {
        setRestRemaining(secsLeft);
      }
    }, 400);
    return () => clearInterval(timer);
  }, [item.title, restRunning]);

  const handleUpdateSet = (
    exIdx: number,
    setIdx: number,
    field: "weight" | "reps",
    value: string
  ) => {
    const clean = value.replace(/[^0-9.]/g, "");
    setExerciseDrafts((prev) =>
      prev.map((ex, i) =>
        i !== exIdx
          ? ex
          : {
              ...ex,
              sets: ex.sets.map((s, si) => (si !== setIdx ? s : { ...s, [field]: clean })),
            }
      )
    );
  };

  const handleAddSet = (exIdx: number) => {
    setExerciseDrafts((prev) =>
      prev.map((ex, i) => {
        if (i !== exIdx) return ex;
        const lastSet = ex.sets[ex.sets.length - 1] || { weight: "", reps: "10" };
        return { ...ex, sets: [...ex.sets, { ...lastSet }] };
      })
    );
  };

  const handleAddCustomExercise = () => {
    const trimmed = customExName.trim();
    if (!trimmed) return;
    if (isMachineExerciseName(trimmed)) {
      notifyWarning("Machine weights are excluded from PRs. Enter a raw Barbell or Dumbbell lift.");
      return;
    }
    const last = getLastExercisePerformance(profile?.workoutLogs, trimmed);
    setExerciseDrafts((prev) => [
      ...prev,
      {
        name: trimmed,
        target: `${customExEquipment === "barbell" ? "Barbell" : "Dumbbell"} • Raw PR`,
        equipment: customExEquipment,
        muscleGroup: customExMuscle,
        sets: [
          {
            weight: last?.weight ? String(last.weight) : "",
            reps: String(last?.reps || 10),
          },
        ],
      },
    ]);
    setCustomExName("");
  };

  const handleSaveWorkout = async () => {
    const payload: WorkoutExerciseLog[] = exerciseDrafts
      .map((ex) => ({
        name: ex.name,
        target: ex.target,
        equipment: ex.equipment,
        muscleGroup: ex.muscleGroup,
        sets: ex.sets
          .map((s) => ({
            weight: Number(s.weight) || 0,
            reps: Number(s.reps) || 0,
          }))
          .filter((s) => s.weight > 0 || s.reps > 0),
      }))
      .filter((ex) => ex.sets.length > 0);

    if (payload.length === 0) {
      notifyWarning("Enter reps or weight for at least one exercise.");
      return;
    }

    setSavingWorkout(true);
    try {
      const res = await onSaveWorkoutLog(item, payload);
      if (res.newPrExercises.length > 0) {
        notifySuccess(
          `Workout saved (${res.totalVolume} kg)! New Raw PR: ${res.newPrExercises.join(", ")}`
        );
      } else {
        notifySuccess(`Workout saved (${res.totalVolume} kg total volume)!`);
      }
      onClose();
    } finally {
      setSavingWorkout(false);
    }
  };

  const macroTargets = useMemo(
    () =>
      computeMacroTargets({
        weight: profile?.weight,
        height: profile?.height,
        bmiCategory: profile?.bmiCategory,
        goal: profile?.fitnessGoal,
      }),
    [profile?.bmiCategory, profile?.fitnessGoal, profile?.height, profile?.weight]
  );
  const dietPref: DietPreference = profile?.dietPreference || "veg";

  const parsedMeals = useMemo(
    () =>
      item.type === "diet" ? parseDietMealsFromContent(item.content, item.description) : [],
    [item.content, item.description, item.type]
  );

  const estimatedCalories =
    parsedMeals.length > 0
      ? Math.round(
          (macroTargets.calories / parsedMeals.length) *
            parsedMeals.filter((m) => todayLog.eatenMeals.includes(m.id)).length
        ) + (todayLog.extraCalories || 0)
      : todayLog.extraCalories || 0;

  const estimatedProtein =
    parsedMeals.length > 0
      ? Math.round(
          (macroTargets.protein / parsedMeals.length) *
            parsedMeals.filter((m) => todayLog.eatenMeals.includes(m.id)).length
        ) + (todayLog.extraProtein || 0)
      : todayLog.extraProtein || 0;

  const handleToggleMealEaten = async (mealId: string) => {
    const exists = todayLog.eatenMeals.includes(mealId);
    const nextMeals = exists
      ? todayLog.eatenMeals.filter((id) => id !== mealId)
      : [...todayLog.eatenMeals, mealId];
    await onUpdateDailyLog({ eatenMeals: nextMeals });
  };

  const handleAddQuickMacro = async () => {
    const addCal = Number(extraCalInput) || 0;
    const addProt = Number(extraProtInput) || 0;
    if (addCal <= 0 && addProt <= 0) return;
    await onUpdateDailyLog({
      extraCalories: (todayLog.extraCalories || 0) + addCal,
      extraProtein: (todayLog.extraProtein || 0) + addProt,
    });
    setExtraCalInput("");
    setExtraProtInput("");
  };

  const isCompleted = todayLog.completedContentIds.includes(item.id);

  return (
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center p-4 md:p-6"
      aria-modal="true"
      role="dialog"
    >
      <div className="fixed inset-0 bg-black/60 backdrop-blur-sm" onClick={onClose} />

      <div className="relative z-10 flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-gray-800 bg-gray-900 p-6 shadow-2xl">
        <div className="mb-4 flex items-start justify-between gap-4">
          <div>
            <h2 className="text-2xl font-bold tracking-tight text-white">{item.title}</h2>
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <span className="theme-badge !border-blue-600/30 !bg-blue-600/20 !text-blue-400">
                {getPlanLevelLabel(item.planLevel)}
              </span>
              <span className="text-xs font-medium uppercase tracking-widest text-gray-400">
                {getContentTypeLabel(item.type)} • Day {item.dayNumber} •{" "}
                {getBmiCategoryLabel(item.bmiCategory)}
              </span>
              {item.videoUrl ? (
                <a
                  href={item.videoUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 rounded-full border border-emerald-500/40 bg-emerald-500/15 px-3 py-0.5 text-xs font-semibold text-emerald-300 hover:bg-emerald-500/25"
                >
                  <PlayCircle className="h-3.5 w-3.5" />
                  Form Video
                </a>
              ) : null}
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex h-10 w-10 items-center justify-center rounded-xl bg-gray-800 text-gray-400 transition-colors hover:bg-gray-700 hover:text-white"
            aria-label="Close modal"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex-1 space-y-5 overflow-y-auto pr-1">
          <div className="rounded-xl border border-gray-800 bg-gray-800/50 p-4">
            <p className="leading-relaxed text-gray-300">{item.description}</p>
          </div>

          {item.formCues ? (
            <div className="rounded-xl border border-sky-500/30 bg-sky-500/10 p-4 text-sm text-sky-200">
              <p className="text-xs font-bold uppercase tracking-wider text-sky-300">
                Form Cues
              </p>
              <p className="mt-1">{item.formCues}</p>
            </div>
          ) : null}

          {item.type === "workout" ? (
            <>
              {/* Rest Timer */}
              <div className="rounded-xl border border-gray-800 bg-gray-950/70 p-4">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2 text-sm font-semibold text-white">
                    <Timer className="h-4 w-4 text-rose-400" />
                    Rest Timer
                  </div>
                  <span className="font-mono text-xl font-bold text-rose-400">
                    {Math.floor(restRemaining / 60)}:
                    {String(restRemaining % 60).padStart(2, "0")}
                  </span>
                </div>
                {restDoneBanner ? (
                  <p className="mt-2 rounded-lg bg-emerald-500/15 px-3 py-1.5 text-center text-xs font-bold text-emerald-400">
                    🔔 Rest complete — start your next set!
                  </p>
                ) : null}
                <div className="mt-3 flex flex-wrap items-center gap-2">
                  {REST_PRESETS.map((sec) => (
                    <button
                      key={sec}
                      type="button"
                      onClick={() => {
                        restEndAtRef.current = null;
                        setRestDuration(sec);
                        setRestRemaining(sec);
                        setRestRunning(false);
                        setRestDoneBanner(false);
                      }}
                      className={`rounded-lg px-3 py-1.5 text-xs font-semibold ${
                        restDuration === sec
                          ? "bg-rose-500 text-white"
                          : "bg-gray-800 text-gray-300 hover:bg-gray-700"
                      }`}
                    >
                      {sec}s
                    </button>
                  ))}
                  <button
                    type="button"
                    onClick={() => {
                      if (restRunning) {
                        restEndAtRef.current = null;
                        setRestRunning(false);
                      } else {
                        const secs = restRemaining > 0 ? restRemaining : restDuration;
                        setRestRemaining(secs);
                        setRestDoneBanner(false);
                        restEndAtRef.current = Date.now() + secs * 1000;
                        setRestRunning(true);
                        if ("Notification" in window && Notification.permission === "default") {
                          void Notification.requestPermission();
                        }
                      }
                    }}
                    className="ml-auto rounded-lg bg-emerald-600 px-4 py-1.5 text-xs font-bold text-white hover:bg-emerald-500"
                  >
                    {restRunning ? "Pause" : "Start"}
                  </button>
                </div>
              </div>

              {/* Workout Logger */}
              <div className="space-y-3">
                <h3 className="text-xs font-bold uppercase tracking-widest text-gray-400">
                  Interactive Workout Logger (Barbell & Dumbbell count toward PR)
                </h3>
                {exerciseDrafts.map((ex, exIdx) => {
                  const last = getLastExercisePerformance(profile?.workoutLogs, ex.name);
                  const prEligible =
                    ex.equipment === "barbell" || ex.equipment === "dumbbell";
                  const existingPr =
                    profile?.personalRecords?.[normalizeExerciseKey(ex.name)];
                  const best1RM = Math.max(
                    0,
                    ...ex.sets.map((s) =>
                      estimate1RM(Number(s.weight) || 0, Number(s.reps) || 0)
                    )
                  );
                  const beatingPr =
                    prEligible &&
                    best1RM > 0 &&
                    (!existingPr || best1RM > existingPr.estimated1RM);

                  return (
                    <div
                      key={`${ex.name}_${exIdx}`}
                      className="space-y-2 rounded-xl border border-gray-800 bg-gray-800/40 p-4"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <p className="font-semibold text-white">{ex.name}</p>
                          <p className="text-xs text-gray-400">
                            {getEquipmentLabel(ex.equipment)} • Target: {ex.target}
                            {last ? ` • Last: ${last.weight} kg × ${last.reps}` : ""}
                          </p>
                        </div>
                        {!prEligible ? (
                          <span className="rounded-full bg-gray-700 px-2.5 py-0.5 text-xs text-gray-300">
                            No PR
                          </span>
                        ) : beatingPr ? (
                          <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/20 px-2.5 py-0.5 text-xs font-bold text-amber-300">
                            <Trophy className="h-3 w-3" /> Raw PR
                          </span>
                        ) : existingPr ? (
                          <span className="rounded-full bg-gray-700 px-2.5 py-0.5 text-xs text-gray-300">
                            PR {existingPr.maxWeight}kg
                          </span>
                        ) : null}
                      </div>

                      {ex.sets.map((s, setIdx) => (
                        <div key={setIdx} className="flex items-center gap-2">
                          <span className="w-12 text-xs text-gray-400">Set {setIdx + 1}</span>
                          <input
                            type="text"
                            value={s.weight}
                            onChange={(e) =>
                              handleUpdateSet(exIdx, setIdx, "weight", e.target.value)
                            }
                            placeholder="kg"
                            className="w-24 rounded-lg border border-gray-700 bg-gray-900 px-3 py-1.5 text-center text-sm text-white"
                          />
                          <span className="text-gray-500">×</span>
                          <input
                            type="text"
                            value={s.reps}
                            onChange={(e) =>
                              handleUpdateSet(exIdx, setIdx, "reps", e.target.value)
                            }
                            placeholder="reps"
                            className="w-24 rounded-lg border border-gray-700 bg-gray-900 px-3 py-1.5 text-center text-sm text-white"
                          />
                        </div>
                      ))}

                      <button
                        type="button"
                        onClick={() => handleAddSet(exIdx)}
                        className="text-xs font-semibold text-rose-400 hover:text-rose-300"
                      >
                        + Add Set
                      </button>
                    </div>
                  );
                })}

                <div className="space-y-2 rounded-xl border border-gray-800 bg-gray-950/60 p-3">
                  <p className="text-xs font-semibold text-gray-400">
                    Add Raw Lift (Barbell / Dumbbell Only)
                  </p>
                  <div className="flex flex-wrap gap-2">
                    {(["barbell", "dumbbell"] as RawPrEquipment[]).map((eq) => (
                      <button
                        key={eq}
                        type="button"
                        onClick={() => setCustomExEquipment(eq)}
                        className={`rounded-full px-3 py-1 text-xs font-semibold ${
                          customExEquipment === eq
                            ? "bg-rose-600 text-white"
                            : "bg-gray-800 text-gray-300"
                        }`}
                      >
                        {eq === "barbell" ? "Barbell" : "Dumbbell"}
                      </button>
                    ))}
                    {MUSCLE_GROUPS.map((mg) => (
                      <button
                        key={mg.key}
                        type="button"
                        onClick={() => setCustomExMuscle(mg.key)}
                        className={`rounded-full px-3 py-1 text-xs font-semibold ${
                          customExMuscle === mg.key
                            ? "bg-emerald-600 text-white"
                            : "bg-gray-800 text-gray-300"
                        }`}
                      >
                        {mg.label}
                      </button>
                    ))}
                  </div>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={customExName}
                      onChange={(e) => setCustomExName(e.target.value)}
                      placeholder="e.g. Bench Press or Dumbbell Curl"
                      className="flex-1 rounded-xl border border-gray-700 bg-gray-950 px-3 py-2 text-sm text-white"
                    />
                    <button
                      type="button"
                      onClick={handleAddCustomExercise}
                      className="rounded-xl border border-gray-700 bg-gray-800 px-4 py-2 text-xs font-semibold text-white hover:bg-gray-700"
                    >
                      + Add
                    </button>
                  </div>
                </div>
              </div>
            </>
          ) : null}

          {item.type === "diet" ? (
            <div className="space-y-4">
              <div className="rounded-xl border border-gray-800 bg-gray-950/70 p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold uppercase tracking-widest text-gray-400">
                    Daily Targets ({getGoalLabel(macroTargets.goal)})
                  </span>
                  <span className="text-xs font-bold text-emerald-400">
                    {estimatedCalories} / {macroTargets.calories} kcal
                  </span>
                </div>

                <div className="grid grid-cols-4 gap-2 text-center">
                  <div className="rounded-lg bg-gray-900 p-2">
                    <p className="text-sm font-bold text-white">{macroTargets.calories}</p>
                    <p className="text-[10px] uppercase text-gray-400">kcal</p>
                  </div>
                  <div className="rounded-lg bg-gray-900 p-2">
                    <p className="text-sm font-bold text-white">
                      {estimatedProtein}/{macroTargets.protein}g
                    </p>
                    <p className="text-[10px] uppercase text-gray-400">Protein</p>
                  </div>
                  <div className="rounded-lg bg-gray-900 p-2">
                    <p className="text-sm font-bold text-white">{macroTargets.carbs}g</p>
                    <p className="text-[10px] uppercase text-gray-400">Carbs</p>
                  </div>
                  <div className="rounded-lg bg-gray-900 p-2">
                    <p className="text-sm font-bold text-white">{macroTargets.fats}g</p>
                    <p className="text-[10px] uppercase text-gray-400">Fats</p>
                  </div>
                </div>

                <div className="flex flex-wrap gap-2">
                  {(["fat_loss", "maintenance", "muscle_gain"] as FitnessGoal[]).map((g) => (
                    <button
                      key={g}
                      type="button"
                      onClick={() => void onUpdateNutritionPrefs({ fitnessGoal: g })}
                      className={`rounded-full px-3 py-1 text-xs font-semibold ${
                        macroTargets.goal === g
                          ? "bg-rose-500 text-white"
                          : "bg-gray-800 text-gray-300"
                      }`}
                    >
                      {getGoalLabel(g)}
                    </button>
                  ))}
                  {(["veg", "non_veg", "eggetarian"] as DietPreference[]).map((p) => (
                    <button
                      key={p}
                      type="button"
                      onClick={() => void onUpdateNutritionPrefs({ dietPreference: p })}
                      className={`rounded-full px-3 py-1 text-xs font-semibold ${
                        dietPref === p
                          ? "bg-emerald-500/20 text-emerald-300 border border-emerald-500/40"
                          : "bg-gray-800 text-gray-300"
                      }`}
                    >
                      {getDietPreferenceLabel(p)}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-2">
                <h3 className="text-xs font-bold uppercase tracking-widest text-gray-400">
                  Trainer Meals — Mark Eaten
                </h3>
                {parsedMeals.map((meal) => {
                  const eaten = todayLog.eatenMeals.includes(meal.id);
                  return (
                    <button
                      key={meal.id}
                      type="button"
                      onClick={() => void handleToggleMealEaten(meal.id)}
                      className={`w-full rounded-xl border p-3.5 text-left transition ${
                        eaten
                          ? "border-emerald-500/40 bg-emerald-500/10"
                          : "border-gray-800 bg-gray-800/40 hover:bg-gray-800/70"
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-semibold text-white">
                          {eaten ? "☑ " : "☐ "}
                          {meal.label}
                        </span>
                        <span
                          className={`text-xs font-bold ${
                            eaten ? "text-emerald-400" : "text-gray-400"
                          }`}
                        >
                          {eaten ? "Eaten" : "Pending"}
                        </span>
                      </div>
                      <p className="mt-1 text-sm text-gray-300">{meal.detail}</p>
                      <p className="mt-1 text-xs text-sky-400">{meal.swapHint[dietPref]}</p>
                    </button>
                  );
                })}
              </div>

              <div className="flex items-center gap-2 rounded-xl border border-gray-800 bg-gray-950/60 p-3">
                <input
                  type="text"
                  value={extraCalInput}
                  onChange={(e) => setExtraCalInput(e.target.value.replace(/\D/g, ""))}
                  placeholder="+ kcal"
                  className="w-28 rounded-lg border border-gray-700 bg-gray-900 px-3 py-1.5 text-sm text-white"
                />
                <input
                  type="text"
                  value={extraProtInput}
                  onChange={(e) => setExtraProtInput(e.target.value.replace(/\D/g, ""))}
                  placeholder="+ protein (g)"
                  className="w-32 rounded-lg border border-gray-700 bg-gray-900 px-3 py-1.5 text-sm text-white"
                />
                <button
                  type="button"
                  onClick={() => void handleAddQuickMacro()}
                  className="ml-auto rounded-lg bg-gray-800 px-4 py-1.5 text-xs font-semibold text-white hover:bg-gray-700"
                >
                  Quick Add
                </button>
              </div>
            </div>
          ) : null}

          {item.content ? (
            <div className="border-t border-gray-800 pt-4">
              <span className="mb-2 block text-xs font-bold uppercase tracking-widest text-gray-500">
                {item.type === "diet" ? "Trainer Full Notes" : "Detailed Instructions"}
              </span>
              <div className="whitespace-pre-wrap text-sm leading-relaxed text-gray-300">
                {item.content}
              </div>
            </div>
          ) : null}
        </div>

        <div className="mt-6 flex justify-end gap-3 border-t border-gray-800 pt-4">
          {item.type === "workout" ? (
            <button
              type="button"
              disabled={savingWorkout}
              onClick={() => void handleSaveWorkout()}
              className="rounded-xl bg-rose-600 px-6 py-2.5 text-sm font-semibold text-white shadow-lg shadow-rose-600/20 hover:bg-rose-500 disabled:opacity-60"
            >
              {savingWorkout ? "Saving..." : "Save Workout & Mark Done"}
            </button>
          ) : (
            <button
              type="button"
              onClick={() => {
                void onToggleComplete(item);
                onClose();
              }}
              className="rounded-xl bg-blue-600 px-6 py-2.5 text-sm font-semibold text-white shadow-lg shadow-blue-600/20 hover:bg-blue-500"
            >
              {isCompleted
                ? "Completed ✓"
                : item.type === "diet"
                ? "Mark Diet Plan Done"
                : "Mark Tip Done"}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
