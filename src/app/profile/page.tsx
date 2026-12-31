"use client";

import { Suspense, useMemo, useRef, useState, type ChangeEvent } from "react";
import { doc, updateDoc } from "firebase/firestore";
import { Camera, Trash2 } from "lucide-react";
import { AppShell } from "@/components/app-shell";
import { ProfileFieldCard } from "@/components/profile-field-card";
import { UserAvatar } from "@/components/user-avatar";
import { useRouteProtection } from "@/hooks/use-route-protection";
import { db } from "@/lib/firebase";
import { calculateBmi, getBmiCategory } from "@/lib/bmi";
import { getLocalDateKey, updateUserProfilePhoto } from "@/lib/fitness";
import { compressImageFileToDataUrl } from "@/lib/profile-photo";
import { dismissToast, notifyError, notifyLoading, notifySuccess, notifyWarning } from "@/lib/toast";

type EditableField = "phoneNumber" | "weight" | "height";

export default function ProfilePage() {
  return (
    <Suspense fallback={<PageLoader label="Loading profile..." />}>
      <ProfilePageContent />
    </Suspense>
  );
}

function ProfilePageContent() {
  const { user, profile, loading, canRender, refreshProfile, patchProfileLocal } = useRouteProtection("authenticated");
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [updatingPhoto, setUpdatingPhoto] = useState(false);
  const [editingField, setEditingField] = useState<EditableField | null>(null);
  const [drafts, setDrafts] = useState<Record<EditableField, string>>({
    phoneNumber: "",
    weight: "",
    height: ""
  });
  const [savingField, setSavingField] = useState<EditableField | null>(null);

  // Computed Values
  const bmiValue = calculateBmi(profile?.weight || 0, profile?.height || 0);
  const bmiCategory = getBmiCategory(bmiValue);

  const profileValues = useMemo(
    () => ({
      name: profile?.name || "Member",
      email: profile?.email || user?.email || "No email",
      phoneNumber: profile?.phoneNumber || "",
      weight: profile?.weight ? String(profile.weight) : "",
      height: profile?.height ? String(profile.height) : ""
    }),
    [profile, user?.email]
  );

  const beginEdit = (field: EditableField) => {
    setEditingField(field);
    setDrafts((current) => ({ ...current, [field]: profileValues[field] }));
  };

  const cancelEdit = () => {
    setEditingField(null);
  };

  const saveField = async (field: EditableField) => {
    if (!user?.uid) {
      return;
    }

    const nextValue = drafts[field].trim();
    if (!nextValue) {
      notifyWarning(`${getFieldLabel(field)} cannot be empty`);
      return;
    }

    let updates: Record<string, unknown> = {
      updatedAt: new Date().toISOString()
    };

    if (field === "weight" || field === "height") {
      const parsedValue = Number(nextValue);
      if (!Number.isFinite(parsedValue) || parsedValue <= 0) {
        notifyWarning(`${getFieldLabel(field)} must be a valid number`);
        return;
      }

      const currentWeight = field === "weight" ? parsedValue : Number(profileValues.weight || 0);
      const currentHeight = field === "height" ? parsedValue : Number(profileValues.height || 0);
      
      // Auto-calculate BMI for storage if needed, but we mostly use computed frontend values
      const newBmi = calculateBmi(currentWeight, currentHeight);

      updates = {
        ...updates,
        [field]: parsedValue,
        bmi: newBmi,
        bmiCategory: getBmiCategory(newBmi)
      };

      if (currentWeight > 0) {
        const todayKey = getLocalDateKey();
        const history = [...(profile?.weightHistory || [])].filter(
          (entry) => entry.date !== todayKey
        );
        history.push({ date: todayKey, weight: currentWeight, bmi: newBmi });
        history.sort((a, b) => a.date.localeCompare(b.date));
        updates.weightHistory = history.slice(-60);
      }
    } else {
      updates = {
        ...updates,
        [field]: nextValue
      };
    }

    setSavingField(field);
    const loadingToast = notifyLoading(`Saving ${getFieldLabel(field).toLowerCase()}...`);

    try {
      await updateDoc(doc(db, "users", user.uid), updates);
      await refreshProfile();
      dismissToast(loadingToast);
      notifySuccess(`${getFieldLabel(field)} updated successfully`);
      setEditingField(null);
    } catch (error) {
      console.error("Profile update error:", error);
      dismissToast(loadingToast);
      notifyError(error instanceof Error ? error.message : "Failed to update profile");
    } finally {
      setSavingField(null);
    }
  };

  const BmiBadge = ({ category }: { category: string }) => {
    const colors: Record<string, string> = {
      underweight: "bg-blue-100 text-blue-700 dark:bg-blue-900/40 dark:text-blue-200",
      normal: "bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-200",
      overweight: "bg-rose-100 text-rose-700 dark:bg-rose-900/40 dark:text-rose-200"
    };

    return (
      <span className={`rounded-full px-2.5 py-0.5 text-xs font-bold uppercase tracking-wider ${colors[category] || "bg-slate-100 text-slate-700"}`}>
        {category}
      </span>
    );
  };

  const handlePhotoSelected = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file || !user?.uid || updatingPhoto) return;

    setUpdatingPhoto(true);
    const loadingToast = notifyLoading("Uploading profile photo...");
    try {
      const dataUrl = await compressImageFileToDataUrl(file);
      patchProfileLocal((prev) => (prev ? { ...prev, photoUrl: dataUrl } : prev));
      await updateUserProfilePhoto(user.uid, profile, dataUrl);
      void refreshProfile();
      dismissToast(loadingToast);
      notifySuccess("Profile photo synced across devices");
    } catch (error) {
      void refreshProfile();
      dismissToast(loadingToast);
      notifyError(error instanceof Error ? error.message : "Could not upload profile photo");
    } finally {
      setUpdatingPhoto(false);
    }
  };

  const handleRemovePhoto = async () => {
    if (!user?.uid || updatingPhoto || !profile?.photoUrl) return;
    setUpdatingPhoto(true);
    const loadingToast = notifyLoading("Removing profile photo...");
    try {
      patchProfileLocal((prev) => (prev ? { ...prev, photoUrl: "" } : prev));
      await updateUserProfilePhoto(user.uid, profile, "");
      void refreshProfile();
      dismissToast(loadingToast);
      notifySuccess("Profile photo removed");
    } catch (error) {
      void refreshProfile();
      dismissToast(loadingToast);
      notifyError(error instanceof Error ? error.message : "Could not remove profile photo");
    } finally {
      setUpdatingPhoto(false);
    }
  };

  if (loading || !canRender) {
    return <PageLoader label="Loading profile..." />;
  }

  return (
    <AppShell title="Profile">
      <div className="mx-auto max-w-4xl space-y-8">
        <section className="panel-surface p-6 md:p-8">
          <div className="flex flex-col items-center gap-6 text-center md:flex-row md:text-left">
            <div className="relative shrink-0">
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                disabled={updatingPhoto}
                title="Upload profile photo"
                className="group relative rounded-full focus:outline-none focus:ring-2 focus:ring-rose-500"
              >
                <UserAvatar
                  name={profileValues.name}
                  email={profileValues.email}
                  photoUrl={profile?.photoUrl}
                  sizeClass="h-20 w-20"
                  textClass="text-3xl"
                />
                <span className="absolute -bottom-1 -right-1 flex h-7 w-7 items-center justify-center rounded-full border-2 border-white bg-rose-600 text-white shadow-sm dark:border-gray-950">
                  <Camera className="h-3.5 w-3.5" />
                </span>
              </button>
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                onChange={(e) => void handlePhotoSelected(e)}
                className="hidden"
              />
            </div>
            <div className="space-y-1">
              <h2 className="heading-primary text-3xl font-extrabold">{profileValues.name}</h2>
              <p className="text-muted text-lg">{profileValues.email}</p>
              <div className="mt-3 flex flex-wrap items-center justify-center gap-2 md:justify-start">
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  disabled={updatingPhoto}
                  className="inline-flex items-center gap-1.5 rounded-full border border-rose-500/40 bg-rose-500/10 px-3 py-1 text-xs font-semibold text-rose-500 hover:bg-rose-500/20 disabled:opacity-60"
                >
                  <Camera className="h-3.5 w-3.5" />
                  {updatingPhoto
                    ? "Saving..."
                    : profile?.photoUrl
                    ? "Change Photo"
                    : "Upload Photo"}
                </button>
                {profile?.photoUrl ? (
                  <button
                    type="button"
                    onClick={() => void handleRemovePhoto()}
                    disabled={updatingPhoto}
                    className="inline-flex items-center gap-1 rounded-full border border-slate-200 px-3 py-1 text-xs font-semibold text-slate-600 hover:bg-slate-100 dark:border-gray-800 dark:text-gray-300 dark:hover:bg-gray-900"
                  >
                    <Trash2 className="h-3 w-3" />
                    Remove
                  </button>
                ) : null}
              </div>
              <div className="mt-2 flex flex-wrap justify-center gap-2 md:justify-start">
                <span className="theme-badge">Role: {profile?.role || "User"}</span>
                <span className="theme-badge">UID: {user?.uid.slice(0, 8)}...</span>
              </div>
            </div>
          </div>
        </section>

        <div className="grid gap-6 md:grid-cols-2">
          <ProfileFieldCard
            label="Phone Number"
            value={profileValues.phoneNumber}
            inputType="tel"
            editing={editingField === "phoneNumber"}
            draftValue={drafts.phoneNumber}
            saving={savingField === "phoneNumber"}
            onEdit={() => beginEdit("phoneNumber")}
            onCancel={cancelEdit}
            onChange={(value) => setDrafts((current) => ({ ...current, phoneNumber: value }))}
            onSave={() => void saveField("phoneNumber")}
          />
          <ProfileFieldCard
            label="Weight"
            value={profileValues.weight ? `${profileValues.weight} kg` : ""}
            inputType="number"
            editing={editingField === "weight"}
            draftValue={drafts.weight}
            saving={savingField === "weight"}
            onEdit={() => beginEdit("weight")}
            onCancel={cancelEdit}
            onChange={(value) => setDrafts((current) => ({ ...current, weight: value }))}
            onSave={() => void saveField("weight")}
          />
          <ProfileFieldCard
            label="Height"
            value={profileValues.height ? `${profileValues.height} cm` : ""}
            inputType="number"
            editing={editingField === "height"}
            draftValue={drafts.height}
            saving={savingField === "height"}
            onEdit={() => beginEdit("height")}
            onCancel={cancelEdit}
            onChange={(value) => setDrafts((current) => ({ ...current, height: value }))}
            onSave={() => void saveField("height")}
          />
          <ProfileFieldCard
            label="Computed BMI"
            value={String(bmiValue || "-")}
            readOnly
            badge={<BmiBadge category={bmiCategory} />}
          />
        </div>

        <section className="panel-muted rounded-2xl p-6 text-sm">
          <p className="font-semibold text-slate-800 dark:text-slate-100">Why can&apos;t I edit everything?</p>
          <p className="mt-2 leading-relaxed">
            Basic account details like name and email are synced with your authentication provider. 
            BMI is automatically calculated based on your weight and height to ensure accuracy.
          </p>
        </section>
      </div>
    </AppShell>
  );
}

function PageLoader({ label }: { label: string }) {
  return (
    <main className="flex min-h-[400px] w-full items-center justify-center p-6">
      <div className="loading-card mx-auto max-w-md">{label}</div>
    </main>
  );
}

function getFieldLabel(field: EditableField) {
  switch (field) {
    case "phoneNumber":
      return "Phone Number";
    case "weight":
      return "Weight";
    case "height":
      return "Height";
  }
}
