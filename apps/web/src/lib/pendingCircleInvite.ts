const KEY = "mitro.pendingCircleInvite";

export interface PendingCircleInvite {
  code: string;
  name: string;
  inviterName: string | null;
  memberCount: number;
}

export function savePendingCircleInvite(invite: PendingCircleInvite): void {
  try {
    sessionStorage.setItem(KEY, JSON.stringify(invite));
  } catch {
    // Ignore storage errors.
  }
}

export function peekPendingCircleInvite(code?: string): PendingCircleInvite | null {
  try {
    const raw = sessionStorage.getItem(KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as PendingCircleInvite;
    if (!parsed || typeof parsed.name !== "string" || typeof parsed.code !== "string") return null;
    if (code && parsed.code !== code) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function clearPendingCircleInvite(): void {
  try {
    sessionStorage.removeItem(KEY);
  } catch {
    // Ignore storage errors.
  }
}

/** Extracts the invite code from a returnTo path like `/groups/join/abc123?join=1`. */
export function inviteCodeFromReturnTo(returnTo: string): string | null {
  const match = returnTo.match(/^\/groups\/join\/([^/?#]+)/);
  return match ? decodeURIComponent(match[1]) : null;
}
