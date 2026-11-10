interface YesNoBadgesProps {
  yesWeightedPct: number;
}

export function YesNoBadges({ yesWeightedPct }: YesNoBadgesProps) {
  const noPct = 100 - yesWeightedPct;
  return (
    <span className="yes-no-badges">
      <span className="yes-badge">{yesWeightedPct.toFixed(0)}% Yes</span>
      <span className="no-badge">{noPct.toFixed(0)}% No</span>
    </span>
  );
}
