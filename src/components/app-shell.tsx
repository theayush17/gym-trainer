"use client";

import type { ReactNode } from "react";
import { useMemo, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import Link from "next/link";
import { Moon, Sun } from "lucide-react";
import { auth } from "@/lib/firebase";
import { STORAGE_UID_KEY } from "@/lib/plans";
import { notifyError, notifySuccess } from "@/lib/toast";
import { useAuthContext } from "@/components/auth-provider";
import { AppFooter } from "@/components/app-footer";
import { AppSidebar } from "@/components/app-sidebar";
import { UserAvatar } from "@/components/user-avatar";
import { useThemeContext } from "@/components/theme-provider";

type AppShellProps = {
  title: string;
  children: ReactNode;
};

export function AppShell({ title, children }: AppShellProps) {
  const router = useRouter();
  const pathname = usePathname();
  const { profile } = useAuthContext();
  const { theme, toggleTheme } = useThemeContext();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const firstName = profile?.name?.split(" ")[0] || "User";
  const userInitial = firstName.charAt(0).toUpperCase();
  const isAdmin = profile?.role === "admin";
  const todayLabel = useMemo(
    () =>
      new Date().toLocaleDateString(undefined, {
        weekday: "short",
        day: "numeric",
        month: "long",
        year: "numeric"
      }),
    []
  );

  const handleLogout = async () => {
    try {
      const { signOut } = await import("firebase/auth");
      await signOut(auth);
      localStorage.removeItem(STORAGE_UID_KEY);
      notifySuccess("Logged out successfully");
      router.replace("/login");
    } catch (error) {
      console.error("Shell logout error:", error);
      notifyError(error instanceof Error ? error.message : "Logout failed");
    }
  };

  return (
    <div className="flex min-h-screen w-full bg-slate-50/50 text-slate-900 transition-colors duration-300 dark:bg-transparent dark:text-white">
      <AppSidebar
        isAdmin={isAdmin}
        profileName={profile?.name}
        userInitial={userInitial}
        pathname={pathname}
        sidebarOpen={sidebarOpen}
        onClose={() => setSidebarOpen(false)}
        onLogout={() => void handleLogout()}
      />

      <div className="flex min-h-screen min-w-0 flex-1 flex-col md:pl-16">
        <header className="sticky top-0 z-30 w-full border-b border-white/40 bg-white/80 px-4 py-4 backdrop-blur transition-colors duration-300 dark:border-gray-800 dark:bg-gray-950/80 md:px-6">
          <div className="mx-auto flex w-full max-w-6xl items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => setSidebarOpen(true)}
                className="inline-flex h-10 w-10 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-700 shadow-sm hover:bg-slate-50 dark:border-gray-800 dark:bg-gray-900 dark:text-white dark:hover:bg-gray-800 md:hidden"
              >
                <span className="sr-only">Open navigation</span>
                <div className="flex flex-col gap-1">
                  <span className="block h-0.5 w-5 bg-current rounded-full" />
                  <span className="block h-0.5 w-5 bg-current rounded-full" />
                  <span className="block h-0.5 w-5 bg-current rounded-full" />
                </div>
              </button>
              <div className="flex items-center gap-2.5">
                <img
                  src="/eco-gym-logo.png"
                  alt="Eco Gym"
                  className="hidden h-8 w-8 rounded-lg bg-[#09090D] object-contain p-1 sm:block"
                />
                <div>
                  <p className="bg-gradient-to-r from-purple-500 via-rose-400 to-amber-400 bg-clip-text text-[10px] font-extrabold uppercase tracking-[0.22em] text-transparent">
                    Eco Gym
                  </p>
                  <h1 className="heading-primary text-xl font-bold leading-none md:text-2xl">{title}</h1>
                </div>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={toggleTheme}
                className="inline-flex h-10 w-10 items-center justify-center rounded-full border border-slate-200 bg-white text-slate-700 shadow-sm transition-all hover:bg-slate-100 hover:text-slate-900 dark:border-gray-800 dark:bg-gray-900 dark:text-slate-100 dark:hover:bg-gray-800"
                aria-label="Toggle theme"
              >
                {theme === "dark" ? <Sun className="h-5 w-5" /> : <Moon className="h-5 w-5" />}
              </button>
              <div className="flex items-center gap-3">
                <div className="hidden text-right sm:block">
                  <p className="text-soft text-sm">Welcome, {firstName}</p>
                  <p className="text-faint mt-1 text-xs">{todayLabel}</p>
                </div>
                <Link href="/profile" aria-label="Open profile">
                  <UserAvatar
                    name={profile?.name}
                    email={profile?.email}
                    photoUrl={profile?.photoUrl}
                    sizeClass="h-9 w-9"
                    textClass="text-sm"
                  />
                </Link>
              </div>
            </div>
          </div>
        </header>

        <main className="flex-1 w-full max-w-full px-4 py-8 md:px-6 lg:px-8">
          <div className="mx-auto w-full max-w-6xl min-w-0">{children}</div>
        </main>

        <AppFooter />
      </div>
    </div>
  );
}
