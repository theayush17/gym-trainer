import { collection, doc, getDocs, setDoc, updateDoc } from "firebase/firestore";
import { db } from "@/lib/firebase";
import type {
  BodyMeasurementEntry,
  DailyLog,
  DietPreference,
  EquipmentType,
  FitnessGoal,
  LeaderboardEntry,
  MuscleGroup,
  NotificationPrefs,
  PersonalRecord,
  PrMetricType,
  RawPrEquipment,
  UserProfile,
  WeeklyCheckIn,
  WorkoutExerciseLog,
  WorkoutLogEntry,
} from "@/lib/auth";
import type { BmiCategory } from "@/lib/bmi";

export const MUSCLE_GROUPS: { key: MuscleGroup; label: string }[] = [
  { key: "chest", label: "Chest" },
  { key: "back", label: "Back" },
  { key: "legs", label: "Legs" },
  { key: "arms", label: "Biceps & Triceps" },
  { key: "shoulders", label: "Shoulders" },
  { key: "free_body", label: "Free Body" },
];

export type RawPrExerciseOption = {
  name: string;
  muscleGroup: MuscleGroup;
  equipment: RawPrEquipment;
  metricType: PrMetricType;
};

export const RAW_PR_EXERCISES: RawPrExerciseOption[] = [
  // 1. Chest
  { name: "Flat Barbell Bench Press", muscleGroup: "chest", equipment: "barbell", metricType: "weight_reps" },
  { name: "Incline Barbell Bench Press", muscleGroup: "chest", equipment: "barbell", metricType: "weight_reps" },
  { name: "Declined Barbell Bench Press", muscleGroup: "chest", equipment: "barbell", metricType: "weight_reps" },
  { name: "Flat Dumbbell Bench Press", muscleGroup: "chest", equipment: "dumbbell", metricType: "weight_reps" },
  { name: "Incline Dumbbell Bench Press", muscleGroup: "chest", equipment: "dumbbell", metricType: "weight_reps" },
  { name: "Declined Dumbbell Bench Press", muscleGroup: "chest", equipment: "dumbbell", metricType: "weight_reps" },
  { name: "Weighted Dips", muscleGroup: "chest", equipment: "bodyweight", metricType: "weight_reps" },

  // 2. Back
  { name: "Dumbbell Row", muscleGroup: "back", equipment: "dumbbell", metricType: "weight_reps" },
  { name: "Barbell Row", muscleGroup: "back", equipment: "barbell", metricType: "weight_reps" },
  { name: "Deadlift", muscleGroup: "back", equipment: "barbell", metricType: "weight_reps" },
  { name: "Back Extension", muscleGroup: "back", equipment: "bodyweight", metricType: "reps_only" },

  // 3. Legs
  { name: "Squats", muscleGroup: "legs", equipment: "barbell", metricType: "weight_reps" },
  { name: "Goblet Squat", muscleGroup: "legs", equipment: "dumbbell", metricType: "weight_reps" },
  { name: "Dumbbell Lunges", muscleGroup: "legs", equipment: "dumbbell", metricType: "weight_reps" },
  { name: "Barbell Lunges", muscleGroup: "legs", equipment: "barbell", metricType: "weight_reps" },
  { name: "Hip Thrust", muscleGroup: "legs", equipment: "barbell", metricType: "weight_reps" },
  { name: "Leg Curl", muscleGroup: "legs", equipment: "plates", metricType: "weight_reps" },

  // 4. Biceps & Triceps
  { name: "Dumbbell Curl", muscleGroup: "arms", equipment: "dumbbell", metricType: "weight_reps" },
  { name: "Barbell Curl", muscleGroup: "arms", equipment: "barbell", metricType: "weight_reps" },
  { name: "Barbell Skull Crusher", muscleGroup: "arms", equipment: "barbell", metricType: "weight_reps" },
  { name: "Dumbbell Skull Crusher", muscleGroup: "arms", equipment: "dumbbell", metricType: "weight_reps" },
  { name: "Dumbbell Overhead Tricep Extension", muscleGroup: "arms", equipment: "dumbbell", metricType: "weight_reps" },

  // 5. Shoulders
  { name: "Dumbbell Shrugs", muscleGroup: "shoulders", equipment: "dumbbell", metricType: "weight_reps" },
  { name: "Barbell Shrugs", muscleGroup: "shoulders", equipment: "barbell", metricType: "weight_reps" },
  { name: "Overhead Dumbbell Press", muscleGroup: "shoulders", equipment: "dumbbell", metricType: "weight_reps" },
  { name: "Dumbbell Lateral Raise", muscleGroup: "shoulders", equipment: "dumbbell", metricType: "weight_reps" },
  { name: "Dumbbell Front Raise", muscleGroup: "shoulders", equipment: "dumbbell", metricType: "weight_reps" },

  // 6. Free Body
  { name: "Push-ups", muscleGroup: "free_body", equipment: "bodyweight", metricType: "reps_only" },
  { name: "Weighted Push-ups", muscleGroup: "free_body", equipment: "bodyweight", metricType: "weight_reps" },
  { name: "Pull-ups", muscleGroup: "free_body", equipment: "bodyweight", metricType: "reps_only" },
  { name: "Plank", muscleGroup: "free_body", equipment: "bodyweight", metricType: "duration" },
  { name: "Weighted Plank", muscleGroup: "free_body", equipment: "bodyweight", metricType: "weighted_duration" },
];

