import type { VoteMode } from "./voteMode.js";

export interface CircleStarter {
  label: string;
  title: string;
  description: string;
  resolutionCriteria: string;
  category: string;
  /** Default close window in hours from creation. */
  closeHours: number;
  /** Overrides the Ask form's default (hidden until close). */
  votes?: VoteMode;
  hint: string;
}

export const CIRCLE_STARTERS: CircleStarter[] = [
  {
    label: "Release premortem",
    title: "Will our next release go out without a weekend hotfix?",
    description: "Honest gut-check from the team before we ship — make your call before the release window locks.",
    resolutionCriteria: "Resolves YES if no production hotfix is deployed over the weekend following the release; NO if one is needed.",
    category: "Tech",
    closeHours: 72,
    hint: "Hidden until close, for an honest team gut check",
  },
  {
    label: "Office policy call",
    title: "Will leadership announce a stricter work-from-office rule before next quarter?",
    description: "Anonymous team pulse on whether a stricter WFO mandate gets announced before the quarter ends.",
    resolutionCriteria: "Resolves YES if an official company email or townhall announces more mandatory office days before next quarter starts; NO otherwise.",
    category: "Business",
    closeHours: 168,
    votes: "never",
    hint: "Secret votes, so nobody has to go on record",
  },
  {
    label: "Friday plan",
    title: "Will the whole gang actually show up for Friday dinner?",
    description: "Everyone says they're in on Tuesday — let's put receipts on whether the full squad actually makes it.",
    resolutionCriteria: "Resolves YES if every confirmed member shows up at the dinner spot on Friday; NO if anyone bails.",
    category: "Lifestyle",
    closeHours: 48,
    votes: "open",
    hint: "Open votes, pure bragging rights",
  },
  {
    label: "Wedding season",
    title: "Will the baraat reach the venue within an hour of the muhurat?",
    description: "The classic family debate — lock in your call before the dhol starts.",
    resolutionCriteria: "Resolves YES if the baraat arrives at the venue gate within 60 minutes of the scheduled muhurat time; NO otherwise.",
    category: "Lifestyle",
    closeHours: 72,
    hint: "A family classic",
  },
  {
    label: "Rival watch",
    title: "Will our biggest competitor launch a major AI feature this quarter?",
    description: "Track who in the crew reads the market best — call it before the product launch cycle wraps.",
    resolutionCriteria: "Resolves YES if the competitor publicly announces or ships a major AI feature before quarter end; NO otherwise.",
    category: "Tech",
    closeHours: 168,
    hint: "Track who reads the market best",
  },
  {
    label: "Weekend cricket",
    title: "Will India win this weekend's match?",
    description: "No hindsight experts allowed — lock in your match call and confidence before the first ball.",
    resolutionCriteria: "Resolves YES if India wins the match per the official scorecard; NO if they lose; voided if washed out with no result.",
    category: "Cricket",
    closeHours: 24,
    hint: "The evergreen group-chat debate",
  },
];

export function starterHref(groupId: string, s: CircleStarter): string {
  const params = new URLSearchParams({
    groupId,
    title: s.title,
    description: s.description,
    criteria: s.resolutionCriteria,
    category: s.category,
    closeHours: String(s.closeHours),
  });
  if (s.votes) params.set("votes", s.votes);
  return `/new?${params.toString()}`;
}
