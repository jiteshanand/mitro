import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import type { AuthResponse, PublicUser } from "@predictor/shared";
import { api, setTokens } from "./api.js";

interface AuthContextValue {
  user: PublicUser | null;
  login: (email: string, password: string) => Promise<void>;
  register: (email: string, password: string, displayName: string, referredByCode?: string) => Promise<void>;
  completeOAuth: (res: AuthResponse) => void;
  logout: () => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

const USER_STORAGE_KEY = "predictor.user";

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<PublicUser | null>(() => {
    const raw = localStorage.getItem(USER_STORAGE_KEY);
    return raw ? (JSON.parse(raw) as PublicUser) : null;
  });

  const persistUser = (u: PublicUser | null) => {
    setUser(u);
    if (u) localStorage.setItem(USER_STORAGE_KEY, JSON.stringify(u));
    else localStorage.removeItem(USER_STORAGE_KEY);
  };

  useEffect(() => {
    // Dispatched by api.ts when a 401 survives a refresh attempt — the session is
    // unrecoverable (dead refresh token, rotated signing secret, etc.), so drop the
    // cached user immediately rather than leaving the UI looking logged-in while
    // every authenticated action quietly fails.
    const handleSessionExpired = () => persistUser(null);
    window.addEventListener("predictor:session-expired", handleSessionExpired);
    return () => window.removeEventListener("predictor:session-expired", handleSessionExpired);
  }, []);

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      login: async (email, password) => {
        const res = await api.login({ email, password });
        setTokens(res);
        persistUser(res.user);
      },
      register: async (email, password, displayName, referredByCode) => {
        const res = await api.register({ email, password, displayName, referredByCode });
        setTokens(res);
        persistUser(res.user);
      },
      completeOAuth: (res) => {
        setTokens(res);
        persistUser(res.user);
      },
      logout: () => {
        setTokens(null);
        persistUser(null);
      },
    }),
    [user],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used within AuthProvider");
  return ctx;
}
