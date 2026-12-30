"use client";

import { Suspense, useEffect, useMemo, useState } from "react";
import { doc, updateDoc } from "firebase/firestore";
import { AppShell } from "@/components/app-shell";
import { useRouteProtection } from "@/hooks/use-route-protection";
import { db } from "@/lib/firebase";
import { calculateBmi, getBmiCategory } from "@/lib/bmi";
import {
  addBodyMeasurementEntry,
  getLocalDateKey,
  submitWeeklyCheckIn,
} from "@/lib/fitness";
import { dismissToast, notifyError, notifyLoading, notifySuccess, notifyWarning } from "@/lib/toast";

type ProgressPhotoItem = {
  id: string;
  date: string;
  pose: "Front" | "Side" | "Back";
  uri: string;
  note?: string;
};

const PHOTO_STORAGE_PREFIX = "gym_progress_photos_";

export default function ProgressPage() {
  return (
    <Suspense fallback={<PageLoader label="Loading progress hub..." />}>
      <ProgressPageContent />
    </Suspense>
  );
}

function ProgressPageContent() {
  const { user, profile, loading, canRender, refreshProfile } =
    useRouteProtection("authenticated");

  const [weightInput, setWeightInput] = useState("");
  const [savingWeight, setSavingWeight] = useState(false);

  const [waist, setWaist] = useState("");
  const [chest, setChest] = useState("");
  const [arms, setArms] = useState("");
  const [thighs, setThighs] = useState("");
  const [bodyFat, setBodyFat] = useState("");
  const [savingMeas, setSavingMeas] = useState(false);

  const [energy, setEnergy] = useState(4);
  const [sleepHours, setSleepHours] = useState("7.5");
  const [soreness, setSoreness] = useState(2);
  const [dietAdherence, setDietAdherence] = useState("85");
  const [checkInNotes, setCheckInNotes] = useState("");
  const [savingCheckIn, setSavingCheckIn] = useState(false);

  const [photos, setPhotos] = useState<ProgressPhotoItem[]>([]);
  const [photoPose, setPhotoPose] = useState<"Front" | "Side" | "Back">("Front");
  const [photoNote, setPhotoNote] = useState("");

  const storageKey = user?.uid ? `${PHOTO_STORAGE_PREFIX}${user.uid}` : "";

  useEffect(() => {
    if (!storageKey) return;
    try {
      const raw = localStorage.getItem(storageKey);
      if (!raw) return;
      const parsed = JSON.parse(raw) as ProgressPhotoItem[];
      if (Array.isArray(parsed)) setPhotos(parsed);
    } catch {
      // Ignore storage failure
    }
  }, [storageKey]);

  const persistPhotos = (next: ProgressPhotoItem[]) => {
    setPhotos(next);
    if (!storageKey) return;
    try {
      localStorage.setItem(storageKey, JSON.stringify(next));
    } catch {
      notifyWarning("Photo storage limit reached in browser local storage.");
    }
  };

  const handleLogWeight = async () => {
    if (!user?.uid) return;
    const w = Number(weightInput);
    if (!Number.isFinite(w) || w < 20 || w > 300) {
      notifyWarning("Enter a valid weight between 20 and 300 kg.");
      return;
    }
    setSavingWeight(true);
    const toastId = notifyLoading("Saving weight...");
    try {
      const height = profile?.height || 170;
      const newBmi = calculateBmi(w, height);
      const todayKey = getLocalDateKey();
      const history = [...(profile?.weightHistory || [])].filter(
        (item) => item.date !== todayKey
      );
      history.push({ date: todayKey, weight: w, bmi: newBmi });
      history.sort((a, b) => a.date.localeCompare(b.date));

      await updateDoc(doc(db, "users", user.uid), {
        weight: w,
        bmi: newBmi,
        bmiCategory: getBmiCategory(newBmi),
        weightHistory: history.slice(-60),
        updatedAt: new Date().toISOString(),
      });
      await refreshProfile();
      setWeightInput("");
      dismissToast(toastId);
      notifySuccess("Weight & BMI trend updated!");
    } catch (error) {
      dismissToast(toastId);
      notifyError(error instanceof Error ? error.message : "Failed to save weight");
    } finally {
      setSavingWeight(false);
    }
  };

  const handleSaveMeasurements = async () => {
    if (!user?.uid) return;
    const entry = {
      waist: waist ? Number(waist) : undefined,
      chest: chest ? Number(chest) : undefined,
      arms: arms ? Number(arms) : undefined,
      thighs: thighs ? Number(thighs) : undefined,
      bodyFat: bodyFat ? Number(bodyFat) : undefined,
    };
    if (!entry.waist && !entry.chest && !entry.arms && !entry.thighs && !entry.bodyFat) {
      notifyWarning("Enter at least one measurement.");
      return;
    }
    setSavingMeas(true);
    try {
      await addBodyMeasurementEntry(user.uid, profile, entry);
      await refreshProfile();
      setWaist("");
      setChest("");
      setArms("");
      setThighs("");
      setBodyFat("");
      notifySuccess("Measurements saved!");
    } catch (error) {
      notifyError(error instanceof Error ? error.message : "Failed to save measurements");
    } finally {
      setSavingMeas(false);
    }
  };

  const handleSubmitCheckIn = async () => {
    if (!user?.uid) return;
    setSavingCheckIn(true);
    try {
      await submitWeeklyCheckIn(user.uid, profile, {
        energy,
        sleepHours: Number(sleepHours) || 7,
        soreness,
        dietAdherence: Math.min(100, Math.max(0, Number(dietAdherence) || 80)),
        notes: checkInNotes.trim(),
      });
      await refreshProfile();
      setCheckInNotes("");
      notifySuccess("Weekly check-in submitted to your trainer!");
    } catch (error) {
      notifyError(error instanceof Error ? error.message : "Failed to submit check-in");
    } finally {
      setSavingCheckIn(false);
    }
  };

  const handleUploadPhoto = (file?: File) => {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result !== "string") return;
      const next: ProgressPhotoItem[] = [
        {
          id: `ph_${Date.now()}`,
          date: getLocalDateKey(),
          pose: photoPose,
          uri: reader.result,
          note: photoNote.trim() || undefined,
        },
        ...photos,
      ].slice(0, 20);
      persistPhotos(next);
      setPhotoNote("");
      notifySuccess(`${photoPose} progress photo saved privately on this device.`);
    };
    reader.readAsDataURL(file);
  };

  const weightHistory = useMemo(() => {
    const list = profile?.weightHistory || [];
    if (list.length > 0) return list.slice(-10);
    if (profile?.weight) {
      return [
        {
          date: getLocalDateKey(),
          weight: profile.weight,
          bmi: profile.bmi || 0,
        },
      ];
    }
    return [];
  }, [profile?.bmi, profile?.weight, profile?.weightHistory]);

  const minW = Math.min(...weightHistory.map((w) => w.weight), 40);
  const maxW = Math.max(...weightHistory.map((w) => w.weight), minW + 5);
  const prs = useMemo(
    () =>
      Object.values(profile?.personalRecords || {}).sort(
        (a, b) => b.estimated1RM - a.estimated1RM
      ),
    [profile?.personalRecords]
  );

  const posePhotos = photos.filter((p) => p.pose === photoPose);
  const firstPosePhoto = posePhotos[posePhotos.length - 1];
  const latestPosePhoto = posePhotos[0];

  if (loading || !canRender) {
    return <PageLoader label="Loading progress hub..." />;
  }

  return (
    <AppShell title="Progress Hub">
      <div className="grid gap-6 lg:grid-cols-2">
        {/* Weight & BMI Trend */}
        <section className="panel-surface space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="heading-primary text-xl font-bold">Weight & BMI Trend</h2>
            <span className="theme-badge uppercase">{profile?.bmiCategory || "—"}</span>
          </div>

          {weightHistory.length === 0 ? (
            <p className="text-muted text-sm">Log your weight below to start tracking.</p>
          ) : (
            <div className="flex items-end justify-between gap-2 pt-2">
              {weightHistory.map((pt) => {
                const ratio = maxW === minW ? 0.6 : (pt.weight - minW) / (maxW - minW);
                const hPx = Math.round(28 + ratio * 76);
                return (
                  <div key={pt.date} className="flex flex-1 flex-col items-center gap-1">
                    <span className="text-[11px] font-bold">{pt.weight}</span>
                    <div className="flex h-28 w-full items-end justify-center rounded-lg bg-slate-100 p-1 dark:bg-gray-900">
                      <div
                        className="w-3.5 rounded-full bg-rose-500"
                        style={{ height: `${hPx}px` }}
                      />
                    </div>
                    <span className="text-muted text-[10px]">{pt.date.slice(5)}</span>
                  </div>
                );
              })}
            </div>
          )}

          <div className="flex gap-2">
            <input
              type="number"
              step="0.1"
              value={weightInput}
              onChange={(e) => setWeightInput(e.target.value)}
              placeholder="Today's weight (kg)"
              className="dark-input flex-1"
            />
            <button
              type="button"
              disabled={savingWeight}
              onClick={() => void handleLogWeight()}
              className="dark-button-primary px-5 py-2.5 text-sm font-semibold"
            >
              {savingWeight ? "Saving..." : "Log"}
            </button>
          </div>
        </section>

        {/* Personal Records */}
        <section className="panel-surface space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="heading-primary text-xl font-bold">Personal Records (PRs)</h2>
            <span className="text-muted text-xs">{prs.length} tracked</span>
          </div>

          {prs.length === 0 ? (
            <p className="text-muted text-sm">
              Log weights & reps inside any Workout on the Dashboard to unlock PRs.
            </p>
          ) : (
            <div className="space-y-2.5">
              {prs.slice(0, 6).map((pr) => (
                <div
                  key={pr.exerciseName}
                  className="dark-card flex items-center justify-between px-4 py-3"
                >
                  <div>
                    <p className="font-semibold">{pr.exerciseName}</p>
                    <p className="text-muted text-xs">
                      Est. 1RM: {pr.estimated1RM} kg • {pr.achievedAt.slice(0, 10)}
                    </p>
                  </div>
                  <span className="theme-badge">
                    {pr.maxWeight} kg × {pr.maxReps}
                  </span>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Body Measurements */}
        <section className="panel-surface space-y-4">
          <h2 className="heading-primary text-xl font-bold">Body Measurements</h2>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            <input
              type="number"
              step="0.1"
              value={waist}
              onChange={(e) => setWaist(e.target.value)}
              placeholder="Waist (cm)"
              className="dark-input"
            />
            <input
              type="number"
              step="0.1"
              value={chest}
              onChange={(e) => setChest(e.target.value)}
              placeholder="Chest (cm)"
              className="dark-input"
            />
            <input
              type="number"
              step="0.1"
              value={arms}
              onChange={(e) => setArms(e.target.value)}
              placeholder="Arms (cm)"
              className="dark-input"
            />
            <input
              type="number"
              step="0.1"
              value={thighs}
              onChange={(e) => setThighs(e.target.value)}
              placeholder="Thighs (cm)"
              className="dark-input"
            />
            <input
              type="number"
              step="0.1"
              value={bodyFat}
              onChange={(e) => setBodyFat(e.target.value)}
              placeholder="Body Fat (%)"
              className="dark-input"
            />
          </div>
          <button
            type="button"
            disabled={savingMeas}
            onClick={() => void handleSaveMeasurements()}
            className="dark-button-secondary w-full py-2.5 text-sm font-semibold"
          >
            {savingMeas ? "Saving..." : "Save Measurements"}
          </button>

          <div className="space-y-2">
            {(profile?.measurements || []).slice(0, 3).map((m) => (
              <div key={m.id} className="panel-muted px-4 py-2.5 text-xs">
                <span className="font-bold text-rose-500">{m.date}: </span>
                {[
                  m.waist ? `Waist ${m.waist}cm` : null,
                  m.chest ? `Chest ${m.chest}cm` : null,
                  m.arms ? `Arms ${m.arms}cm` : null,
                  m.thighs ? `Thighs ${m.thighs}cm` : null,
                  m.bodyFat ? `BF ${m.bodyFat}%` : null,
                ]
                  .filter(Boolean)
                  .join(" • ")}
              </div>
            ))}
          </div>
        </section>

        {/* Private Progress Photos */}
        <section className="panel-surface space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="heading-primary text-xl font-bold">Private Progress Photos</h2>
            <span className="theme-badge">Device Only</span>
          </div>
          <p className="text-muted text-xs">
            Stored privately in this browser for before/after comparison. Never shared publicly.
          </p>

          <div className="flex gap-2">
            {(["Front", "Side", "Back"] as const).map((pose) => (
              <button
                key={pose}
                type="button"
                onClick={() => setPhotoPose(pose)}
                className={`flex-1 rounded-full py-1.5 text-xs font-bold ${
                  photoPose === pose
                    ? "bg-rose-600 text-white"
                    : "border border-slate-200 dark:border-gray-800"
                }`}
              >
                {pose}
              </button>
            ))}
          </div>

          {posePhotos.length >= 2 ? (
            <div className="grid grid-cols-2 gap-3">
              <div>
                <p className="text-muted mb-1 text-xs">Before ({firstPosePhoto.date})</p>
                <img
                  src={firstPosePhoto.uri}
                  alt="Before progress"
                  className="h-44 w-full rounded-xl object-cover"
                />
              </div>
              <div>
                <p className="text-muted mb-1 text-xs">Latest ({latestPosePhoto.date})</p>
                <img
                  src={latestPosePhoto.uri}
                  alt="Latest progress"
                  className="h-44 w-full rounded-xl object-cover"
                />
              </div>
            </div>
          ) : latestPosePhoto ? (
            <div>
              <p className="text-muted mb-1 text-xs">
                Latest {photoPose} ({latestPosePhoto.date})
              </p>
              <img
                src={latestPosePhoto.uri}
                alt="Latest progress"
                className="h-44 w-full rounded-xl object-cover"
              />
            </div>
          ) : null}

          <div className="flex flex-col gap-2 sm:flex-row">
            <input
              type="text"
              value={photoNote}
              onChange={(e) => setPhotoNote(e.target.value)}
              placeholder="Optional note (e.g. Week 2)"
              className="dark-input flex-1"
            />
            <label className="dark-button-secondary cursor-pointer px-4 py-2.5 text-center text-xs font-semibold">
              Upload {photoPose}
              <input
                type="file"
                accept="image/*"
                className="hidden"
                onChange={(e) => handleUploadPhoto(e.target.files?.[0])}
              />
            </label>
          </div>
        </section>

        {/* Weekly Trainer Check-In */}
        <section className="panel-surface space-y-4 lg:col-span-2">
          <h2 className="heading-primary text-xl font-bold">Weekly Trainer Check-In</h2>
          <p className="text-muted text-sm">
            Share energy, sleep, soreness, and diet adherence with your trainer.
          </p>

          <div className="grid gap-4 md:grid-cols-4">
            <div>
              <label className="form-label">Energy (1–5)</label>
              <select
                value={energy}
                onChange={(e) => setEnergy(Number(e.target.value))}
                className="dark-input w-full"
              >
                {[1, 2, 3, 4, 5].map((n) => (
                  <option key={n} value={n}>
                    {n} / 5
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="form-label">Soreness (1–5)</label>
              <select
                value={soreness}
                onChange={(e) => setSoreness(Number(e.target.value))}
                className="dark-input w-full"
              >
                {[1, 2, 3, 4, 5].map((n) => (
                  <option key={n} value={n}>
                    {n} / 5
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="form-label">Avg Sleep (hrs)</label>
              <input
                type="number"
                step="0.5"
                value={sleepHours}
                onChange={(e) => setSleepHours(e.target.value)}
                className="dark-input w-full"
              />
            </div>
            <div>
              <label className="form-label">Diet Adherence (%)</label>
              <input
                type="number"
                value={dietAdherence}
                onChange={(e) => setDietAdherence(e.target.value)}
                className="dark-input w-full"
              />
            </div>
          </div>

          <textarea
            value={checkInNotes}
            onChange={(e) => setCheckInNotes(e.target.value)}
            placeholder="How did your workouts and meals feel this week?"
            className="dark-input min-h-24 w-full text-sm"
          />

          <button
            type="button"
            disabled={savingCheckIn}
            onClick={() => void handleSubmitCheckIn()}
            className="dark-button-primary px-6 py-3 text-sm font-semibold"
          >
            {savingCheckIn ? "Submitting..." : "Submit Weekly Check-In"}
          </button>
        </section>
      </div>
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
