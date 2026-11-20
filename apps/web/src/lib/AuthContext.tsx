import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import type { AuthResponse, PublicUser } from "@predictor/shared";
import { api, setTokens } from "./api.js";

interface AuthContextValue {
  user: PublicUser | null;
  /** Signed in but hasn't been through the welcome step yet. */
  needsOnboarding: boolean;
  /** Stores a session from any sign-in path (password, email code, Google, reset). */
  startSession: (res: AuthResponse) => void;
  updateUser: (u: PublicUser, onboarded?: boolean) => void;
  logout: () => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

const USER_STORAGE_KEY = "predictor.user";
const ONBOARDING_STORAGE_KEY = "predictor.needsOnboarding";

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<PublicUser | null>(() => {
    const raw = localStorage.getItem(USER_STORAGE_KEY);
    return raw ? (JSON.parse(raw) as PublicUser) : null;
  });
  const [needsOnboarding, setNeedsOnboarding] = useState(() => localStorage.getItem(ONBOARDING_STORAGE_KEY) === "1");

  const persistUser = (u: PublicUser | null) => {
    setUser(u);
    if (u) localStorage.setItem(USER_STORAGE_KEY, JSON.stringify(u));
    else localStorage.removeItem(USER_STORAGE_KEY);
  };

  const persistOnboarding = (pending: boolean) => {
    setNeedsOnboarding(pending);
    if (pending) localStorage.setItem(ONBOARDING_STORAGE_KEY, "1");
    else localStorage.removeItem(ONBOARDING_STORAGE_KEY);
  };

  useEffect(() => {
    // Dispatched by api.ts when a 401 survives a refresh attempt — the session is
    // unrecoverable (dead refresh token, rotated signing secret, etc.), so drop the
    // cached user immediately rather than leaving the UI looking logged-in while
    // every authenticated action quietly fails.
    const handleSessionExpired = () => {
      persistUser(null);
      persistOnboarding(false);
    };
    window.addEventListener("predictor:session-expired", handleSessionExpired);
    return () => window.removeEventListener("predictor:session-expired", handleSessionExpired);
  }, []);

  // Onboarding may have been finished on another device or the role changed by an
  // admin, and this also surfaces a dead session (e.g. an account that must now
  // verify its email) on load.
  useEffect(() => {
    if (!user) return;
    api
      .getAccount()
      .then((a) => {
        persistUser(a.user);
        persistOnboarding(!a.onboarded);
      })
      .catch(() => {});
    // Only on mount / sign-in, not on every user object change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id]);

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      needsOnboarding: Boolean(user) && needsOnboarding,
      startSession: (res) => {
        setTokens(res);
        persistUser(res.user);
        persistOnboarding(res.needsOnboarding);
      },
      updateUser: (u, onboarded) => {
        persistUser(u);
        if (onboarded) persistOnboarding(false);
      },
      logout: () => {
        setTokens(null);
        persistUser(null);
        persistOnboarding(false);
      },
    }),
    [user, needsOnboarding],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used within AuthProvider");
  return ctx;
}
