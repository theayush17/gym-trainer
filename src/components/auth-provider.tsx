"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import type { ReactNode } from "react";
import { onAuthStateChanged, type User } from "firebase/auth";
import { doc, getDoc, getDocFromServer } from "firebase/firestore";
import { auth, db } from "@/lib/firebase";
import { getSubscriptionState, type SubscriptionState, type UserProfile } from "@/lib/auth";
import { STORAGE_UID_KEY } from "@/lib/plans";

type AuthContextValue = {
  user: User | null;
  profile: UserProfile | null;
  authLoading: boolean;
  profileLoading: boolean;
  loading: boolean;
  subscriptionState: SubscriptionState;
  refreshProfile: (silent?: boolean) => Promise<UserProfile | null>;
  patchProfileLocal: (updater: (prev: UserProfile | null) => UserProfile | null) => void;
};

const AuthContext = createContext<AuthContextValue | undefined>(undefined);
const AUTH_INIT_TIMEOUT_MS = 4000;
const PROFILE_LOAD_TIMEOUT_MS = 5000;

function withTimeout<T>(promise: Promise<T>, timeoutMs: number, label: string) {
  return new Promise<T>((resolve, reject) => {
    const timeoutId = window.setTimeout(() => {
      reject(new Error(`${label} timed out after ${timeoutMs}ms`));
    }, timeoutMs);

    promise
      .then((value) => {
        window.clearTimeout(timeoutId);
        resolve(value);
      })
      .catch((error) => {
        window.clearTimeout(timeoutId);
        reject(error);
      });
  });
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [profileLoading, setProfileLoading] = useState(false);

  const loadProfile = useCallback(async (uid: string, forceRefresh = false, silent = false) => {
    if (!silent) {
      setProfileLoading(true);
    }

    try {
      const docRef = doc(db, "users", uid);
      const snapshot = forceRefresh 
        ? await withTimeout(getDocFromServer(docRef), PROFILE_LOAD_TIMEOUT_MS, "Profile refresh")
        : await withTimeout(getDoc(docRef), PROFILE_LOAD_TIMEOUT_MS, "Profile load");

      if (!snapshot.exists()) {
        if (!silent) setProfile(null);
        return null;
      }

      const data = snapshot.data() as UserProfile;
      setProfile(data);
      return data;
    } catch (error) {
      console.error("Profile load error:", error);
      if (!silent) setProfile(null);
      return null;
    } finally {
      if (!silent) {
        setProfileLoading(false);
      }
    }
  }, []);

  const refreshProfile = useCallback(
    async (silent = false) => {
      if (!auth.currentUser?.uid) {
        setProfile(null);
        setProfileLoading(false);
        return null;
      }

      return await loadProfile(auth.currentUser.uid, true, silent);
    },
    [loadProfile]
  );

  const patchProfileLocal = useCallback(
    (updater: (prev: UserProfile | null) => UserProfile | null) => {
      setProfile((prev) => updater(prev));
    },
    []
  );

  useEffect(() => {
    let active = true;
    let unsubscribe: (() => void) | undefined;
    const authTimeoutId = window.setTimeout(() => {
      if (!active) {
        return;
      }

      console.warn("Auth bootstrap timed out. Falling back to signed-out state.");
      setUser(null);
      setProfile(null);
      setAuthLoading(false);
      setProfileLoading(false);
    }, AUTH_INIT_TIMEOUT_MS);

    try {
      unsubscribe = onAuthStateChanged(auth, (firebaseUser) => {
        if (!active) {
          return;
        }

        window.clearTimeout(authTimeoutId);

        setUser(firebaseUser);
        setAuthLoading(false);

        if (!firebaseUser) {
          localStorage.removeItem(STORAGE_UID_KEY);
          setProfile(null);
          setProfileLoading(false);
          console.log("No active Firebase session");
          return;
        }

        localStorage.setItem(STORAGE_UID_KEY, firebaseUser.uid);
        // Force server fetch on initial login to bypass stale browser cache
        loadProfile(firebaseUser.uid, true).catch((err) => {
          console.error("Async loadProfile error:", err);
          setProfileLoading(false);
        });
      });
    } catch (error) {
      console.error("Auth listener error:", error);
      setUser(null);
      setProfile(null);
      setAuthLoading(false);
      setProfileLoading(false);
    }

    return () => {
      active = false;
      window.clearTimeout(authTimeoutId);
      unsubscribe?.();
    };
  }, [loadProfile]);

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      profile,
      authLoading,
      profileLoading,
      loading: authLoading || profileLoading,
      subscriptionState: getSubscriptionState(profile?.subscription),
      refreshProfile,
      patchProfileLocal
    }),
    [authLoading, patchProfileLocal, profile, profileLoading, refreshProfile, user]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuthContext() {
  const context = useContext(AuthContext);

  if (!context) {
    throw new Error("useAuthContext must be used inside AuthProvider");
  }

  return context;
}
