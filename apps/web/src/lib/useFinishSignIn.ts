import { useCallback } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import type { AuthResponse } from "@mitro/shared";
import { useAuth } from "./AuthContext.js";
import { trackEvent } from "./analytics.js";

const RETURN_TO_KEY = "mitro.returnTo";

const NON_RETURN_PATHS = new Set(["/welcome", "/login", "/register", "/oauth/callback"]);

/** Where the user was headed before being sent to log in (preserving query string and hash). */
export function useReturnTo(): string {
  const location = useLocation();
  const from = (location.state as { from?: { pathname: string; search?: string; hash?: string } } | null)?.from;
  if (!from?.pathname || NON_RETURN_PATHS.has(from.pathname)) return "/";
  return `${from.pathname}${from.search ?? ""}${from.hash ?? ""}`;
}

/** Survives the full-page round trip through Google. */
export function rememberReturnTo(path: string): void {
  sessionStorage.setItem(RETURN_TO_KEY, path);
}

export function takeRememberedReturnTo(): string {
  const path = sessionStorage.getItem(RETURN_TO_KEY) ?? "/";
  sessionStorage.removeItem(RETURN_TO_KEY);
  return path;
}

/** Invite/share deep-links land on the target first; onboarding resumes after their first action. */
export function isDirectActionReturnTo(returnTo: string): boolean {
  return (
    returnTo.startsWith("/questions/") ||
    returnTo.startsWith("/join/") ||
    returnTo.startsWith("/groups/") ||
    returnTo.startsWith("/leagues/")
  );
}

export function inferAcquisitionSource(returnTo: string): "invite" | "share" | "organic" {
  if (returnTo.startsWith("/join/") || returnTo.startsWith("/groups/")) return "invite";
  if (returnTo.startsWith("/questions/") || returnTo.startsWith("/leagues/")) return "share";
  return "organic";
}

/** Stores the session, then goes to onboarding if it's still pending (unless arriving via invite/share). */
export function useFinishSignIn() {
  const { startSession } = useAuth();
  const navigate = useNavigate();
  return useCallback(
    (res: AuthResponse, returnTo: string) => {
      startSession(res);
      try {
        sessionStorage.setItem("mitro.justLoggedIn", "1");
        if (res.needsOnboarding) {
          sessionStorage.setItem("mitro.signupAt", String(Date.now()));
          sessionStorage.setItem("mitro.signupSource", inferAcquisitionSource(returnTo));
        }
      } catch {
        // Ignore storage errors.
      }
      const source = inferAcquisitionSource(returnTo);
      trackEvent("login_success", { meta: { source } });
      if (res.needsOnboarding) {
        trackEvent("signup_completed", { meta: { source } });
      }
      if (returnTo && returnTo !== "/") {
        trackEvent("login_success_return", { meta: { target: returnTo.slice(0, 80) } });
      }
      if (res.needsOnboarding && !isDirectActionReturnTo(returnTo)) {
        navigate("/welcome", { replace: true, state: { from: { pathname: returnTo } } });
      } else {
        navigate(returnTo, { replace: true });
      }
    },
    [startSession, navigate],
  );
}