export function getAvailableEquipmentTypes(
  muscleFilter: "all" | MuscleGroup
): RawPrEquipment[] {
  const order: RawPrEquipment[] = ["barbell", "dumbbell", "plates", "bodyweight"];
  const present = new Set<RawPrEquipment>();
  for (const ex of RAW_PR_EXERCISES) {
    if (muscleFilter === "all" || ex.muscleGroup === muscleFilter) {
      present.add(ex.equipment);
    }
  }
  return order.filter((eq) => present.has(eq));
}

export function getFilteredRawExercises(
  muscleFilter: "all" | MuscleGroup,
  equipmentFilter: "all" | RawPrEquipment
): RawPrExerciseOption[] {
  return RAW_PR_EXERCISES.filter((ex) => {
    if (muscleFilter !== "all" && ex.muscleGroup !== muscleFilter) return false;
    if (equipmentFilter !== "all" && ex.equipment !== equipmentFilter) return false;
    return true;
  });
}

export function findCatalogExercise(name: string): RawPrExerciseOption | undefined {
  const target = normalizeExerciseKey(name);
  return RAW_PR_EXERCISES.find((ex) => normalizeExerciseKey(ex.name) === target);
}

const MACHINE_KEYWORDS = [
  "machine",
  "cable",
  "pulldown",
  "pull-down",
  "leg press",
  "leg extension",
  "pec deck",
  "smith",
  "hack squat",
  "chest-supported",
  "assisted",
  "treadmill",
  "elliptical",
  "bike",
  "rower",
  "ski-erg",
  "sled",
  "battle rope",
  "pull-through",
  "face pull",
  "pallof",
  "woodchopper",
];

const BODYWEIGHT_KEYWORDS = [
  "push-up",
  "pushup",
  "plank",
  "pull-up",
  "pullup",
  "chin-up",
  "weighted dips",
  "dips",
  "back extension",
  "glute bridge",
  "dead bug",
  "bird-dog",
  "crunch",
  "wall sit",
  "stretch",
  "inchworm",
  "superman",
  "knee raise",
  "leg raise",
  "chair squat",
  "bodyweight",
];

export function classifyExercise(
  name: string,
  explicitEquipment?: EquipmentType,
  explicitMuscle?: MuscleGroup
): {
  equipment: EquipmentType;
  muscleGroup: MuscleGroup;
  prEligible: boolean;
  metricType: PrMetricType;
} {
  const catalogMatch = findCatalogExercise(name);
  if (catalogMatch && !explicitEquipment && !explicitMuscle) {
    return {
      equipment: catalogMatch.equipment,
      muscleGroup: catalogMatch.muscleGroup,
      prEligible: true,
      metricType: catalogMatch.metricType,
    };
  }

  const lower = name.toLowerCase();

  let equipment: EquipmentType = explicitEquipment || catalogMatch?.equipment || "barbell";
  if (!explicitEquipment && !catalogMatch) {
    if (isMachineExerciseName(name)) {
      equipment = "machine";
    } else if (lower.includes("plate") || lower.includes("leg curl")) {
      equipment = "plates";
    } else if (
      lower.includes("dumbbell") ||
      lower.includes("dumbell") ||
      /\bdb\b/.test(lower) ||
      lower.includes("goblet") ||
      lower.includes("arnold") ||
      lower.includes("hammer curl") ||
      lower.includes("lateral raise") ||
      lower.includes("front raise") ||
      lower.includes("bulgarian") ||
      lower.includes("farmer") ||
      lower.includes("suitcase")
    ) {
      equipment = "dumbbell";
    } else if (BODYWEIGHT_KEYWORDS.some((kw) => lower.includes(kw))) {
      equipment = "bodyweight";
    } else if (
      lower.includes("barbell") ||
      lower.includes("bench") ||
      lower.includes("squat") ||
      lower.includes("deadlift") ||
      lower.includes("rdl") ||
      lower.includes("ez-bar") ||
      lower.includes("pendlay") ||
      lower.includes("hip thrust") ||
      lower.includes("overhead press") ||
      lower.includes("military press") ||
      lower.includes("skull") ||
      lower.includes("row")
    ) {
      equipment = "barbell";
    } else {
      equipment = "dumbbell";
    }
  } else if (isMachineExerciseName(name)) {
    equipment = "machine";
  }

  let muscleGroup: MuscleGroup = explicitMuscle || catalogMatch?.muscleGroup || "chest";
  if (!explicitMuscle && !catalogMatch) {
    if (
      lower.includes("push-up") ||
      lower.includes("pushup") ||
      lower.includes("pull-up") ||
      lower.includes("pullup") ||
      lower.includes("plank")
    ) {
      muscleGroup = "free_body";
    } else if (
      lower.includes("squat") ||
      lower.includes("lunge") ||
      lower.includes("launge") ||
      lower.includes("rdl") ||
      lower.includes("romanian") ||
      lower.includes("leg") ||
      lower.includes("calf") ||
      lower.includes("glute") ||
      lower.includes("hip thrust") ||
      lower.includes("step-up")
    ) {
      muscleGroup = "legs";
    } else if (
      lower.includes("deadlift") ||
      lower.includes("row") ||
      lower.includes("back extension") ||
      lower.includes("pulldown") ||
      lower.includes("lat") ||
      lower.includes("chin")
    ) {
      muscleGroup = "back";
    } else if (
      lower.includes("shoulder") ||
      lower.includes("overhead dumbbell") ||
      lower.includes("shrug") ||
      lower.includes("arnold") ||
      lower.includes("lateral") ||
      lower.includes("front raise") ||
      lower.includes("military") ||
      lower.includes("rear delt")
    ) {
      muscleGroup = "shoulders";
    } else if (
      lower.includes("curl") ||
      lower.includes("tricep") ||
      lower.includes("bicep") ||
      lower.includes("hammer") ||
      lower.includes("skull")
    ) {
      muscleGroup = "arms";
    } else {
      muscleGroup = "chest";
    }
  }

  const metricType: PrMetricType =
    catalogMatch?.metricType ||
    (lower.includes("plank")
      ? lower.includes("weighted")
        ? "weighted_duration"
        : "duration"
      : (lower.includes("push-up") ||
          lower.includes("pushup") ||
          lower.includes("pull-up") ||
          lower.includes("pullup") ||
          lower.includes("back extension")) &&
        !lower.includes("weighted")
      ? "reps_only"
      : "weight_reps");

  const prEligible =
    equipment === "barbell" ||
    equipment === "dumbbell" ||
    equipment === "plates" ||
    equipment === "bodyweight";

  return { equipment, muscleGroup, prEligible, metricType };
}

