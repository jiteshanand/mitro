const LOCAL_HOSTNAMES = new Set(["localhost", "127.0.0.1"]);

/**
 * On localhost, always talk to the local API — regardless of what VITE_API_URL
 * was baked in at build time (e.g. a since-expired tunnel URL). Only use the
 * configured public API URL when actually served from somewhere else (a tunnel).
 */
export function resolveApiBase(): string {
  if (typeof window !== "undefined" && LOCAL_HOSTNAMES.has(window.location.hostname)) {
    return "http://localhost:4000";
  }
  return import.meta.env.VITE_API_URL ?? "http://localhost:4000";
}

/** The URL to share/copy for a question — a server-rendered redirector with
 * live OG tags, not the direct SPA route, so link previews on X/WhatsApp/etc.
 * actually show the question instead of a bare URL. `ref` (the sharer's own
 * referral code) rides along so clicks/signups/first-predictions can be
 * attributed back to them. */
export function getShareUrl(questionId: string, ref?: string | null): string {
  const base = `${resolveApiBase()}/share/questions/${questionId}`;
  return ref ? `${base}?ref=${encodeURIComponent(ref)}` : base;
}

/** The URL for a user's own "I predicted X" card on one question — a
 * distinct, separately-rendered card from the aggregate question card above. */
export function getPredictionShareUrl(questionId: string, userId: string, signature: string, ref?: string | null): string {
  const base = `${resolveApiBase()}/share/questions/${questionId}/vote/${userId}?s=${encodeURIComponent(signature)}`;
  return ref ? `${base}&ref=${encodeURIComponent(ref)}` : base;
}

/** The URL for a challenge invite — the server-rendered redirector again, so
 * WhatsApp/X/etc. show "X challenges you!" instead of a bare link. */
export function getChallengeShareUrl(inviteCode: string, ref?: string | null): string {
  const base = `${resolveApiBase()}/share/challenges/${inviteCode}`;
  return ref ? `${base}?ref=${encodeURIComponent(ref)}` : base;
}

/** A full-page navigation to the API's OAuth initiator — not a fetch, since
 * the browser itself needs to follow the redirect chain to Google/X and back. */
export function getOAuthStartUrl(provider: "google" | "x"): string {
  return `${resolveApiBase()}/auth/${provider}`;
}

const REFERRAL_STORAGE_KEY = "predictor.referredByCode";

/** Captures `?ref=` from the current URL into localStorage (first-touch wins —
 * browsing further with no ref param shouldn't erase an earlier one) so it
 * survives until registration, even if that happens several pages later. */
export function captureReferralCodeFromUrl(): void {
  if (typeof window === "undefined") return;
  const ref = new URLSearchParams(window.location.search).get("ref");
  if (ref && !localStorage.getItem(REFERRAL_STORAGE_KEY)) {
    localStorage.setItem(REFERRAL_STORAGE_KEY, ref);
  }
}

export function consumeStoredReferralCode(): string | undefined {
  if (typeof window === "undefined") return undefined;
  return localStorage.getItem(REFERRAL_STORAGE_KEY) ?? undefined;
}
