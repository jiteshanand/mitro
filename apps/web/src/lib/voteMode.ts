import type { QuestionSummaryDTO } from "@predictor/shared";

/** How a circle question treats who-picked-what. */
export type VoteMode = "close" | "never" | "open";

export const DEFAULT_VOTE_MODE: VoteMode = "close";

export const VOTE_MODES: { id: VoteMode; label: string; hint: string }[] = [
  { id: "close", label: "Hidden until close", hint: "Nobody sees who picked what while voting is open. Everyone's calls are revealed when it closes." },
  { id: "never", label: "Secret forever", hint: "Picks are never shown, not even after it closes. Only the crowd split and the result." },
  { id: "open", label: "Open votes", hint: "Members see who picked which side as they vote." },
];

export function parseVoteMode(raw: string | null): VoteMode {
  return raw === "never" || raw === "open" || raw === "close" ? raw : DEFAULT_VOTE_MODE;
}

export const voteModeFields = (mode: VoteMode) => ({ hiddenVotes: mode !== "open", revealVotesAtClose: mode === "close" });

/** Short badge for a circle question, or null when votes are simply open. */
export function voteBadge(q: Pick<QuestionSummaryDTO, "hiddenVotes" | "revealVotesAtClose" | "votesRevealed">): string | null {
  if (q.votesRevealed) return "Votes revealed";
  if (!q.hiddenVotes) return null;
  return q.revealVotesAtClose ? "Hidden until close" : "Secret votes";
}
