import type { CSSProperties, ReactNode } from "react";
import { Link } from "react-router-dom";
import type { QuestionSummaryDTO } from "@predictor/shared";
import { photoFallback, questionPhotoUrl } from "../../lib/apiBase.js";
import { colorForCategory, iconForCategory } from "../../lib/categoryColors.js";
import { closesInLabel } from "../../lib/time.js";
import { voteBadge } from "../../lib/voteMode.js";
import { AvatarStack } from "../feed/AvatarStack.js";
import { FlashCountdown } from "../feed/FlashRooms.js";

const STATUS_LABELS: Record<string, string> = {
  PENDING: "Awaiting review",
  CLOSED: "Voting closed",
  RESOLVED: "Resolved",
  DISPUTED: "Under review",
  REJECTED: "Rejected",
  WITHDRAWN: "Withdrawn",
};

interface QuestionHeaderProps {
  question: QuestionSummaryDTO;
  /** Omitted for logged-out visitors. */
  description?: string;
  edited?: boolean;
  /** Follow and the ⋯ menu. */
  actions?: ReactNode;
}

/** Category and timing, who's called it, the title and summary, with a small photo. */
export function QuestionHeader({ question: q, description, edited, actions }: QuestionHeaderProps) {
  const status = STATUS_LABELS[q.status];
  const badge = voteBadge(q);
  const badgeTitle = q.votesRevealed
    ? "Voting has closed, so everyone's calls are now shown"
    : q.revealVotesAtClose
      ? "Members see the crowd split, and who picked what is revealed when voting closes"
      : "Members see the crowd split, but never who picked which side";
  return (
    <header className="card qhead" style={{ "--c": colorForCategory(q.category) } as CSSProperties}>
      <div className="qhead__meta">
        <div className="qhead__tags">
          <span className="qhead__cat">
            <span aria-hidden="true">{iconForCategory(q.category)}</span> {q.category}
          </span>
          {q.league && (
            <>
              <span aria-hidden="true">·</span>
              <Link to={`/leagues/${q.league.slug}`} className="qhead__league">
                {q.league.shortName}
              </Link>
            </>
          )}
          {q.matchFixture && (
            <>
              <span aria-hidden="true">·</span>
              <span>{q.matchFixture}</span>
            </>
          )}
          {q.groupName && (
            <>
              <span aria-hidden="true">·</span>
              <span>🔒 {q.groupName}</span>
            </>
          )}
          {badge && (
            <>
              <span aria-hidden="true">·</span>
              <span className={q.votesRevealed ? "votes-revealed" : "hidden-votes"} title={badgeTitle}>
                {badge}
              </span>
            </>
          )}
          <span aria-hidden="true">·</span>
          {q.status === "OPEN" && q.flashMinutes ? (
            <>
              <span className="qhead__flash">Flash room</span>
              <FlashCountdown closesAt={q.closesAt} />
            </>
          ) : (
            <span className="num">{q.status === "OPEN" ? closesInLabel(q.closesAt) : status}</span>
          )}
          {edited && (
            <>
              <span aria-hidden="true">·</span>
              <span>Edited</span>
            </>
          )}
        </div>
        <div className="qhead__right">
          <AvatarStack initials={q.voterInitials} total={q.aggregate.totalVotes} />
          {actions}
        </div>
      </div>

      <div className="qhead__body">
        <div className="qhead__text">
          <h1 className="qhead__title">{q.title}</h1>
          {description && <p className="qhead__desc">{description}</p>}
        </div>
        <div className="qhead__photo">
          <img src={questionPhotoUrl(q)} alt="" onError={photoFallback(q.category)} />
        </div>
      </div>
    </header>
  );
}
