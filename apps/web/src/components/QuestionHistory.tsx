import { useEffect, useState } from "react";
import type { QuestionEventDTO } from "@predictor/shared";
import { api } from "../lib/api.js";

const LABELS: Record<QuestionEventDTO["type"], string> = {
  CREATED: "Created",
  APPROVED: "Approved",
  REJECTED: "Rejected",
  AUTO_CLOSED: "Closed (deadline passed)",
  RESOLVED: "Resolved",
  DISPUTE_RAISED: "Dispute raised",
  DISPUTE_UPHELD: "Dispute upheld — resolution corrected",
  DISPUTE_DISMISSED: "Dispute dismissed — resolution stands",
  WITHDRAWN: "Withdrawn",
};

export function QuestionHistory({ questionId }: { questionId: string }) {
  const [events, setEvents] = useState<QuestionEventDTO[]>([]);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!open || events.length > 0) return;
    api.getQuestionEvents(questionId).then(setEvents).catch(() => {});
  }, [open, questionId, events.length]);

  return (
    <div className="card">
      <button
        type="button"
        className="btn btn--ghost"
        onClick={() => setOpen((v) => !v)}
        style={{ width: "100%", textAlign: "left" }}
      >
        {open ? "Hide" : "Show"} audit history
      </button>
      {open && (
        <ul style={{ listStyle: "none", padding: 0, marginTop: 12 }}>
          {events.length === 0 && <li className="muted-text">No events yet.</li>}
          {events.map((e) => (
            <li key={e.id} style={{ padding: "6px 0", borderTop: "1px solid var(--border)" }}>
              <strong>{LABELS[e.type] ?? e.type}</strong>
              <span className="muted-text"> — {new Date(e.createdAt).toLocaleString()}</span>
              {e.actor && <span className="muted-text"> · by {e.actor.displayName}</span>}
              {e.detail && <p style={{ margin: "4px 0 0", color: "var(--text-secondary)" }}>{e.detail}</p>}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