export function isMachineExerciseName(name: string): boolean {
  const lower = name.toLowerCase();
  if (lower.includes("leg curl") && !lower.includes("machine") && !lower.includes("cable")) {
    return false;
  }
  return MACHINE_KEYWORDS.some((kw) => lower.includes(kw));
}

export function getEquipmentLabel(eq?: EquipmentType): string {
  if (eq === "barbell") return "Barbell";
  if (eq === "dumbbell") return "Dumbbell";
  if (eq === "plates") return "Plates";
  if (eq === "machine") return "Machine (No PR)";
  return "Free Body";
}

export function getMuscleGroupLabel(mg?: MuscleGroup): string {
  if (mg === "chest") return "Chest";
  if (mg === "back") return "Back";
  if (mg === "legs") return "Legs";
  if (mg === "shoulders") return "Shoulders";
  if (mg === "arms") return "Biceps & Triceps";
  if (mg === "free_body") return "Free Body";
  return "Other";
}

export function formatDurationSeconds(totalSeconds?: number): string {
  const s = Math.max(0, Math.round(totalSeconds || 0));
  if (s < 60) return `${s}s`;
  const mins = Math.floor(s / 60);
  const rem = s % 60;
  return rem === 0 ? `${mins}m` : `${mins}m ${String(rem).padStart(2, "0")}s`;
}

export function formatPrDisplay(pr: PersonalRecord): { primary: string; secondary: string } {
  const metric = pr.metricType || classifyExercise(pr.exerciseName).metricType;
  if (metric === "duration" || metric === "weighted_duration" || (pr.maxDurationSeconds || 0) > 0) {
    const timeLabel = formatDurationSeconds(pr.maxDurationSeconds);
    return pr.maxWeight > 0
      ? { primary: `${pr.maxWeight} kg • ${timeLabel}`, secondary: "Weighted Plank" }
      : { primary: timeLabel, secondary: "Total Plank Time" };
  }
  if (metric === "reps_only" || pr.maxWeight <= 0) {
    return {
      primary: pr.maxWeight > 0 ? `${pr.maxWeight} kg × ${pr.maxReps}` : `${pr.maxReps} reps`,
      secondary: pr.maxWeight > 0 ? "Weighted Free Body" : "Max Reps",
    };
  }
  return {
    primary: `${pr.maxWeight} kg × ${pr.maxReps}`,
    secondary: `1RM ~${pr.estimated1RM}kg`,
  };
}

export const DEFAULT_WATER_TIMES = ["08:00", "11:00", "14:00", "17:00", "20:00"];

export const DEFAULT_NOTIFICATION_PREFS: NotificationPrefs = {
  workoutReminder: true,
  workoutTime: "07:00",
  mealHydrationReminder: true,
  waterReminderTimes: DEFAULT_WATER_TIMES,
  expiryAlert: true,
};

export function getLocalDateKey(date = new Date()): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function getYesterdayDateKey(date = new Date()): string {
  const copy = new Date(date);
  copy.setDate(copy.getDate() - 1);
  return getLocalDateKey(copy);
}

export function createEmptyDailyLog(dateKey = getLocalDateKey()): DailyLog {
  return {
    date: dateKey,
    waterGlasses: 0,
    waterGoal: 8,
    waterIntakeTimes: [],
    stepsCount: 0,
    sleepHours: 0,
    completedContentIds: [],
    eatenMeals: [],
    extraCalories: 0,
    extraProtein: 0,
  };
}

export function getTodayDailyLog(
  profile: UserProfile | null | undefined,
  dateKey = getLocalDateKey()
): DailyLog {
  const existing = profile?.dailyLogs?.[dateKey];
  if (!existing) {
    return createEmptyDailyLog(dateKey);
  }
  return {
    ...createEmptyDailyLog(dateKey),
    ...existing,
    waterGoal: existing.waterGoal || 8,
    waterIntakeTimes: existing.waterIntakeTimes ?? [],
    completedContentIds: existing.completedContentIds ?? [],
    eatenMeals: existing.eatenMeals ?? [],
  };
}

