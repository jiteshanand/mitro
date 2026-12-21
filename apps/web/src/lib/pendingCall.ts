import type { VoteDirection } from "@mitro/shared";

const PENDING_CALL_KEY = "mitro.pendingCall";

export interface PendingCall {
  questionId: string;
  direction: VoteDirection;
  label: string;
}

/** Remember a guest's clicked Yes/No side across LoginModal, /login, or Google OAuth. */
export function rememberPendingCall(questionId: string, direction: VoteDirection, label: string): void {
  try {
    sessionStorage.setItem(PENDING_CALL_KEY, JSON.stringify({ questionId, direction, label }));
  } catch {
    // Ignore storage errors.
  }
}

/** Read without clearing — lets LoginPage / LoginModal name the side the visitor picked. */
export function peekPendingCall(questionId?: string): PendingCall | null {
  try {
    const raw = sessionStorage.getItem(PENDING_CALL_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<PendingCall>;
    if (!parsed.questionId || (parsed.direction !== "YES" && parsed.direction !== "NO") || !parsed.label) return null;
    if (questionId && parsed.questionId !== questionId) return null;
    return parsed as PendingCall;
  } catch {
    return null;
  }
}

/** Clear any pending vote intent (e.g. when the visitor switches to Ask, Circles, or Debate login). */
export function clearPendingCall(): void {
  try {
    sessionStorage.removeItem(PENDING_CALL_KEY);
  } catch {
    // Ignore storage errors.
  }
}

/** Read and clear once ForecastForm pre-selects the side for this question. */
export function consumePendingCall(questionId: string): VoteDirection | null {
  const pending = peekPendingCall(questionId);
  if (!pending) return null;
  clearPendingCall();
  return pending.direction;
}
