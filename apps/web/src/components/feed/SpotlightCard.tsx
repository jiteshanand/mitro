import { useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { outcomeLabel, type CastVoteInput, type QuestionSummaryDTO, type VoteDirection } from "@mitro/shared";
import { photoFallback, questionPhotoUrl } from "../../lib/apiBase.js";
import { closesInLabel } from "../../lib/time.js";
import { SentimentGauge } from "./SentimentGauge.js";
import { rememberPendingCall } from "../../lib/pendingCall.js";
import { AvatarStack } from "./AvatarStack.js";
import { ReactionBar } from "./ReactionBar.js";
import { VoteTray } from "./VoteTray.js";

interface SpotlightCardProps {
  question: QuestionSummaryDTO;
  loggedIn: boolean;
  onVote: (input: CastVoteInput) => Promise<void>;
  onPatch: (patch: Partial<QuestionSummaryDTO>) => void;
}

/** The home page's lead question, over its own photo. */
export function SpotlightCard({ question: q, loggedIn, onVote, onPatch }: SpotlightCardProps) {
  const navigate = useNavigate();
  const location = useLocation();
  const [draft, setDraft] = useState<VoteDirection | null>(null);
  const yes = Math.round(q.aggregate.yesWeightedPct);
  const picked = draft ?? q.myVote?.direction ?? null;
  const href = `/questions/${q.id}`;

  const choose = (d: VoteDirection) => {
    if (!loggedIn) {
      rememberPendingCall(q.id, d, outcomeLabel(q, d));
      return navigate("/login", { state: { from: { pathname: `/questions/${q.id}` } } });
    }
    setDraft(d);
  };

  return (
    <div className={`spot${q.type === "AB" ? " is-ab" : ""}`}>
      <img className="spot__img" src={questionPhotoUrl(q)} alt="" aria-hidden="true" onError={photoFallback(q.category)} />
      <div className="spot__shade" aria-hidden="true" />

      <div className="spot__top">
        <div className="spot__kicker">
          <span className="spot__badge">Most predicted this week</span>
          <span aria-hidden="true">·</span>
          <span>{q.category}</span>
          <span aria-hidden="true">·</span>
          <span className="num">{closesInLabel(q.closesAt)}</span>
        </div>
        <Link to={`${href}#discussion`} className="spot__see">
          See debate →
        </Link>
      </div>

      <Link to={href} className="spot__title">
        <h2>{q.title}</h2>
      </Link>

      <div className="spot__grid">
        <div className="spot__left">
          <div className="spot__options">
            {(["YES", "NO"] as const).map((d) => {
              const on = picked === d;
              return (
                <button
                  key={d}
                  type="button"
                  className={`sopt sopt--${d === "YES" ? "yes" : "no"}${on ? " is-on" : ""}`}
                  aria-pressed={on}
                  onClick={() => choose(d)}
                >
                  <span className="sopt__label">
                    {on ? <span aria-hidden="true">✓</span> : <i className="fopt__dot" aria-hidden="true" />}
                    {outcomeLabel(q, d)}
                  </span>
                  <span className="num">{d === "YES" ? yes : 100 - yes}%</span>
                </button>
              );
            })}
          </div>

          {draft ? (
            <VoteTray
              idPrefix="spot"
              dark
              compact
              direction={draft}
              yesWeightedPct={q.aggregate.yesWeightedPct}
              initialConfidence={q.myVote?.confidence ?? 80}
              initialHotTake={q.myVote?.hotTake ?? ""}
              isUpdate={Boolean(q.myVote)}
              onCancel={() => setDraft(null)}
              onConfirm={async (input) => {
                await onVote(input);
                setDraft(null);
              }}
            />
          ) : (
            q.featuredTake && (
              <div className="spot__quote">
                <strong>{q.featuredTake.authorName}</strong>{" "}
                <span className="spot__quote-side">(called {outcomeLabel(q, q.featuredTake.direction)}):</span> “
                {q.featuredTake.body}”
              </div>
            )
          )}
        </div>

        <div className="spot__gauge">
          <span>The crowd’s call</span>
          <SentimentGauge
            yesWeightedPct={q.aggregate.yesWeightedPct}
            outcomes={q}
            totalVotes={q.aggregate.totalVotes}
            size="md"
            dark
          />
        </div>
      </div>

      <div className="spot__foot">
        <AvatarStack initials={q.voterInitials} total={q.aggregate.totalVotes} dark />
        <ReactionBar question={q} loggedIn={loggedIn} onChange={onPatch} dark />
      </div>
    </div>
  );
}
