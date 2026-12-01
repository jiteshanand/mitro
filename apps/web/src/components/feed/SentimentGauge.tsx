import { HIDDEN_SPLIT_MIN_VOTES, outcomeLabel, type QuestionOutcomes } from "@predictor/shared";

const SIZES = {
  sm: { w: 132, h: 76, cx: 66, cy: 66, r: 49, stroke: 8.5 },
  md: { w: 168, h: 98, cx: 84, cy: 84, r: 64, stroke: 10 },
  lg: { w: 220, h: 126, cx: 110, cy: 108, r: 84, stroke: 13 },
} as const;

interface SentimentGaugeProps {
  yesWeightedPct: number;
  outcomes: QuestionOutcomes;
  totalVotes: number;
  size?: keyof typeof SIZES;
  /** Lighter strokes and text for dark photo surfaces. */
  dark?: boolean;
  /** Hidden-votes question that hasn't reached enough calls to show a split. */
  splitHidden?: boolean;
}

/** The crowd's split as a half-circle: option A from the left, option B from the right. */
export function SentimentGauge({ yesWeightedPct, outcomes, totalVotes, size = "md", dark, splitHidden }: SentimentGaugeProps) {
  const yes = Math.round(Math.max(0, Math.min(100, yesWeightedPct)));
  const no = 100 - yes;
  const empty = totalVotes === 0 || Boolean(splitHidden);
  const emptyLabel = splitHidden ? `Split shows at ${HIDDEN_SPLIT_MIN_VOTES} calls` : "No calls yet";
  const even = !empty && yes === no;
  const leadIsYes = yes >= no;
  const lead = leadIsYes ? yes : no;
  const leadLabel = outcomeLabel(outcomes, leadIsYes ? "YES" : "NO");

  const { w, h, cx, cy, r, stroke } = SIZES[size];
  const arc = Math.PI * r;
  const gap = !empty && yes > 0 && no > 0 ? 5 : 0;
  const yesLen = empty ? 0 : Math.max(0, (yes / 100) * arc - gap / 2);
  const noLen = empty ? 0 : Math.max(0, (no / 100) * arc - gap / 2);
  const split = Math.PI * (1 - yes / 100);
  const markerX = cx + r * Math.cos(split);
  const markerY = cy - r * Math.sin(split);
  const lead_ = empty ? "" : even ? "" : leadIsYes ? " is-yes" : " is-no";

  const classes = [
    "sgauge",
    `sgauge--${size}`,
    outcomes.type === "AB" ? "is-ab" : "",
    dark ? "is-dark" : "",
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <div
      className={classes}
      role="img"
      aria-label={
        empty
          ? emptyLabel
          : `Crowd gauge: ${yes}% ${outcomeLabel(outcomes, "YES")}, ${no}% ${outcomeLabel(outcomes, "NO")}`
      }
    >
      <div className="sgauge__arc">
        <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`}>
          <path className="sgauge__track" d={`M ${cx - r} ${cy} A ${r} ${r} 0 0 1 ${cx + r} ${cy}`} strokeWidth={stroke} />
          {yesLen > 0 && (
            <path
              className="sgauge__yes"
              d={`M ${cx - r} ${cy} A ${r} ${r} 0 0 1 ${cx + r} ${cy}`}
              strokeWidth={stroke}
              strokeDasharray={`${yesLen} ${arc * 2}`}
            />
          )}
          {noLen > 0 && (
            <path
              className="sgauge__no"
              d={`M ${cx + r} ${cy} A ${r} ${r} 0 0 0 ${cx - r} ${cy}`}
              strokeWidth={stroke}
              strokeDasharray={`${noLen} ${arc * 2}`}
            />
          )}
          {!empty && yes > 2 && yes < 98 && (
            <circle className="sgauge__pivot" cx={markerX} cy={markerY} r={stroke * 0.42} strokeWidth={2} />
          )}
        </svg>
        <span className={`sgauge__num num${lead_}`}>{empty ? "–" : even ? "50/50" : `${lead}%`}</span>
      </div>
      <div className="sgauge__say">
        {empty ? (
          <span>{emptyLabel}</span>
        ) : even ? (
          <span>Evenly split</span>
        ) : (
          <>
            <span className={`sgauge__dot${lead_}`} aria-hidden="true" />
            <span className="sgauge__label">
              say <strong>{leadLabel}</strong>
            </span>
          </>
        )}
      </div>
    </div>
  );
}
