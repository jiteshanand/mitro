import { useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import {
  consensusSummary,
  outcomeLabel,
  type CastVoteInput,
  type QuestionSummaryDTO,
  type VoteDirection,
} from "@mitro/shared";
import { photoFallback, questionPhotoUrl } from "../../lib/apiBase.js";
import { closesInLabel } from "../../lib/time.js";
import { voteBadge } from "../../lib/voteMode.js";
import { BookmarkButton } from "../BookmarkButton.js";
import { ShareButton } from "../ShareButton.js";
import { SentimentGauge } from "./SentimentGauge.js";
import { rememberPendingCall } from "../../lib/pendingCall.js";
import { AvatarStack } from "./AvatarStack.js";
import { ReactionBar } from "./ReactionBar.js";
import { VoteTray } from "./VoteTray.js";

interface FeedCardProps {
  question: QuestionSummaryDTO;
  loggedIn: boolean;
  onVote: (input: CastVoteInput) => Promise<void>;
  onPatch: (patch: Partial<QuestionSummaryDTO>) => void;
  /** Home grid: no bookmark overlay or hot-take preview, just the call. */
  lean?: boolean;
}

/** A question in the feed: photo, gauge, two-option vote with an inline confirm tray, and its social footer. */
export function FeedCard({ question: q, loggedIn, onVote, onPatch, lean = false }: FeedCardProps) {
  const navigate = useNavigate();
  const location = useLocation();
  const [draft, setDraft] = useState<VoteDirection | null>(null);
  const ab = q.type === "AB";
  const badge = voteBadge(q);
  const yes = Math.round(q.aggregate.yesWeightedPct);
  const splitHidden = Boolean(q.aggregate.splitHidden);
  const open = q.status === "OPEN";
  const picked = draft ?? q.myVote?.direction ?? null;
  const mine = q.myVote ? (q.myVote.direction === "YES" ? yes : 100 - yes) : null;
  const contrarian = mine !== null && mine < 35 && q.aggregate.totalVotes > 2;
  const href = `/questions/${q.id}`;

  const choose = (direction: VoteDirection) => {
    if (!loggedIn) {
      rememberPendingCall(q.id, direction, outcomeLabel(q, direction));
      return navigate("/login", { state: { from: { pathname: href } } });
    }
    if (!open) return navigate(href);
    setDraft(direction);
  };

  return (
    <article className={`fcard${draft ? " is-voting" : ""}${ab ? " is-ab" : ""}`}>
      <div className="fcard__photo">
        <Link to={href} tabIndex={-1} aria-hidden="true">
          <img src={questionPhotoUrl(q)} alt="" loading="lazy" onError={photoFallback(q.category)} />
        </Link>
        {loggedIn && !lean && (
          <span className="fcard__bookmark">
            <BookmarkButton questionId={q.id} isFollowing={q.isFollowing} />
          </span>
        )}
      </div>

      <div className="fcard__body">
        <div className="fcard__meta">
          {q.league ? (
            <Link to={`/leagues/${q.league.slug}`} className="fcard__cat fcard__league">
              {q.league.shortName}
            </Link>
          ) : (
            <span className="fcard__cat">{q.category}</span>
          )}
          {q.groupName && (
            <>
              <span aria-hidden="true">·</span>
              <span className="fcard__group">🔒 {q.groupName}</span>
            </>
          )}
          <span aria-hidden="true">·</span>
          <span className="num">
            {q.flashMinutes && open ? "⚡ Flash · " : ""}
            {closesInLabel(q.closesAt)}
          </span>
        </div>
        {(q.matchFixture || badge) && (
          <p className="fcard__fixture">
            {q.matchFixture}
            {q.matchFixture && badge && " · "}
            {badge && <span className={q.votesRevealed ? "votes-revealed" : "hidden-votes"}>{badge}</span>}
          </p>
        )}

        <Link to={href} className="fcard__title">
          <h3>{q.title}</h3>
        </Link>

        <div className="fcard__gauge">
          <SentimentGauge
            yesWeightedPct={q.aggregate.yesWeightedPct}
            outcomes={q}
            totalVotes={q.aggregate.totalVotes}
            splitHidden={splitHidden}
            size="sm"
          />
          <div className="fcard__flag">{contrarian && !draft && <span>Contrarian pick</span>}</div>
        </div>

        <div className="fcard__options">
          {(["YES", "NO"] as const).map((d) => {
            const on = picked === d;
            return (
              <button
                key={d}
                type="button"
                className={`fopt fopt--${d === "YES" ? "yes" : "no"}${on ? " is-on" : ""}`}
                aria-pressed={on}
                onClick={() => choose(d)}
              >
                <span className="fopt__label">
                  {on ? <span aria-hidden="true">✓</span> : <i className="fopt__dot" aria-hidden="true" />}
                  <span>{outcomeLabel(q, d)}</span>
                </span>
                  <span className="num">
                    {splitHidden || q.aggregate.totalVotes === 0 ? "–" : `${d === "YES" ? yes : 100 - yes}%`}
                  </span>
              </button>
            );
          })}
        </div>

        {draft ? (
          <VoteTray
            idPrefix={`card-${q.id}`}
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
        ) : lean ? null : (
          <Link to={`${href}#discussion`} className="fcard__quote">
            {q.featuredTake ? (
              <p>
                <strong>{q.featuredTake.authorName}:</strong> <em>“{q.featuredTake.body}”</em>
              </p>
            ) : (
              <p className="is-empty">No hot take yet. Tap to back your call with reasoning →</p>
            )}
          </Link>
        )}

        <div className="fcard__foot">
          <AvatarStack initials={q.voterInitials} total={q.aggregate.totalVotes} />
          <div className="fcard__actions">
            <ReactionBar question={q} loggedIn={loggedIn} onChange={onPatch} count={2} />
            {(!q.groupId || q.groupInviteCode) && (
              <ShareButton
                questionId={q.id}
                title={q.title}
                summary={
                  splitHidden
                    ? `${q.aggregate.totalVotes} votes`
                    : `${consensusSummary(q, q.aggregate.yesWeightedPct)} · ${q.aggregate.totalVotes} votes`
                }
                groupInvite={
                  q.groupId && q.groupInviteCode ? { inviteCode: q.groupInviteCode, groupName: q.groupName ?? "the circle" } : null
                }
                compact
                dropUp
              />
            )}
          </div>
        </div>
      </div>
    </article>
  );
}
