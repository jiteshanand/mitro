import { useCallback } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import type { AuthResponse } from "@mitro/shared";
import { useAuth } from "./AuthContext.js";
import { trackEvent } from "./analytics.js";

const RETURN_TO_KEY = "mitro.returnTo";

/** Where the user was headed before being sent to log in. */
export function useReturnTo(): string {
  const location = useLocation();
  return (location.state as { from?: { pathname: string } } | null)?.from?.pathname ?? "/";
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

/** Stores the session, then goes to onboarding if it's still pending, else back to `returnTo`. */
export function useFinishSignIn() {
  const { startSession } = useAuth();
  const navigate = useNavigate();
  return useCallback(
    (res: AuthResponse, returnTo: string) => {
      startSession(res);
      trackEvent("login_success", { meta: { source: "page" } });
      if (res.needsOnboarding) navigate("/welcome", { replace: true, state: { from: { pathname: returnTo } } });
      else navigate(returnTo, { replace: true });
    },
    [startSession, navigate],
  );
}
