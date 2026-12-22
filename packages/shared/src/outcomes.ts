import type { QuestionStatus, QuestionType, VoteDirection } from "./enums.js";

export interface VoteVisibility {
  hiddenVotes: boolean;
  revealVotesAtClose: boolean;
  status: QuestionStatus;
  closesAt: Date | string;
}

/** Whether a question's picks are hidden right now: hidden-votes questions either stay
 * secret for good or open up once voting is over. */
export function votesHiddenNow(q: VoteVisibility, now = Date.now()): boolean {
  if (!q.hiddenVotes) return false;
  if (!q.revealVotesAtClose) return true;
  const votingOpen = (q.status === "OPEN" || q.status === "PENDING") && new Date(q.closesAt).getTime() > now;
  return votingOpen;
}

export interface QuestionOutcomes {
  type: QuestionType;
  optionA: string | null;
  optionB: string | null;
}

/** Display label for a stored YES/NO direction or resolution. */
export function outcomeLabel(q: QuestionOutcomes, direction: VoteDirection): string {
  if (q.type === "AB") return (direction === "YES" ? q.optionA : q.optionB) ?? (direction === "YES" ? "Option A" : "Option B");
  return direction === "YES" ? "Yes" : "No";
}

/** "Priya Sharma" → "PS", "jitesh" → "J". */
export function initialsOf(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  const first = parts[0][0] ?? "";
  const last = parts.length > 1 ? (parts[parts.length - 1][0] ?? "") : "";
  return (first + last).toUpperCase();
}

/** Single rounding rule for every card, gauge, chart endpoint, and share preview:
 * round Yes to the nearest integer (0–100) and derive No as 100 - yes so the two
 * sides always sum to 100% and match across every surface at the same instant. */
export function splitPercentages(yesWeightedPct: number): { yes: number; no: number } {
  const clamped = Math.max(0, Math.min(100, yesWeightedPct));
  const yes = Math.round(clamped);
  return { yes, no: 100 - yes };
}

/** Short leading-side label, e.g. "Yes 62%" or "India 62%". */
export function shortConsensus(q: QuestionOutcomes, yesWeightedPct: number): string {
  const { yes, no } = splitPercentages(yesWeightedPct);
  const leading: VoteDirection = yes >= 50 ? "YES" : "NO";
  const pct = leading === "YES" ? yes : no;
  return `${outcomeLabel(q, leading)} ${pct}%`;
}

/** "Confidence-weighted crowd: Yes 62%", or for A/B the leading option: "Confidence-weighted crowd: India 62%". */
export function consensusSummary(q: QuestionOutcomes, yesWeightedPct: number): string {
  return `Confidence-weighted crowd: ${shortConsensus(q, yesWeightedPct)}`;
}
