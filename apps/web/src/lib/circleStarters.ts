import type { VoteMode } from "./voteMode.js";

export interface CircleStarter {
  label: string;
  title: string;
  category: string;
  /** Overrides the Ask form's default (hidden until close). */
  votes?: VoteMode;
  hint: string;
}

export const CIRCLE_STARTERS: CircleStarter[] = [
  {
    label: "Release premortem",
    title: "Will our next release go out without a weekend hotfix?",
    category: "Tech",
    hint: "Hidden until close, for an honest team gut check",
  },
  {
    label: "Office policy call",
    title: "Will leadership announce a stricter work-from-office rule before next quarter?",
    category: "Business",
    votes: "never",
    hint: "Secret votes, so nobody has to go on record",
  },
  {
    label: "Friday plan",
    title: "Will the whole gang actually show up for Friday dinner?",
    category: "Lifestyle",
    votes: "open",
    hint: "Open votes, pure bragging rights",
  },
  {
    label: "Wedding season",
    title: "Will the baraat reach the venue within an hour of the muhurat?",
    category: "Lifestyle",
    hint: "A family classic",
  },
  {
    label: "Rival watch",
    title: "Will our biggest competitor launch a major AI feature this quarter?",
    category: "Tech",
    hint: "Track who reads the market best",
  },
  {
    label: "Weekend cricket",
    title: "Will India win this weekend's match?",
    category: "Cricket",
    hint: "The evergreen group-chat debate",
  },
];

export function starterHref(groupId: string, s: CircleStarter): string {
  const params = new URLSearchParams({ groupId, title: s.title, category: s.category });
  if (s.votes) params.set("votes", s.votes);
  return `/new?${params.toString()}`;
}