export function computeNextStreak(
  currentStreak = 0,
  lastActiveDate?: string,
  todayKey = getLocalDateKey()
): number {
  if (lastActiveDate === todayKey) {
    return Math.max(currentStreak, 1);
  }
  if (lastActiveDate === getYesterdayDateKey()) {
    return Math.max(currentStreak, 0) + 1;
  }
  return 1;
}

export function getDaysSinceActive(lastActiveDate?: string): number | null {
  if (!lastActiveDate) return null;
  const parsed = new Date(`${lastActiveDate}T00:00:00`);
  if (Number.isNaN(parsed.getTime())) return null;
  const today = new Date(`${getLocalDateKey()}T00:00:00`);
  const diff = Math.floor((today.getTime() - parsed.getTime()) / (1000 * 60 * 60 * 24));
  return Math.max(diff, 0);
}

export function getDefaultGoalForBmi(bmiCategory?: BmiCategory): FitnessGoal {
  if (bmiCategory === "underweight") return "muscle_gain";
  if (bmiCategory === "overweight") return "fat_loss";
  return "maintenance";
}

export function getGoalLabel(goal: FitnessGoal): string {
  if (goal === "fat_loss") return "Fat Loss";
  if (goal === "muscle_gain") return "Muscle Gain";
  return "Maintenance";
}

export function getDietPreferenceLabel(pref: DietPreference): string {
  if (pref === "veg") return "Veg";
  if (pref === "non_veg") return "Non-Veg";
  return "Eggetarian";
}

export function computeMacroTargets({
  weight,
  height,
  bmiCategory,
  goal,
}: {
  weight?: number;
  height?: number;
  bmiCategory?: BmiCategory;
  goal?: FitnessGoal;
}) {
  const effectiveGoal = goal || getDefaultGoalForBmi(bmiCategory);
  const w = weight && weight > 0 ? weight : 70;
  const h = height && height > 0 ? height : 170;

  const bmr = 10 * w + 6.25 * h - 5 * 26 - 60;
  const maintenance = Math.max(1500, Math.round(bmr * 1.45));

  const calories =
    effectiveGoal === "fat_loss"
      ? Math.max(1350, maintenance - 400)
      : effectiveGoal === "muscle_gain"
      ? maintenance + 350
      : maintenance;

  const protein = Math.round(w * (effectiveGoal === "fat_loss" ? 1.8 : 1.7));
  const fats = Math.round((calories * 0.25) / 9);
  const remainingCals = Math.max(200, calories - protein * 4 - fats * 9);
  const carbs = Math.round(remainingCals / 4);

  return { calories, protein, carbs, fats, goal: effectiveGoal };
}

