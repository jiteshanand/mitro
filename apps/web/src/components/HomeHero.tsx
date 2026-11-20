import { Link } from "react-router-dom";
import type { CastVoteInput, QuestionSummaryDTO } from "@predictor/shared";
import { categoryPhotoUrl, photoFallback, questionPhotoUrl } from "../lib/apiBase.js";
import { iconForCategory } from "../lib/categoryColors.js";
import { ConsensusGauge } from "./ConsensusGauge.js";
import { InlineVoteControl } from "./InlineVoteControl.js";
import { OutcomeRows } from "./OutcomeRows.js";
import { closesInLabel } from "../lib/time.js";

interface HomeHeroProps {
  /** The most-predicted open question; null while loading or if there are none. */
  question: QuestionSummaryDTO | null;
  loggedIn: boolean;
  onVote: (input: CastVoteInput) => Promise<void>;
}

/** Full-width photo of the day's biggest question, votable in place. */
export function HomeHero({ question: q, loggedIn, onVote }: HomeHeroProps) {
  const photo = q ? questionPhotoUrl(q) : categoryPhotoUrl("default");

  return (
    <section className="home-hero" aria-label="Featured question">
      <img
        className="home-hero__img"
        src={photo}
        alt=""
        fetchPriority="high"
        onError={photoFallback(q?.category ?? "default")}
      />
      <div className="home-hero__in">
        {q ? (
          <>
            <div className="home-hero__kicker">
              <span className="live-dot" aria-hidden="true" />
              Most predicted · <span aria-hidden="true">{iconForCategory(q.category)}</span> {q.category}
            </div>
            <h2 className="home-hero__title">
              <Link to={`/questions/${q.id}`}>{q.title}</Link>
            </h2>
            <ConsensusGauge
              yesWeightedPct={q.aggregate.yesWeightedPct}
              outcomes={q}
              totalVotes={q.aggregate.totalVotes}
              sentenceOnly
            />
            <div className="home-hero__vote">
              {loggedIn && q.status === "OPEN" ? (
                <InlineVoteControl myVote={q.myVote} outcomes={q} yesWeightedPct={q.aggregate.yesWeightedPct} onVote={onVote} />
              ) : (
                <OutcomeRows outcomes={q} yesWeightedPct={q.aggregate.yesWeightedPct} to={loggedIn ? `/questions/${q.id}` : "/login"} />
              )}
            </div>
            <div className="home-hero__meta">
              <span>
                {q.aggregate.totalVotes} prediction{q.aggregate.totalVotes === 1 ? "" : "s"}
              </span>
              <span>{closesInLabel(q.closesAt)}</span>
            </div>
          </>
        ) : (
          <>
            <div className="home-hero__kicker">Mitro</div>
            <h2 className="home-hero__title">Where Indians call it before it happens.</h2>
            <Link to="/new" className="btn home-hero__cta">
              Ask the first question →
            </Link>
          </>
        )}
      </div>
      {q && (
        <aside className="home-hero__side">
          <div className="home-hero__side-head">The crowd's call</div>
          <ConsensusGauge
            yesWeightedPct={q.aggregate.yesWeightedPct}
            outcomes={q}
            totalVotes={q.aggregate.totalVotes}
            large
          />
        </aside>
      )}
    </section>
  );
}
