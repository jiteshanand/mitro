import type { ReactNode } from "react";
import { outcomeLabel, splitPercentages, type QuestionOutcomes } from "@mitro/shared";

interface ConsensusGaugeProps {
  yesWeightedPct: number;
  outcomes: QuestionOutcomes;
  totalVotes?: number;
  large?: boolean;
  /** A thumbnail arc beside the sentence, with the leading share in it (photo cards). */
  sentenceOnly?: boolean;
}

/** The arc plus one plain sentence; the per-option breakdown is `OutcomeRows`. */
export function ConsensusGauge({ yesWeightedPct, outcomes, totalVotes, large, sentenceOnly }: ConsensusGaugeProps) {
  const { yes, no } = splitPercentages(yesWeightedPct);
  const ab = outcomes.type === "AB";
  const yesLabel = outcomeLabel(outcomes, "YES");
  const noLabel = outcomeLabel(outcomes, "NO");
  const empty = totalVotes === 0;
  const even = !empty && yes === 50;
  const noLeads = yes < 50;

  let centre: string;
  let sentence: ReactNode;
  if (empty) {
    centre = "–";
    sentence = "No calls yet";
  } else if (even) {
    centre = "50/50";
    sentence = (
      <>
        Confidence-weighted crowd: <strong>evenly split</strong>
      </>
    );
  } else {
    centre = `${noLeads ? no : yes}%`;
    sentence = (
      <>
        confidence-weighted crowd: <strong>{noLeads ? noLabel : yesLabel}</strong>
      </>
    );
  }
  const centreClass = empty || even ? "" : noLeads ? " gauge__num--no" : " gauge__num--yes";

  const arc = (
    <svg viewBox="0 0 140 76" aria-hidden={sentenceOnly || undefined}>
      <path className="gauge__no" d="M10 70 A60 60 0 0 1 130 70" pathLength="100" />
      <path
        className="gauge__yes"
        d="M10 70 A60 60 0 0 1 130 70"
        pathLength="100"
        style={{ strokeDasharray: `${yes} 100` }}
      />
    </svg>
  );

  if (sentenceOnly) {
    return (
      <div className={`gauge-mini${ab ? " is-ab" : ""}${empty ? " is-empty" : ""}`}>
        <div className="gauge gauge--mini">{arc}</div>
        <p className="gauge__say gauge__say--solo">
          {!empty && !even && <b className={centreClass.trim()}>{centre} </b>}
          {sentence}
        </p>
      </div>
    );
  }

  return (
    <div className={`gauge-wrap ${large ? "gauge-wrap--lg" : ""}${ab ? " is-ab" : ""}${empty ? " is-empty" : ""}`}>
      <div
        className="gauge"
        role="img"
        aria-label={`${yes.toFixed(0)}% ${ab ? "back" : "say"} ${yesLabel}, ${no.toFixed(0)}% ${ab ? "back" : "say"} ${noLabel}`}
      >
        {arc}
        <div className="gauge__num">
          <b className={centreClass.trim() || undefined}>{centre}</b>
        </div>
      </div>
      <p className="gauge__say">{sentence}</p>
    </div>
  );
}
