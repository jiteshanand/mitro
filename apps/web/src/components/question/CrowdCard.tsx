import { outcomeLabel, type AggregateSnapshotDTO, type QuestionDetailDTO } from "@predictor/shared";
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
  const yes = Math.round(q.aggregate.yesWeightedPct);
  const no = 100 - yes;
  const yesLabel = outcomeLabel(q, "YES");
  const delta = q.weekAgoYesPct === null ? null : yes - Math.round(q.weekAgoYesPct);
  const ab = q.type === "AB" ? " is-ab" : "";

  return (
    <section className={`card crowd${ab}`} aria-label="Crowd consensus and movement">
      <div className="crowd__top">
        <div className="crowd__lead">
          <SentimentGauge yesWeightedPct={q.aggregate.yesWeightedPct} outcomes={q} totalVotes={q.aggregate.totalVotes} size="lg" />
          <div className="crowd__copy">
            <p className="crowd__kicker">Current crowd consensus</p>
            {delta !== null && q.aggregate.totalVotes > 0 && (
              <p className="crowd__delta num">
                {delta > 0 ? `+${delta}` : delta}% {yesLabel} over 7d
              </p>
            )}
            <p className="crowd__note">
              Confidence-weighted · {q.aggregate.totalVotes} prediction{q.aggregate.totalVotes === 1 ? "" : "s"}
            </p>
          </div>
        </div>
        <dl className="crowd__split">
          <div>
            <dt>
              <span className="crowd__swatch crowd__swatch--yes" aria-hidden="true" />
              {yesLabel}
            </dt>
            <dd className="num">{yes}%</dd>
          </div>
          <div>
            <dt>
              <span className="crowd__swatch crowd__swatch--no" aria-hidden="true" />
              {outcomeLabel(q, "NO")}
            </dt>
            <dd className="num">{no}%</dd>
          </div>
        </dl>
      </div>

      <div className="crowd__rule" />
      <h2 className="crowd__title">How the crowd moved</h2>
      <TrendChart snapshots={snapshots} range={range} onRangeChange={onRangeChange} outcomes={q} hideLegend />
    </section>
  );
}
