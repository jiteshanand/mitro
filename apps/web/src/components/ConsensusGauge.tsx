import { outcomeLabel, type QuestionOutcomes } from "@predictor/shared";

interface ConsensusGaugeProps {
  yesWeightedPct: number;
  outcomes: QuestionOutcomes;
  large?: boolean;
}

export function ConsensusGauge({ yesWeightedPct, outcomes, large }: ConsensusGaugeProps) {
  const yes = Math.max(0, Math.min(100, yesWeightedPct));
  const no = 100 - yes;
  const ab = outcomes.type === "AB";
  const yesLabel = outcomeLabel(outcomes, "YES");
  const noLabel = outcomeLabel(outcomes, "NO");
  // "0% back India" reads badly; for A/B the centre names whichever option leads.
  const bLeads = ab && yes < 50;
  const centrePct = bLeads ? no : yes;
  const centreLabel = ab ? `back ${bLeads ? noLabel : yesLabel}` : "say Yes";

  return (
    <div className={`gauge-wrap ${large ? "gauge-wrap--lg" : ""}${ab ? " is-ab" : ""}`}>
      <div
        className="gauge"
        role="img"
        aria-label={`${yes.toFixed(0)}% ${ab ? "back" : "say"} ${yesLabel}, ${no.toFixed(0)}% ${ab ? "back" : "say"} ${noLabel}`}
      >
        <svg viewBox="0 0 140 76">
          <path className="gauge__no" d="M10 70 A60 60 0 0 1 130 70" pathLength="100" />
          <path
            className="gauge__yes"
            d="M10 70 A60 60 0 0 1 130 70"
            pathLength="100"
            style={{ strokeDasharray: `${yes} 100` }}
          />
        </svg>
        <div className="gauge__num">
          <b>{centrePct.toFixed(0)}%</b>
          <small title={centreLabel}>{centreLabel}</small>
        </div>
      </div>
      <div className="gauge__ends">
        <span className="gauge__ends-yes" title={yesLabel}>
          {yesLabel}
        </span>
        <span className="gauge__ends-no" title={noLabel}>
          {noLabel} {no.toFixed(0)}%
        </span>
      </div>
    </div>
  );
}
