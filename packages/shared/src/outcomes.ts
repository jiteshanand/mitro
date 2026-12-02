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

/** "62% say Yes", or for A/B the leading option: "62% back India". */
export function consensusSummary(q: QuestionOutcomes, yesWeightedPct: number): string {
  if (q.type !== "AB") return `${yesWeightedPct.toFixed(0)}% say Yes`;
  const leading: VoteDirection = yesWeightedPct >= 50 ? "YES" : "NO";
  const pct = leading === "YES" ? yesWeightedPct : 100 - yesWeightedPct;
  return `${pct.toFixed(0)}% back ${outcomeLabel(q, leading)}`;
}
