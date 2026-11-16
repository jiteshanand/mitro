import type { QuestionType, VoteDirection } from "./enums.js";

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

/** "62% say Yes", or for A/B the leading option: "62% back India". */
export function consensusSummary(q: QuestionOutcomes, yesWeightedPct: number): string {
  if (q.type !== "AB") return `${yesWeightedPct.toFixed(0)}% say Yes`;
  const leading: VoteDirection = yesWeightedPct >= 50 ? "YES" : "NO";
  const pct = leading === "YES" ? yesWeightedPct : 100 - yesWeightedPct;
  return `${pct.toFixed(0)}% back ${outcomeLabel(q, leading)}`;
}
