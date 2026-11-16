import { useState, type CSSProperties } from "react";
import { Link } from "react-router-dom";
import { consensusSummary, outcomeLabel, type CastVoteInput, type QuestionSummaryDTO } from "@predictor/shared";
import { colorForCategory } from "../lib/categoryColors.js";
import { daysUntilClose } from "../lib/time.js";
import { ConsensusGauge } from "./ConsensusGauge.js";
import { InlineVoteControl } from "./InlineVoteControl.js";
import { BookmarkButton } from "./BookmarkButton.js";
import { CategoryTag } from "./CategoryTag.js";
import { ShareButton } from "./ShareButton.js";
import { AskFriendsPrompt } from "./AskFriendsPrompt.js";

interface QuestionTileProps {
  question: QuestionSummaryDTO;
  loggedIn: boolean;
  canVote: boolean;
  large?: boolean;
  /** Not-yet-published question on the Ask page: same look, nothing clickable. */
  preview?: boolean;
  onVote: (input: CastVoteInput) => Promise<void>;
}

export function QuestionTile({ question: q, loggedIn, canVote, large, preview = false, onVote }: QuestionTileProps) {
  const closesInDays = daysUntilClose(q.closesAt);
  const closesLabel = closesInDays <= 0 ? "Closed" : `Closes in ${closesInDays}d`;
  // A private group question is shared as an invite to its group.
  const groupInvite = q.groupId && q.groupInviteCode ? { inviteCode: q.groupInviteCode, groupName: q.groupName ?? "the group" } : null;
  const shareable = !preview && (!q.groupId || Boolean(groupInvite));
  const [justVoted, setJustVoted] = useState(false);

  const handleVote = async (input: CastVoteInput) => {
    await onVote(input);
    setJustVoted(true);
  };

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
          {loggedIn && !preview && <BookmarkButton questionId={q.id} isFollowing={q.isFollowing} />}
        </div>
      </div>

      <h3 className="tile__title">
        {preview ? (
          <span title={q.title}>{q.title}</span>
        ) : (
          <Link to={`/questions/${q.id}`} title={q.title}>
            {q.title}
          </Link>
        )}
      </h3>

      <ConsensusGauge yesWeightedPct={q.aggregate.yesWeightedPct} outcomes={q} large={large} />

      {preview ? (
        <div className="vote-pills" aria-hidden="true">
          {(["YES", "NO"] as const).map((d) => (
            <span key={d} className={`vote-pill vote-pill--${d.toLowerCase()}${q.type === "AB" ? " is-ab" : ""}`}>
              {outcomeLabel(q, d)}
            </span>
          ))}
        </div>
      ) : canVote ? (
        <InlineVoteControl myVote={q.myVote} outcomes={q} onVote={handleVote} />
      ) : (
        <p className="muted-text tile__login-hint">Log in to vote</p>
      )}

      {justVoted && shareable && q.myVote && (
        <AskFriendsPrompt
          questionId={q.id}
          title={q.title}
          myVote={q.myVote}
          outcomes={q}
          yesWeightedPct={q.aggregate.yesWeightedPct}
          totalVotes={q.aggregate.totalVotes}
          groupInvite={groupInvite}
          onDismiss={() => setJustVoted(false)}
        />
      )}

      <div className="tile__meta">
        <span>
          {q.aggregate.totalVotes} vote{q.aggregate.totalVotes === 1 ? "" : "s"} ·{" "}
          {preview ? (
            <>0 comments</>
          ) : (
            <Link to={`/questions/${q.id}#discussion`} className="comment-count-link">
              {q.commentCount} comment{q.commentCount === 1 ? "" : "s"}
            </Link>
          )}{" "}
          · <span className={closesInDays <= 7 ? "tile__meta-soon" : ""}>{closesLabel}</span>
        </span>
        {shareable && (
          <ShareButton
            pill
            dropUp
            questionId={q.id}
            title={q.title}
            summary={`${consensusSummary(q, q.aggregate.yesWeightedPct)} · ${q.aggregate.totalVotes} votes`}
            groupInvite={groupInvite}
          />
        )}
      </div>
    </article>
  );
}
