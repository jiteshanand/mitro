import { useState, type CSSProperties } from "react";
import { Link } from "react-router-dom";
import { consensusSummary, outcomeLabel, type CastVoteInput, type QuestionSummaryDTO } from "@mitro/shared";
import { colorForCategory, iconForCategory } from "../lib/categoryColors.js";
import { photoFallback, questionPhotoUrl } from "../lib/apiBase.js";
import { closesInLabel, daysUntilClose } from "../lib/time.js";
import { ConsensusGauge } from "./ConsensusGauge.js";
import { InlineVoteControl } from "./InlineVoteControl.js";
import { OutcomeRows } from "./OutcomeRows.js";
import { BookmarkButton } from "./BookmarkButton.js";
import { ShareButton } from "./ShareButton.js";
import { AskFriendsPrompt } from "./AskFriendsPrompt.js";

interface QuestionTileProps {
  question: QuestionSummaryDTO;
  loggedIn: boolean;
  canVote: boolean;
  /** Not-yet-published question on the Ask page: same look, nothing clickable. */
  preview?: boolean;
  /** Featured look: the photo fills the card behind a category tint, with the full gauge. */
  ambient?: boolean;
  onVote: (input: CastVoteInput) => Promise<void>;
}

export function QuestionTile({ question: q, loggedIn, canVote, preview = false, ambient = false, onVote }: QuestionTileProps) {
  const isResolved = q.status === "RESOLVED";
  const isVoid = q.status === "WITHDRAWN";
  const closesInDays = daysUntilClose(q.closesAt);
  const closesLabel = isResolved
    ? q.resolvedAt
      ? `Resolved ${new Date(q.resolvedAt).toLocaleDateString("en-IN", { day: "numeric", month: "short" })}`
      : "Resolved"
    : isVoid
      ? "Voided"
      : `${q.flashMinutes ? "⚡ Flash · " : ""}${closesInLabel(q.closesAt)}`;
  const effectiveCanVote = canVote && q.status === "OPEN";
  // A private group question is shared as an invite to its group.
  const groupInvite = q.groupId && q.groupInviteCode ? { inviteCode: q.groupInviteCode, groupName: q.groupName ?? "the group" } : null;
  const shareable = !preview && (!q.groupId || Boolean(groupInvite));
  const [justVoted, setJustVoted] = useState(false);

  const handleVote = async (input: CastVoteInput) => {
    await onVote(input);
    setJustVoted(true);
  };

  const cover = (
    <img
      className="tile__cover-img"
      src={questionPhotoUrl(q)}
      alt=""
      loading="lazy"
      decoding="async"
      onError={photoFallback(q.category)}
    />
  );

  return (
    <article
      className={`tile${ambient ? " tile--ambient" : ""}`}
      style={ambient ? ({ "--c": colorForCategory(q.category) } as CSSProperties) : undefined}
    >
      {ambient && (
        <div className="tile__ambient" aria-hidden="true">
          {cover}
        </div>
      )}
      <div className="tile__cover">
        {!ambient && (preview ? cover : <Link to={`/questions/${q.id}`} tabIndex={-1} aria-hidden="true">{cover}</Link>)}
        <div className="tile__cover-top">
          <span className="glass-chip">
            <span aria-hidden="true">{iconForCategory(q.category)}</span> {q.category}
          </span>
          {q.groupName && <span className="glass-chip">🔒 {q.groupName}</span>}
          {loggedIn && !preview && (
            <span className="glass-chip glass-chip--icon">
              <BookmarkButton questionId={q.id} isFollowing={q.isFollowing} />
            </span>
          )}
        </div>
      </div>

      <div className="tile__body">
        <h3 className="tile__title">
          {preview ? (
            <span title={q.title}>{q.title}</span>
          ) : (
            <Link to={`/questions/${q.id}`} title={q.title}>
              {q.title}
            </Link>
          )}
        </h3>

        {isResolved && q.resolution && (
          <div className="tile__outcome-row">
            <span className={`frail__outcome frail__outcome--${q.resolution.toLowerCase()}${q.type === "AB" ? " is-ab" : ""}`}>
              ✓ Resolved: {outcomeLabel(q, q.resolution)}
            </span>
            {q.resolutionSourceUrl && (
              <a href={q.resolutionSourceUrl} target="_blank" rel="noreferrer" className="tile__evidence-link">
                Evidence ↗
              </a>
            )}
          </div>
        )}
        {isResolved && q.resolutionNote && <p className="tile__evidence-note muted-text">{q.resolutionNote}</p>}
        {isVoid && <span className="frail__outcome">⊘ Voided</span>}

        <ConsensusGauge
          yesWeightedPct={q.aggregate.yesWeightedPct}
          outcomes={q}
          totalVotes={q.aggregate.totalVotes}
          sentenceOnly={!ambient}
        />

        {preview ? (
          <OutcomeRows
            outcomes={q}
            yesWeightedPct={q.aggregate.yesWeightedPct}
            fill={!ambient}
            empty={q.aggregate.totalVotes === 0 || Boolean(q.aggregate.splitHidden)}
          />
        ) : effectiveCanVote ? (
          <InlineVoteControl
            myVote={q.myVote}
            outcomes={q}
            yesWeightedPct={q.aggregate.yesWeightedPct}
            fill={!ambient}
            onVote={handleVote}
          />
        ) : (
          <OutcomeRows
            outcomes={q}
            yesWeightedPct={q.aggregate.yesWeightedPct}
            to={!loggedIn && q.status === "OPEN" ? `/questions/${q.id}` : undefined}
            fill={!ambient}
            empty={q.aggregate.totalVotes === 0 || Boolean(q.aggregate.splitHidden)}
          />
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
            · <span className={!isResolved && !isVoid && closesInDays <= 7 ? "tile__meta-soon" : ""}>{closesLabel}</span>
          </span>
          {shareable && (
            <ShareButton
              pill
              dropUp
              questionId={q.id}
              title={q.title}
              summary={`${consensusSummary(q, q.aggregate.yesWeightedPct)} · ${q.aggregate.totalVotes} called`}
              status={q.status}
              resolution={q.resolution}
              outcomes={q}
              hasEvidence={Boolean(q.resolutionNote?.trim() && q.resolutionSourceUrl?.trim())}
              groupInvite={groupInvite}
            />
          )}
        </div>
      </div>
    </article>
  );
}
