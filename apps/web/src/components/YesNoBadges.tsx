import { outcomeLabel, type QuestionOutcomes } from "@predictor/shared";

interface YesNoBadgesProps {
  yesWeightedPct: number;
  outcomes: QuestionOutcomes;
}

export function YesNoBadges({ yesWeightedPct, outcomes }: YesNoBadgesProps) {
  const noPct = 100 - yesWeightedPct;
  return (
    <span className={`yes-no-badges${outcomes.type === "AB" ? " is-ab" : ""}`}>
      <span className="yes-badge">
        {yesWeightedPct.toFixed(0)}% {outcomeLabel(outcomes, "YES")}
      </span>
      <span className="no-badge">
        {noPct.toFixed(0)}% {outcomeLabel(outcomes, "NO")}
      </span>
    </span>
  );
}
