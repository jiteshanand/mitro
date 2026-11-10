import type { CSSProperties } from "react";
import { Link } from "react-router-dom";
import type { QuestionSummaryDTO, VoteDirection } from "@predictor/shared";
import { colorForCategory } from "../lib/categoryColors.js";
import { daysUntilClose } from "../lib/time.js";
import { ConsensusGauge } from "./ConsensusGauge.js";
import { InlineVoteControl } from "./InlineVoteControl.js";
import { BookmarkButton } from "./BookmarkButton.js";
import { CategoryTag } from "./CategoryTag.js";
import { ShareButton } from "./ShareButton.js";

interface QuestionTileProps {
  question: QuestionSummaryDTO;
  loggedIn: boolean;
  canVote: boolean;
  large?: boolean;
  onVote: (direction: VoteDirection, confidence: number) => Promise<void>;
}

export function QuestionTile({ question: q, loggedIn, canVote, large, onVote }: QuestionTileProps) {
  const closesInDays = daysUntilClose(q.closesAt);
  const closesLabel = closesInDays <= 0 ? "Closed" : `Closes in ${closesInDays}d`;

  return (
    <article
      className={`tile ${large ? "tile--lg" : ""}`}
      style={{ "--c": colorForCategory(q.category) } as CSSProperties}
    >
      <div className="tile__top">
        <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
          <CategoryTag category={q.category} />
          {q.groupName && <span className="group-pill">🔒 {q.groupName}</span>}
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
          {!q.groupId && (
            <ShareButton
              compact
              questionId={q.id}
              title={q.title}
              summary={`${q.aggregate.yesWeightedPct.toFixed(0)}% say Yes · ${q.aggregate.totalVotes} votes`}
            />
          )}
          {loggedIn && <BookmarkButton questionId={q.id} isFollowing={q.isFollowing} />}
        </div>
      </div>

      <h3 className="tile__title">
        <Link to={`/questions/${q.id}`} title={q.title}>
          {q.title}
        </Link>
      </h3>

      <ConsensusGauge yesWeightedPct={q.aggregate.yesWeightedPct} large={large} />

      {canVote ? (
        <InlineVoteControl myVote={q.myVote} onVote={onVote} />
      ) : (
        <p className="muted-text tile__login-hint">Log in to vote</p>
      )}

      <div className="tile__meta">
        <span>
          {q.aggregate.totalVotes} vote{q.aggregate.totalVotes === 1 ? "" : "s"} ·{" "}
          <Link to={`/questions/${q.id}#discussion`} className="comment-count-link">
            {q.commentCount} comments
          </Link>
        </span>
        <span className={closesInDays <= 7 ? "tile__meta-soon" : ""}>{closesLabel}</span>
      </div>
    </article>
  );
}