export function normalizeExerciseKey(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

export function parseExercisesFromContent(content?: string, fallbackTitle?: string) {
  if (!content) {
    return fallbackTitle
      ? [{ name: fallbackTitle, target: "3 × 10", defaultSets: 3, defaultReps: 10 }]
      : [];
  }

  const lines = content
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  const parsed: { name: string; target: string; defaultSets: number; defaultReps: number }[] = [];

  for (const rawLine of lines) {
    if (!rawLine.startsWith("•") && !rawLine.startsWith("-") && !/^\d+\./.test(rawLine)) {
      continue;
    }

    const cleaned = rawLine.replace(/^[•\-*\d.]+\s*/, "").trim();
    if (!cleaned) continue;

    const colonIdx = cleaned.indexOf(":");
    let name = cleaned;
    let target = "3 × 10";
    if (colonIdx > 0) {
      name = cleaned.slice(0, colonIdx).trim();
      target = cleaned.slice(colonIdx + 1).trim() || "3 × 10";
    }

    const setRepMatch = cleaned.match(/(\d+)\s*[×xX]\s*(\d+)/);
    const defaultSets = setRepMatch ? Math.min(Math.max(Number(setRepMatch[1]), 1), 6) : 3;
    const defaultReps = setRepMatch ? Math.min(Math.max(Number(setRepMatch[2]), 1), 50) : 10;

    parsed.push({ name: name.slice(0, 80), target, defaultSets, defaultReps });
  }

  if (parsed.length === 0 && fallbackTitle) {
    return [{ name: fallbackTitle, target: "3 × 10", defaultSets: 3, defaultReps: 10 }];
  }

  return parsed.slice(0, 12);
}

export function parseDietMealsFromContent(content?: string, description?: string) {
  const source = content || description || "";
  const lines = source
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  const meals: {
    id: string;
    label: string;
    detail: string;
    swapHint: Record<DietPreference, string>;
  }[] = [];

  for (let i = 0; i < lines.length; i += 1) {
    const raw = lines[i];
    const isBullet = raw.startsWith("•") || raw.startsWith("-") || /^\d+\./.test(raw);
    const hasMealLabel =
      /^(breakfast|lunch|dinner|snack|pre-workout|post-workout|evening|morning|meal\s*\d|\d{1,2}:\d{2})/i.test(
        raw.replace(/^[•\-*\d.]+\s*/, "")
      );

    if (!isBullet && !hasMealLabel) continue;

    const cleaned = raw.replace(/^[•\-*\d.]+\s*/, "").trim();
    const colonIdx = cleaned.indexOf(":");
    const label = colonIdx > 0 ? cleaned.slice(0, colonIdx).trim() : `Meal ${meals.length + 1}`;
    const detail = colonIdx > 0 ? cleaned.slice(colonIdx + 1).trim() : cleaned;

    if (!detail) continue;

    meals.push({
      id: `${label.toLowerCase().replace(/[^a-z0-9]+/g, "_")}_${i}`,
      label,
      detail,
      swapHint: {
        veg: "Veg swap: Paneer / Tofu / Soya chunks / Sprouts / Curd",
        non_veg: "Non-Veg swap: Chicken breast / Fish / Lean turkey",
        eggetarian: "Egg swap: 3–4 egg whites + 1–2 whole eggs / Egg bhurji",
      },
    });
  }

  if (meals.length === 0 && source.trim()) {
    meals.push({
      id: "full_day_diet",
      label: "Daily Meal Plan",
      detail: source.trim(),
      swapHint: {
        veg: "Veg swap: Paneer, Tofu, Soya chunks, Lentils & Curd",
        non_veg: "Non-Veg swap: Grilled Chicken, Fish & Lean meats",
        eggetarian: "Egg swap: Whole eggs, Egg whites & Paneer/Curd",
      },
    });
  }

  return meals;
}

export function estimate1RM(weight: number, reps: number): number {
  if (!weight || weight <= 0 || !reps || reps <= 0) return 0;
  if (reps === 1) return Number(weight.toFixed(1));
  return Number((weight * (1 + reps / 30)).toFixed(1));
}

export function getLastExercisePerformance(
  workoutLogs: WorkoutLogEntry[] | undefined,
  exerciseName: string
) {
  if (!workoutLogs || workoutLogs.length === 0) return null;
  const targetKey = normalizeExerciseKey(exerciseName);
  const sorted = [...workoutLogs].sort((a, b) => b.loggedAt.localeCompare(a.loggedAt));

  for (const entry of sorted) {
    const found = entry.exercises.find((ex) => normalizeExerciseKey(ex.name) === targetKey);
    if (found && found.sets.length > 0) {
      const bestSet = [...found.sets].sort((a, b) => b.weight - a.weight || b.reps - a.reps)[0];
      if (bestSet && (bestSet.weight > 0 || bestSet.reps > 0)) {
        return { weight: bestSet.weight, reps: bestSet.reps, date: entry.date };
      }
    }
  }
  return null;
}

export function evaluateWorkoutAndPrs({
  exercises,
  existingPrs,
  nowIso = new Date().toISOString(),
}: {
  exercises: WorkoutExerciseLog[];
  existingPrs?: Record<string, PersonalRecord>;
  nowIso?: string;
}) {
  let totalVolume = 0;
  const updatedPrs: Record<string, PersonalRecord> = { ...(existingPrs || {}) };
  const newPrExercises: string[] = [];
  const skippedMachineExercises: string[] = [];

  for (const ex of exercises) {
    const key = normalizeExerciseKey(ex.name);
    if (!key) continue;

    const { equipment, muscleGroup, prEligible } = classifyExercise(
      ex.name,
      ex.equipment,
      ex.muscleGroup
    );

    for (const set of ex.sets) {
      const w = Number(set.weight) || 0;
      const r = Number(set.reps) || 0;
      totalVolume += w * r;

      if (w <= 0 || r <= 0) continue;

      if (!prEligible) {
        if (equipment === "machine" && !skippedMachineExercises.includes(ex.name)) {
          skippedMachineExercises.push(ex.name);
        }
        continue;
      }

      const rawEquipment = equipment as RawPrEquipment;
      const e1rm = estimate1RM(w, r);
      const prev = updatedPrs[key];

      if (!prev || w > prev.maxWeight || e1rm > prev.estimated1RM) {
        updatedPrs[key] = {
          exerciseName: ex.name,
          equipment: rawEquipment,
          muscleGroup,
          maxWeight: Math.max(w, prev?.maxWeight || 0),
          maxReps: w >= (prev?.maxWeight || 0) ? r : prev?.maxReps || r,
          estimated1RM: Math.max(e1rm, prev?.estimated1RM || 0),
          achievedAt: nowIso,
        };
        if (!newPrExercises.includes(ex.name)) {
          newPrExercises.push(ex.name);
        }
      }
    }
  }

  return {
    totalVolume: Math.round(totalVolume),
    updatedPrs,
    newPrExercises,
    skippedMachineExercises,
  };
}

export type RankedPrLeaderboardRow = {
  uid: string;
  name: string;
  photoUrl?: string;
  planLevel: number;
  streak: number;
  bestPr: PersonalRecord;
};

export function rankLeaderboardByPr(
  entries: LeaderboardEntry[],
  filters: {
    muscleFilter: "all" | MuscleGroup;
    equipmentFilter: "all" | RawPrEquipment;
    liftFilter: string;
  }
): RankedPrLeaderboardRow[] {
  const rows: RankedPrLeaderboardRow[] = [];

  for (const entry of entries) {
    const prs = Object.values(entry.personalRecords || {});
    const matching = prs.filter((pr) => {
      const classified = classifyExercise(pr.exerciseName, pr.equipment, pr.muscleGroup);
      if (!classified.prEligible) return false;
      if (filters.muscleFilter !== "all" && classified.muscleGroup !== filters.muscleFilter) {
        return false;
      }
      if (
        filters.equipmentFilter !== "all" &&
        classified.equipment !== filters.equipmentFilter
      ) {
        return false;
      }
      if (filters.liftFilter !== "all") {
        const prKey = normalizeExerciseKey(pr.exerciseName);
        const targetKey = normalizeExerciseKey(filters.liftFilter);
        if (prKey !== targetKey && !prKey.includes(targetKey)) {
          return false;
        }
      }
      return (
        pr.maxWeight > 0 ||
        pr.maxReps > 0 ||
        (pr.maxDurationSeconds || 0) > 0
      );
    });

    if (matching.length === 0) continue;

    matching.sort(
      (a, b) =>
        b.maxWeight - a.maxWeight ||
        (b.maxDurationSeconds || 0) - (a.maxDurationSeconds || 0) ||
        b.estimated1RM - a.estimated1RM ||
        b.maxReps - a.maxReps
    );

    rows.push({
      uid: entry.uid,
      name: entry.name,
      photoUrl: entry.photoUrl,
      planLevel: entry.planLevel,
      streak: entry.streak,
      bestPr: {
        ...matching[0],
        equipment:
          matching[0].equipment ||
          (classifyExercise(matching[0].exerciseName).equipment as RawPrEquipment),
        muscleGroup:
          matching[0].muscleGroup ||
          classifyExercise(matching[0].exerciseName).muscleGroup,
        metricType:
          matching[0].metricType ||
          classifyExercise(matching[0].exerciseName).metricType,
      },
    });
  }

  return rows.sort(
    (a, b) =>
      b.bestPr.maxWeight - a.bestPr.maxWeight ||
      (b.bestPr.maxDurationSeconds || 0) - (a.bestPr.maxDurationSeconds || 0) ||
      b.bestPr.estimated1RM - a.bestPr.estimated1RM ||
      b.bestPr.maxReps - a.bestPr.maxReps
  );
}

export function getMonthlyWorkoutsCount(profile: UserProfile | null | undefined): number {
  const monthPrefix = getLocalDateKey().slice(0, 7);
  const logs = profile?.dailyLogs || {};
  let count = 0;
  for (const [dateKey, dayLog] of Object.entries(logs)) {
    if (dateKey.startsWith(monthPrefix) && (dayLog.completedContentIds?.length || 0) > 0) {
      count += 1;
    }
  }
  return count;
}

async function syncLeaderboardBestEffort(
  uid: string,
  profile: UserProfile,
  nextStreak: number,
  nextDailyLogs: Record<string, DailyLog>,
  nextPersonalRecords?: Record<string, PersonalRecord>
) {
  try {
    const updatedProfile: UserProfile = {
      ...profile,
      streak: nextStreak,
      dailyLogs: nextDailyLogs,
      personalRecords: nextPersonalRecords ?? profile.personalRecords,
    };
    const monthlyWorkouts = getMonthlyWorkoutsCount(updatedProfile);
    const monthlyPoints = monthlyWorkouts * 20 + nextStreak * 10;

    await setDoc(
      doc(db, "leaderboard", uid),
      {
        uid,
        name: profile.name || profile.email?.split("@")[0] || "Member",
        photoUrl: profile.photoUrl || "",
        streak: nextStreak,
        monthlyWorkouts,
        monthlyPoints,
        planLevel: profile.subscription?.planLevel || 1,
        personalRecords: updatedProfile.personalRecords || {},
        updatedAt: new Date().toISOString(),
      },
      { merge: true }
    );
  } catch {
    // Non-fatal if leaderboard rules are not deployed yet
  }
}

export async function updateUserProfilePhoto(
  uid: string,
  currentProfile: UserProfile | null,
  photoUrl: string
) {
  const nowIso = new Date().toISOString();
  await setDoc(
    doc(db, "users", uid),
    {
      uid,
      photoUrl,
      updatedAt: nowIso,
    },
    { merge: true }
  );

  if (currentProfile) {
    await syncLeaderboardBestEffort(
      uid,
      { ...currentProfile, photoUrl },
      currentProfile.streak || 0,
      currentProfile.dailyLogs || {}
    );
  }
}

export async function saveDailyLogPatch(
  uid: string,
  currentProfile: UserProfile | null,
  patch: Partial<DailyLog>
) {
  const todayKey = getLocalDateKey();
  const currentDayLog = getTodayDailyLog(currentProfile, todayKey);
  const nextDayLog: DailyLog = {
    ...currentDayLog,
    ...patch,
    date: todayKey,
    updatedAt: new Date().toISOString(),
  };

  const nextDailyLogs = {
    ...(currentProfile?.dailyLogs || {}),
    [todayKey]: nextDayLog,
  };

  const hasActivity =
    nextDayLog.waterGlasses > 0 ||
    nextDayLog.stepsCount > 0 ||
    nextDayLog.sleepHours > 0 ||
    nextDayLog.completedContentIds.length > 0 ||
    nextDayLog.eatenMeals.length > 0;

  const nextStreak = hasActivity
    ? computeNextStreak(currentProfile?.streak, currentProfile?.lastActiveDate, todayKey)
    : currentProfile?.streak || 0;

  const updates: Record<string, unknown> = {
    dailyLogs: nextDailyLogs,
    updatedAt: new Date().toISOString(),
  };

  if (hasActivity) {
    updates.streak = nextStreak;
    updates.lastActiveDate = todayKey;
  }

  await updateDoc(doc(db, "users", uid), updates);

  if (currentProfile && hasActivity) {
    void syncLeaderboardBestEffort(uid, currentProfile, nextStreak, nextDailyLogs);
  }

  return nextDayLog;
}

export async function toggleContentCompletion(
  uid: string,
  currentProfile: UserProfile | null,
  contentId: string
) {
  const todayKey = getLocalDateKey();
  const currentDayLog = getTodayDailyLog(currentProfile, todayKey);
  const alreadyDone = currentDayLog.completedContentIds.includes(contentId);
  const completedContentIds = alreadyDone
    ? currentDayLog.completedContentIds.filter((id) => id !== contentId)
    : [...currentDayLog.completedContentIds, contentId];

  const nextDayLog: DailyLog = {
    ...currentDayLog,
    completedContentIds,
    updatedAt: new Date().toISOString(),
  };
  const nextDailyLogs = {
    ...(currentProfile?.dailyLogs || {}),
    [todayKey]: nextDayLog,
  };

  const nextStreak =
    !alreadyDone || completedContentIds.length > 0
      ? computeNextStreak(currentProfile?.streak, currentProfile?.lastActiveDate, todayKey)
      : currentProfile?.streak || 0;

  const updates: Record<string, unknown> = {
    dailyLogs: nextDailyLogs,
    updatedAt: new Date().toISOString(),
  };

  if (!alreadyDone) {
    updates.streak = nextStreak;
    updates.lastActiveDate = todayKey;
  }

  await updateDoc(doc(db, "users", uid), updates);

  if (currentProfile) {
    void syncLeaderboardBestEffort(uid, currentProfile, nextStreak, nextDailyLogs);
  }

  return { completed: !alreadyDone, streak: nextStreak };
}

export async function saveWorkoutSessionLog(
  uid: string,
  currentProfile: UserProfile | null,
  input: {
    contentId: string;
    title: string;
    dayNumber: number;
    exercises: WorkoutExerciseLog[];
  }
) {
  const nowIso = new Date().toISOString();
  const todayKey = getLocalDateKey();

  const { totalVolume, updatedPrs, newPrExercises, skippedMachineExercises } =
    evaluateWorkoutAndPrs({
      exercises: input.exercises,
      existingPrs: currentProfile?.personalRecords,
      nowIso,
    });

  const newEntry: WorkoutLogEntry = {
    id: `wlog_${Date.now()}`,
    contentId: input.contentId,
    title: input.title,
    dayNumber: input.dayNumber,
    date: todayKey,
    exercises: input.exercises,
    totalVolume,
    loggedAt: nowIso,
  };

  const nextWorkoutLogs = [newEntry, ...(currentProfile?.workoutLogs || [])].slice(0, 50);

  const currentDayLog = getTodayDailyLog(currentProfile, todayKey);
  const completedContentIds = currentDayLog.completedContentIds.includes(input.contentId)
    ? currentDayLog.completedContentIds
    : [...currentDayLog.completedContentIds, input.contentId];

  const nextDailyLogs = {
    ...(currentProfile?.dailyLogs || {}),
    [todayKey]: {
      ...currentDayLog,
      completedContentIds,
      updatedAt: nowIso,
    },
  };

  const nextStreak = computeNextStreak(
    currentProfile?.streak,
    currentProfile?.lastActiveDate,
    todayKey
  );

  await updateDoc(doc(db, "users", uid), {
    workoutLogs: nextWorkoutLogs,
    personalRecords: updatedPrs,
    dailyLogs: nextDailyLogs,
    streak: nextStreak,
    lastActiveDate: todayKey,
    updatedAt: nowIso,
  });

  if (currentProfile) {
    void syncLeaderboardBestEffort(
      uid,
      currentProfile,
      nextStreak,
      nextDailyLogs,
      updatedPrs
    );
  }

  return { totalVolume, newPrExercises, skippedMachineExercises };
}

export async function saveRawPersonalRecord(
  uid: string,
  currentProfile: UserProfile | null,
  input: {
    exerciseName: string;
    equipment: RawPrEquipment;
    muscleGroup: MuscleGroup;
    metricType?: PrMetricType;
    weight: number;
    reps: number;
    durationSeconds?: number;
  }
): Promise<PersonalRecord> {
  const trimmedName = input.exerciseName.trim();
  if (!trimmedName) {
    throw new Error("Exercise name is required.");
  }
  if (isMachineExerciseName(trimmedName)) {
    throw new Error(
      "Machine weights are excluded from PRs. Enter a raw Barbell, Dumbbell, or Free Body exercise only."
    );
  }

  const metricType =
    input.metricType ||
    classifyExercise(trimmedName, input.equipment, input.muscleGroup).metricType;

  const weight = Number(input.weight) || 0;
  const reps = Number(input.reps) || 0;
  const durationSeconds = Number(input.durationSeconds) || 0;

  if (metricType === "duration" || metricType === "weighted_duration") {
    if (durationSeconds <= 0) {
      throw new Error("Enter total plank time in seconds (e.g. 90).");
    }
    if (metricType === "weighted_duration" && weight <= 0) {
      throw new Error("Enter added weight in kg for Weighted Plank.");
    }
  } else if (metricType === "reps_only") {
    if (reps <= 0) {
      throw new Error("Enter total reps completed.");
    }
  } else {
    if (weight <= 0 && input.equipment !== "bodyweight") {
      throw new Error("Enter a valid weight in kg.");
    }
    if (reps <= 0) {
      throw new Error("Enter valid reps.");
    }
  }

  const key = normalizeExerciseKey(trimmedName);
  const nowIso = new Date().toISOString();
  const e1rm = weight > 0 && reps > 0 ? estimate1RM(weight, reps) : 0;
  const existingPrs = { ...(currentProfile?.personalRecords || {}) };
  const prev = existingPrs[key];

  const record: PersonalRecord = {
    exerciseName: trimmedName,
    equipment: input.equipment,
    muscleGroup: input.muscleGroup,
    metricType,
    maxWeight: Math.max(weight, prev?.maxWeight || 0),
    maxReps:
      metricType === "duration" || metricType === "weighted_duration"
        ? 0
        : weight > (prev?.maxWeight || 0)
        ? reps
        : Math.max(reps, prev?.maxReps || 0),
    maxDurationSeconds:
      metricType === "duration" || metricType === "weighted_duration"
        ? Math.max(durationSeconds, prev?.maxDurationSeconds || 0)
        : prev?.maxDurationSeconds || 0,
    estimated1RM: Math.max(e1rm, prev?.estimated1RM || 0),
    achievedAt: nowIso,
  };

  const updatedPrs = {
    ...existingPrs,
    [key]: record,
  };

  await updateDoc(doc(db, "users", uid), {
    personalRecords: updatedPrs,
    updatedAt: nowIso,
  });

  if (currentProfile) {
    void syncLeaderboardBestEffort(
      uid,
      currentProfile,
      currentProfile.streak || 0,
      currentProfile.dailyLogs || {},
      updatedPrs
    );
  }

  return record;
}

export async function updateNutritionPreferences(
  uid: string,
  patch: { fitnessGoal?: FitnessGoal; dietPreference?: DietPreference }
) {
  const updates: Record<string, unknown> = {
    updatedAt: new Date().toISOString(),
  };
  if (patch.fitnessGoal) updates.fitnessGoal = patch.fitnessGoal;
  if (patch.dietPreference) updates.dietPreference = patch.dietPreference;
  await updateDoc(doc(db, "users", uid), updates);
}

export async function addBodyMeasurementEntry(
  uid: string,
  currentProfile: UserProfile | null,
  entry: Omit<BodyMeasurementEntry, "id" | "date">
) {
  const nextEntry: BodyMeasurementEntry = {
    id: `meas_${Date.now()}`,
    date: getLocalDateKey(),
    ...entry,
  };
  const nextMeasurements = [nextEntry, ...(currentProfile?.measurements || [])].slice(0, 40);
  await updateDoc(doc(db, "users", uid), {
    measurements: nextMeasurements,
    updatedAt: new Date().toISOString(),
  });
}

export async function submitWeeklyCheckIn(
  uid: string,
  currentProfile: UserProfile | null,
  checkIn: Omit<WeeklyCheckIn, "id" | "date">
) {
  const nextCheckIn: WeeklyCheckIn = {
    id: `chk_${Date.now()}`,
    date: getLocalDateKey(),
    ...checkIn,
  };
  const nextList = [nextCheckIn, ...(currentProfile?.weeklyCheckIns || [])].slice(0, 24);
  await updateDoc(doc(db, "users", uid), {
    weeklyCheckIns: nextList,
    updatedAt: new Date().toISOString(),
  });
}

export async function saveNotificationPrefs(uid: string, prefs: NotificationPrefs) {
  await updateDoc(doc(db, "users", uid), {
    notificationPrefs: prefs,
    updatedAt: new Date().toISOString(),
  });
}

export async function fetchLeaderboardEntries(
  currentProfile: UserProfile | null,
  uid?: string
): Promise<LeaderboardEntry[]> {
  try {
    const snapshot = await getDocs(collection(db, "leaderboard"));
    const rows = snapshot.docs.map((d) => d.data() as LeaderboardEntry);
    if (rows.length > 0) {
      return rows.sort(
        (a, b) => b.monthlyPoints - a.monthlyPoints || b.streak - a.streak
      );
    }
  } catch {
    // Fallback if rules aren't deployed yet
  }

  if (!uid || !currentProfile) return [];
  const streak = currentProfile.streak || 0;
  const monthlyWorkouts = getMonthlyWorkoutsCount(currentProfile);
  return [
    {
      uid,
      name: currentProfile.name || "You",
      photoUrl: currentProfile.photoUrl || "",
      streak,
      monthlyWorkouts,
      monthlyPoints: monthlyWorkouts * 20 + streak * 10,
      planLevel: currentProfile.subscription?.planLevel || 1,
      personalRecords: currentProfile.personalRecords || {},
      updatedAt: new Date().toISOString(),
    },
  ];
}
