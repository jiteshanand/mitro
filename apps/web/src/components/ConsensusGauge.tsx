interface ConsensusGaugeProps {
  yesWeightedPct: number;
  large?: boolean;
}

export function ConsensusGauge({ yesWeightedPct, large }: ConsensusGaugeProps) {
  const yes = Math.max(0, Math.min(100, yesWeightedPct));
  const no = 100 - yes;

  return (
    <div className={`gauge-wrap ${large ? "gauge-wrap--lg" : ""}`}>
      <div className="gauge" role="img" aria-label={`${yes.toFixed(0)}% say yes, ${no.toFixed(0)}% say no`}>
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
          <b>{yes.toFixed(0)}%</b>
          <small>say Yes</small>
        </div>
      </div>
      <div className="gauge__ends">
        <span className="gauge__ends-yes">Yes</span>
        <span className="gauge__ends-no">No {no.toFixed(0)}%</span>
      </div>
    </div>
  );
}
