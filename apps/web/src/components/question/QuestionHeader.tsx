import type { CSSProperties, ReactNode } from "react";
import { Link } from "react-router-dom";
import type { QuestionSummaryDTO } from "@mitro/shared";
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
  /** When true (logged-out view), show explicit "N called" count with no voter initials/avatars. */
  hideIdentity?: boolean;
  /** Follow and the ⋯ menu. */
  actions?: ReactNode;
}

function formatExactCloseIst(iso: string): string {
  return (
    new Date(iso).toLocaleString("en-IN", {
      timeZone: "Asia/Kolkata",
      day: "numeric",
      month: "short",
      year: "numeric",
      hour: "numeric",
      minute: "2-digit",
    }) + " IST"
  );
}

/** Category and timing, who's called it, the title and summary, with a small photo. */
export function QuestionHeader({ question: q, description, edited, hideIdentity = false, actions }: QuestionHeaderProps) {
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
              <span aria-hidden="true">·</span>
              <span className="num">{formatExactCloseIst(q.closesAt)}</span>
            </>
          ) : (
            <span className="num">
              {q.status === "OPEN"
                ? `${closesInLabel(q.closesAt)} · ${formatExactCloseIst(q.closesAt)}`
                : q.status === "RESOLVED" && q.resolvedAt
                  ? `${status} · ${formatExactCloseIst(q.resolvedAt)}`
                  : `${status} · ${formatExactCloseIst(q.closesAt)}`}
            </span>
          )}
          {edited && (
            <>
              <span aria-hidden="true">·</span>
              <span>Edited</span>
            </>
          )}
        </div>
        <div className="qhead__right">
          {hideIdentity ? (
            <span className="num qhead__calls">{q.aggregate.totalVotes} called</span>
          ) : (
            <AvatarStack initials={q.voterInitials} total={q.aggregate.totalVotes} />
          )}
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
