"use client";

import Link from "next/link";
import { FormEvent, Suspense, useEffect, useState } from "react";
import { EmailAuthProvider, reauthenticateWithCredential, sendPasswordResetEmail, updatePassword } from "firebase/auth";
import { AppShell } from "@/components/app-shell";
import { useRouteProtection } from "@/hooks/use-route-protection";
import { auth } from "@/lib/firebase";
import type { NotificationPrefs } from "@/lib/auth";
import { DEFAULT_NOTIFICATION_PREFS, saveNotificationPrefs } from "@/lib/fitness";
import { dismissToast, notifyError, notifyLoading, notifySuccess, notifyWarning } from "@/lib/toast";

export default function SettingsPage() {
  return (
    <Suspense fallback={<PageLoader label="Loading settings..." />}>
      <SettingsPageContent />
    </Suspense>
  );
}

function SettingsPageContent() {
  const { user, profile, loading, canRender, refreshProfile } = useRouteProtection("authenticated");
  const [oldPassword, setOldPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmNewPassword, setConfirmNewPassword] = useState("");
  const [savingPassword, setSavingPassword] = useState(false);
  const [sendingReset, setSendingReset] = useState(false);
  const [notifPrefs, setNotifPrefs] = useState<NotificationPrefs>(DEFAULT_NOTIFICATION_PREFS);
  const [savingNotif, setSavingNotif] = useState(false);

  useEffect(() => {
    if (profile?.notificationPrefs) {
      setNotifPrefs(profile.notificationPrefs);
    }
  }, [profile?.notificationPrefs]);

  const handleSaveNotifications = async () => {
    if (!user?.uid) return;
    setSavingNotif(true);
    try {
      await saveNotificationPrefs(user.uid, notifPrefs);
      await refreshProfile();
      notifySuccess("Notification preferences saved");
    } catch (error) {
      notifyError(error instanceof Error ? error.message : "Failed to save preferences");
    } finally {
      setSavingNotif(false);
    }
  };

  const handleChangePassword = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();

    if (!user?.email) {
      return;
    }

    if (newPassword !== confirmNewPassword) {
      notifyWarning("New password and confirm password do not match");
      return;
    }

    setSavingPassword(true);
    const loadingToast = notifyLoading("Updating password...");

    try {
      const credential = EmailAuthProvider.credential(user.email, oldPassword);
      await reauthenticateWithCredential(user, credential);
      await updatePassword(user, newPassword);
      dismissToast(loadingToast);
      notifySuccess("Password updated successfully");
      setOldPassword("");
      setNewPassword("");
      setConfirmNewPassword("");
    } catch (error) {
      console.error("Change password error:", error);
      dismissToast(loadingToast);
      notifyError(error instanceof Error ? error.message : "Failed to change password");
    } finally {
      setSavingPassword(false);
    }
  };

  const handleResetEmail = async () => {
    if (!user?.email) {
      return;
    }

    setSendingReset(true);
    const loadingToast = notifyLoading("Sending reset email...");

    try {
      await sendPasswordResetEmail(auth, user.email);
      dismissToast(loadingToast);
      notifySuccess("Password reset email sent");
    } catch (error) {
      console.error("Reset email error:", error);
      dismissToast(loadingToast);
      notifyError(error instanceof Error ? error.message : "Failed to send reset email");
    } finally {
      setSendingReset(false);
    }
  };

  if (loading || !canRender) {
    return <PageLoader label="Loading settings..." />;
  }

  return (
    <AppShell title="Settings">
      <div className="grid gap-6 xl:grid-cols-2">
        <section className="panel-surface xl:col-span-2 space-y-4">
          <div>
            <h2 className="heading-primary text-2xl font-bold">Push & Reminder Notifications</h2>
            <p className="text-muted mt-1 text-sm">
              Keep your daily workout, hydration, and membership reminders simple and tailored.
            </p>
          </div>

          <div className="grid gap-4 md:grid-cols-3">
            <label className="dark-card flex items-center justify-between gap-3 px-4 py-3.5 cursor-pointer">
              <div>
                <p className="text-sm font-semibold">Daily Workout Reminder</p>
                <p className="text-muted text-xs">At {notifPrefs.workoutTime}</p>
              </div>
              <input
                type="checkbox"
                checked={notifPrefs.workoutReminder}
                onChange={(e) =>
                  setNotifPrefs((p) => ({ ...p, workoutReminder: e.target.checked }))
                }
                className="h-4 w-4 accent-rose-600"
              />
            </label>

            <label className="dark-card flex items-center justify-between gap-3 px-4 py-3.5 cursor-pointer">
              <div>
                <p className="text-sm font-semibold">Meal & Hydration Nudges</p>
                <p className="text-muted text-xs">Water & meal reminders</p>
              </div>
              <input
                type="checkbox"
                checked={notifPrefs.mealHydrationReminder}
                onChange={(e) =>
                  setNotifPrefs((p) => ({ ...p, mealHydrationReminder: e.target.checked }))
                }
                className="h-4 w-4 accent-rose-600"
              />
            </label>

            <label className="dark-card flex items-center justify-between gap-3 px-4 py-3.5 cursor-pointer">
              <div>
                <p className="text-sm font-semibold">Membership Expiry Alerts</p>
                <p className="text-muted text-xs">Notify before plan ends</p>
              </div>
              <input
                type="checkbox"
                checked={notifPrefs.expiryAlert}
                onChange={(e) =>
                  setNotifPrefs((p) => ({ ...p, expiryAlert: e.target.checked }))
                }
                className="h-4 w-4 accent-rose-600"
              />
            </label>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            {notifPrefs.workoutReminder ? (
              <select
                value={notifPrefs.workoutTime}
                onChange={(e) =>
                  setNotifPrefs((p) => ({ ...p, workoutTime: e.target.value }))
                }
                className="dark-input w-40"
              >
                {["06:30", "07:00", "18:00", "19:30"].map((slot) => (
                  <option key={slot} value={slot}>
                    {slot}
                  </option>
                ))}
              </select>
            ) : null}

            <button
              type="button"
              disabled={savingNotif}
              onClick={() => void handleSaveNotifications()}
              className="dark-button-primary px-5 py-2.5 text-sm font-semibold"
            >
              {savingNotif ? "Saving..." : "Save Notification Preferences"}
            </button>
          </div>
        </section>

        <section className="panel-surface">
          <h2 className="heading-primary text-2xl font-bold">Forgot Password</h2>
          <p className="text-muted mt-2 text-sm">Send a reset link to {user?.email || "your email"}.</p>
          <button
            type="button"
            onClick={() => void handleResetEmail()}
            disabled={sendingReset}
            className="dark-button-secondary mt-6 w-full px-5 py-3 text-sm font-semibold disabled:cursor-not-allowed disabled:opacity-70"
          >
            {sendingReset ? "Sending..." : "Send Reset Email"}
          </button>
        </section>

        <section className="panel-surface">
          <h2 className="heading-primary text-2xl font-bold">Help / Feedback</h2>
          <p className="text-muted mt-2 text-sm">
            For issues with plans, profile data, workouts, or reminders, reach out through your support channel or review the guidance page.
          </p>
          <Link
            href="/help"
            className="dark-button-secondary mt-6 inline-flex w-full items-center justify-center px-5 py-3 text-sm font-semibold"
          >
            Open Help Details
          </Link>
        </section>

        <section className="panel-surface xl:col-span-2">
          <h2 className="heading-primary text-2xl font-bold">Change Password</h2>
          <p className="text-muted mt-2 text-sm">Verify your current password before setting a new one.</p>

          <form className="mt-6 grid gap-5 md:grid-cols-3" onSubmit={handleChangePassword}>
            <input
              type="password"
              placeholder="Current Password"
              value={oldPassword}
              onChange={(event) => setOldPassword(event.target.value)}
              className="dark-input"
              required
            />
            <input
              type="password"
              placeholder="New Password"
              value={newPassword}
              onChange={(event) => setNewPassword(event.target.value)}
              className="dark-input"
              required
            />
            <input
              type="password"
              placeholder="Confirm New Password"
              value={confirmNewPassword}
              onChange={(event) => setConfirmNewPassword(event.target.value)}
              className="dark-input"
              required
            />

            <button
              type="submit"
              disabled={savingPassword}
              className="dark-button-primary md:col-span-3"
            >
              {savingPassword ? "Updating..." : "Update Password"}
            </button>
          </form>
        </section>
      </div>
    </AppShell>
  );
}

function PageLoader({ label }: { label: string }) {
  return (
    <main className="flex min-h-screen items-center justify-center px-4">
      <div className="loading-card">{label}</div>
    </main>
  );
}
