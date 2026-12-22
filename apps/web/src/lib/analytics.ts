import type { AnalyticsEventName } from "@mitro/shared";
import { getAccessToken } from "./api.js";
import { resolveApiBase } from "./apiBase.js";

const ANON_KEY = "mitro.anonId";
const GUEST_VIEWS_KEY = "mitro.guestDetailViews";
const OPT_OUT_KEY = "mitro.analyticsOptOut";
const SESSION_STARTED_KEY = "mitro.sessionStarted";
const LANDING_TRACKED_KEY = "mitro.landingTracked";

export function isAnalyticsOptedOut(): boolean {
  try {
    return localStorage.getItem(OPT_OUT_KEY) === "1";
  } catch {
    return false;
  }
}

export function setAnalyticsOptOut(optOut: boolean): void {
  try {
    if (optOut) localStorage.setItem(OPT_OUT_KEY, "1");
    else localStorage.removeItem(OPT_OUT_KEY);
  } catch {
    // Ignore storage errors.
  }
}

function getAnonId(): string | undefined {
  try {
    let id = localStorage.getItem(ANON_KEY);
    if (!id) {
      id = typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
      localStorage.setItem(ANON_KEY, id);
    }
    return id;
  } catch {
    return undefined;
  }
}

/** Fire-and-forget funnel event. Never throws or blocks navigation/UI. Honours user opt-out. */
export function trackEvent(
  name: AnalyticsEventName,
  opts?: { questionId?: string; meta?: Record<string, string | number | boolean> },
): void {
  if (isAnalyticsOptedOut()) return;
  try {
    const token = getAccessToken();
    const headers: Record<string, string> = { "Content-Type": "application/json" };
    if (token) headers.Authorization = `Bearer ${token}`;
    void fetch(`${resolveApiBase()}/events`, {
      method: "POST",
      headers,
      body: JSON.stringify({
        name,
        anonId: getAnonId(),
        ...(opts?.questionId ? { questionId: opts.questionId } : {}),
        ...(opts?.meta ? { meta: opts.meta } : {}),
      }),
      keepalive: true,
    }).catch(() => {});
  } catch {
    // Ignore storage/network errors.
  }
}

/** Fires session_start once per browser session. */
export function trackSessionStartOnce(): void {
  try {
    if (sessionStorage.getItem(SESSION_STARTED_KEY) === "1") return;
    sessionStorage.setItem(SESSION_STARTED_KEY, "1");
    trackEvent("session_start");
  } catch {
    // Ignore storage errors.
  }
}

/** Fires landing_view / share_landing_view / invite_landing_view once per entry session. */
export function trackLandingView(pathname: string, search: string): void {
  try {
    if (sessionStorage.getItem(LANDING_TRACKED_KEY) === "1") return;
    sessionStorage.setItem(LANDING_TRACKED_KEY, "1");
    const params = new URLSearchParams(search);
    const campaign = params.get("utm_campaign") || params.get("ref") || "";
    if (pathname.startsWith("/join/")) {
      trackEvent("invite_landing_view", { meta: { source: "invite", ...(campaign ? { campaign: campaign.slice(0, 80) } : {}) } });
    } else if (pathname.startsWith("/questions/") || params.get("utm_source") === "share") {
      trackEvent("share_landing_view", { meta: { source: "share", ...(campaign ? { campaign: campaign.slice(0, 80) } : {}) } });
    } else {
      trackEvent("landing_view", { meta: { source: "organic", ...(campaign ? { campaign: campaign.slice(0, 80) } : {}) } });
    }
  } catch {
    // Ignore storage errors.
  }
}

/** Records a guest's public detail view and returns how many unique questions they've viewed. */
export function recordGuestDetailView(questionId: string): number {
  try {
    const raw = localStorage.getItem(GUEST_VIEWS_KEY);
    const list: string[] = raw ? JSON.parse(raw) : [];
    const next = list.includes(questionId) ? list : [...list.slice(-19), questionId];
    localStorage.setItem(GUEST_VIEWS_KEY, JSON.stringify(next));
    return next.length;
  } catch {
    return 1;
  }
}
