import { useEffect, useState } from "react";
import type { QuestionActivityDTO } from "@predictor/shared";
import { api } from "../../lib/api.js";
import { formatTimeAgo } from "../../lib/time.js";

const ICONS: Record<QuestionActivityDTO["kind"], string> = { STATUS: "●", VOTE: "◆", HOT_TAKE: "🔥" };

/** Status changes, anonymous calls and hot takes, newest first. */
export function ActivityPanel({ questionId, reloadKey }: { questionId: string; reloadKey: number }) {
  const [items, setItems] = useState<QuestionActivityDTO[] | null>(null);

  useEffect(() => {
    api
      .getQuestionActivity(questionId)
      .then(setItems)
      .catch(() => setItems([]));
  }, [questionId, reloadKey]);

  if (items === null) return <p className="muted-text">Loading…</p>;
  if (items.length === 0) return <p className="muted-text">No activity yet.</p>;

  return (
    <ul className="activity">
      {items.map((item) => (
        <li key={item.id} className={`activity__item activity__item--${item.kind.toLowerCase()}`}>
          <span className="activity__icon" aria-hidden="true">
            {ICONS[item.kind]}
          </span>
          <div className="activity__text">
            <span>
              {item.actorName && <strong>{item.actorName} </strong>}
              {item.text}
            </span>
            {item.detail && <span className="activity__detail">{item.detail}</span>}
          </div>
          <time className="activity__time num" dateTime={item.createdAt}>
            {formatTimeAgo(item.createdAt)}
          </time>
        </li>
      ))}
    </ul>
  );
}
