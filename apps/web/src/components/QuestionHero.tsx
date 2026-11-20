import type { CSSProperties, ReactNode } from "react";
import { outcomeLabel, type QuestionSummaryDTO } from "@predictor/shared";
import { photoFallback, questionPhotoUrl } from "../lib/apiBase.js";
import { colorForCategory, iconForCategory } from "../lib/categoryColors.js";
import { closesInLabel } from "../lib/time.js";
import { ConsensusGauge } from "./ConsensusGauge.js";

const STATUS_LABELS: Record<string, string> = {
  PENDING: "Awaiting review",
  CLOSED: "Voting closed",
  RESOLVED: "Resolved",
  DISPUTED: "Under review",
  REJECTED: "Rejected",
  WITHDRAWN: "Withdrawn",
};

interface QuestionHeroProps {
  question: QuestionSummaryDTO;
  /** Shown under the title; omitted for logged-out visitors. */
  description?: string;
  edited?: boolean;
  /** Follow / share / ⋯ menu, top right. */
  actions?: ReactNode;
}

/** The question page's banner: its photo fading into the category tint, title and the gauge. */
export function QuestionHero({ question: q, description, edited, actions }: QuestionHeroProps) {
  const yes = Math.round(Math.max(0, Math.min(100, q.aggregate.yesWeightedPct)));
  const status = STATUS_LABELS[q.status];

  return (
    <section className={`qhero${q.type === "AB" ? " is-ab" : ""}`} style={{ "--c": colorForCategory(q.category) } as CSSProperties}>
      <div className="qhero__art" aria-hidden="true">
        <img src={questionPhotoUrl(q)} alt="" onError={photoFallback(q.category)} />
      </div>
      <div className="qhero__in">
        <div className="qhero__tags">
          <span className="qhero__chip">
            <span aria-hidden="true">{iconForCategory(q.category)}</span> {q.category}
          </span>
          {q.groupName && <span className="qhero__chip">🔒 {q.groupName}</span>}
          {status && <span className="qhero__chip qhero__chip--status">{status}</span>}
          {edited && <span className="qhero__chip qhero__chip--status">Edited</span>}
        </div>
        <h1 className="qhero__title">{q.title}</h1>
        {description && <p className="qhero__desc">{description}</p>}
        <div className="qhero__gauge">
          <div className="qhero__side qhero__side--yes">
            <span>{outcomeLabel(q, "YES")}</span>
            <b>{yes}%</b>
          </div>
          <ConsensusGauge yesWeightedPct={q.aggregate.yesWeightedPct} outcomes={q} totalVotes={q.aggregate.totalVotes} large />
          <div className="qhero__side qhero__side--no">
            <span>{outcomeLabel(q, "NO")}</span>
            <b>{100 - yes}%</b>
          </div>
        </div>
        <div className="qhero__meta">
          {q.aggregate.totalVotes} prediction{q.aggregate.totalVotes === 1 ? "" : "s"} so far · {closesInLabel(q.closesAt)}
        </div>
      </div>
      {actions && <div className="qhero__actions">{actions}</div>}
    </section>
  );
}
