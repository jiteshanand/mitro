const LOCAL_HOSTNAMES = new Set(["localhost", "127.0.0.1"]);

const onLocalhost = () => typeof window !== "undefined" && LOCAL_HOSTNAMES.has(window.location.hostname);

/**
 * Where the API lives, as seen from this page:
 * - on localhost, always the local API (whatever VITE_API_URL was baked in);
 * - with VITE_API_URL set (a real deployment), that;
 * - otherwise (a tunnel, a phone on the LAN) the dev server's own `/api`
 *   proxy — same origin, so one public URL serves both and nothing needs
 *   reconfiguring when that URL changes.
 */
const LOCAL_API = import.meta.env.VITE_LOCAL_API_URL || "http://localhost:4000";

export function resolveApiBase(): string {
  if (onLocalhost()) return LOCAL_API;
  if (import.meta.env.VITE_API_URL) return import.meta.env.VITE_API_URL;
  return typeof window !== "undefined" ? `${window.location.origin}/api` : "http://localhost:4000";
}

/** Socket.IO treats a URL path as a namespace, so it connects to an origin;
 * the `/socket.io` path is proxied by the dev server in the same-origin case. */
export function resolveSocketOrigin(): string {
  const base = resolveApiBase();
  return base.endsWith("/api") ? base.slice(0, -"/api".length) : base;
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

/** A private group question shared by a member — the link doubles as an
 * invite: it previews as a "join the group" card and lands on the join page,
 * which drops the new member straight onto the question. */
export function getGroupQuestionShareUrl(inviteCode: string, questionId: string, ref?: string | null): string {
  const base = `${resolveApiBase()}/share/groups/${inviteCode}/questions/${questionId}`;
  return ref ? `${base}?ref=${encodeURIComponent(ref)}` : base;
}

const CATEGORY_PHOTOS = new Set([
  "cricket", "sports", "politics", "business", "finance", "tech", "bollywood", "entertainment", "science",
  "health", "education", "environment", "weather", "law", "world", "college",
]);
const CATEGORY_PHOTO_ALIASES: Record<string, string> = { busienss: "business", technology: "tech", climate: "weather" };

/** A category's stock photo (in public/img/categories), used until a question has its own. */
export function categoryPhotoUrl(category: string): string {
  const key = category.trim().toLowerCase();
  const slug = CATEGORY_PHOTO_ALIASES[key] ?? key;
  return `/img/categories/${CATEGORY_PHOTOS.has(slug) ? slug : "default"}.jpg`;
}

/** The cover photo to show for a question. */
export function questionPhotoUrl(q: { imageUrl: string | null; category: string }): string {
  return q.imageUrl ? `${resolveApiBase()}${q.imageUrl}` : categoryPhotoUrl(q.category);
}

/** `onError` for a cover <img>: try the category photo, then leave the placeholder colour. */
export function photoFallback(category: string) {
  return (e: { currentTarget: HTMLImageElement }) => {
    const img = e.currentTarget;
    const fallback = categoryPhotoUrl(category);
    if (!img.src.endsWith(fallback)) img.src = fallback;
    else img.style.visibility = "hidden";
  };
}

/** The card image a share link's preview tags point to (same URL, so a prefetch fills the same CDN cache entry).
 * Null for links whose card lives elsewhere, like challenges. */
export function getShareCardImageUrl(shareUrl: string): string | null {
  const url = new URL(shareUrl);
  if (!/\/share\/(questions|groups)\//.test(url.pathname)) return null;
  const signature = url.searchParams.get("s");
  // Invite cards name the inviter, so their image varies with ref.
  const ref = url.pathname.includes("/share/groups/") ? url.searchParams.get("ref") : null;
  url.pathname = `${url.pathname.replace(/\/$/, "")}/image.jpg`;
  url.search = signature ? `?s=${encodeURIComponent(signature)}` : ref ? `?ref=${encodeURIComponent(ref)}` : "";
  return url.toString();
}

/** The API share page behind a circle invite (what a pasted join link unfurls into). */
export function getGroupShareUrl(inviteCode: string, ref?: string | null): string {
  const base = `${resolveApiBase()}/share/groups/${inviteCode}`;
  return ref ? `${base}?ref=${encodeURIComponent(ref)}` : base;
}

/** WhatsApp sends whatever preview it has when you tap Send, and drawing a card the first time takes
 * about a second — so fetch it ahead, while the share UI is on screen, to have it cached by then. */
export function warmShareCard(shareUrl: string | null | undefined): void {
  const image = shareUrl ? getShareCardImageUrl(shareUrl) : null;
  if (image) new Image().src = image;
}

/** The rendered PNG behind a prediction share link — for previewing the card in-app. */
export function getPredictionCardImageUrl(questionId: string, userId: string, signature: string): string {
  return `${resolveApiBase()}/share/questions/${questionId}/vote/${userId}/image.png?s=${encodeURIComponent(signature)}`;
}

/** The URL for a challenge invite — the server-rendered redirector again, so
 * WhatsApp/X/etc. show "X challenges you!" instead of a bare link. */
export function getChallengeShareUrl(inviteCode: string, ref?: string | null): string {
  const base = `${resolveApiBase()}/share/challenges/${inviteCode}`;
  return ref ? `${base}?ref=${encodeURIComponent(ref)}` : base;
}

/** A full-page navigation to the API's OAuth initiator — not a fetch, since
 * the browser itself needs to follow the redirect chain to Google/X and back. */
export function getOAuthStartUrl(provider: "google", linkTicket?: string): string {
  const base = `${resolveApiBase()}/auth/${provider}`;
  return linkTicket ? `${base}?link=${encodeURIComponent(linkTicket)}` : base;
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
