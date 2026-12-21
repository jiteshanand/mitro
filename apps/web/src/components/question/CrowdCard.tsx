import { HIDDEN_SPLIT_MIN_VOTES, outcomeLabel, splitPercentages, type AggregateSnapshotDTO, type QuestionDetailDTO } from "@mitro/shared";
import { SentimentGauge } from "../feed/SentimentGauge.js";
import { TrendChart, type TrendRange } from "../TrendChart.js";

interface CrowdCardProps {
  question: QuestionDetailDTO;
  snapshots: AggregateSnapshotDTO[];
  range: TrendRange;
  onRangeChange: (range: TrendRange) => void;
}

/** The crowd's current call, how far it moved this week, and the full trend. */
export function CrowdCard({ question: q, snapshots, range, onRangeChange }: CrowdCardProps) {
  const { yes, no } = splitPercentages(q.aggregate.yesWeightedPct);
  const splitHidden = Boolean(q.aggregate.splitHidden);
  const yesLabel = outcomeLabel(q, "YES");
  const delta = q.weekAgoYesPct === null || splitHidden ? null : yes - Math.round(q.weekAgoYesPct);
  const ab = q.type === "AB" ? " is-ab" : "";

  return (
    <section className={`card crowd${ab}`} aria-label="Crowd consensus and movement">
      <div className="crowd__top">
        <div className="crowd__lead">
          <SentimentGauge
            yesWeightedPct={q.aggregate.yesWeightedPct}
            outcomes={q}
            totalVotes={q.aggregate.totalVotes}
            splitHidden={splitHidden}
            size="lg"
          />
          <div className="crowd__copy">
            <p className="crowd__kicker">{q.status === "OPEN" ? "Current crowd consensus" : "Final crowd consensus"}</p>
            {q.status === "OPEN" && delta !== null && delta !== 0 && q.aggregate.totalVotes > 0 && (
              <p className="crowd__delta num">
                {delta > 0 ? `+${delta}` : delta}% {yesLabel} over 7d
              </p>
            )}
            <p className="crowd__note">
              {splitHidden
                ? `Hidden votes · ${q.aggregate.totalVotes} of ${HIDDEN_SPLIT_MIN_VOTES} calls needed before the split shows`
                : `% is confidence-weighted (50–100% caller confidence) · ${q.aggregate.totalVotes} called`}
            </p>
          </div>
        </div>
        <dl className="crowd__split">
          <div>
            <dt>
              <span className="crowd__swatch crowd__swatch--yes" aria-hidden="true" />
              {yesLabel}
            </dt>
            <dd className="num">{splitHidden ? "–" : `${yes}%`}</dd>
          </div>
          <div>
            <dt>
              <span className="crowd__swatch crowd__swatch--no" aria-hidden="true" />
              {outcomeLabel(q, "NO")}
            </dt>
            <dd className="num">{splitHidden ? "–" : `${no}%`}</dd>
          </div>
        </dl>
      </div>

      <div className="crowd__rule" />
      <h2 className="crowd__title">How the crowd moved</h2>
      {splitHidden ? (
        <div className="trend-chart--empty">The trend starts once {HIDDEN_SPLIT_MIN_VOTES} people have called.</div>
      ) : (
        <TrendChart
          snapshots={snapshots}
          range={range}
          onRangeChange={onRangeChange}
          outcomes={q}
          currentAggregate={q.aggregate}
          hideLegend
        />
      )}
    </section>
  );
}
