import type { AnalyticsEventName } from "@mitro/shared";
import { getAccessToken } from "./api.js";
import { resolveApiBase } from "./apiBase.js";

const ANON_KEY = "mitro.anonId";
const GUEST_VIEWS_KEY = "mitro.guestDetailViews";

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

/** Fire-and-forget funnel event. Never throws or blocks navigation/UI. */
export function trackEvent(
  name: AnalyticsEventName,
  opts?: { questionId?: string; meta?: Record<string, string | number | boolean> },
): void {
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
