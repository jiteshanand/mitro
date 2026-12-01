import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { outcomeLabel, type MyQuestionDTO, type QuestionStatus } from "@predictor/shared";
import { api } from "../lib/api.js";
import { CategoryTag } from "../components/CategoryTag.js";
import { YesNoBadges } from "../components/YesNoBadges.js";
import { formatCloses, formatTimeAgo } from "../lib/time.js";

const STATUS_FILTERS: { value: QuestionStatus | "ALL"; label: string }[] = [
  { value: "ALL", label: "All" },
  { value: "PENDING", label: "Pending review" },
  { value: "OPEN", label: "Live" },
  { value: "DISPUTED", label: "Disputed" },
  { value: "CLOSED", label: "Awaiting result" },
  { value: "RESOLVED", label: "Resolved" },
  { value: "REJECTED", label: "Rejected" },
  { value: "WITHDRAWN", label: "Withdrawn" },
];

function statusNote(q: MyQuestionDTO): string | null {
  if (q.status === "REJECTED" && q.rejectionReason) return `Rejected: ${q.rejectionReason}`;
  if (q.status === "PENDING") return "Waiting on admin review before it goes live.";
  if (q.status === "CLOSED")
    return q.groupId
      ? "Voting has closed — you or the group owner can resolve it."
      : "Voting has closed — waiting on an admin to resolve it.";
  if (q.status === "RESOLVED" && q.resolution) return `Resolved ${outcomeLabel(q, q.resolution)}${q.resolutionNote ? ` — ${q.resolutionNote}` : ""}`;
  if (q.status === "DISPUTED")
    return q.groupId
      ? "A member disputed this resolution — the group owner is reviewing it."
      : "A member disputed this resolution — an admin is reviewing it.";
  if (q.status === "WITHDRAWN") return "You withdrew this question.";
  return null;
}

export function MyQuestionsPage() {
  const [questions, setQuestions] = useState<MyQuestionDTO[]>([]);
  const [filter, setFilter] = useState<QuestionStatus | "ALL">("ALL");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api
      .getMyQuestions()
      .then(setQuestions)
      .catch((err) => setError(err instanceof Error ? err.message : "Failed to load your questions"))
      .finally(() => setLoading(false));
  }, []);

  const visible = filter === "ALL" ? questions : questions.filter((q) => q.status === filter);

  return (
    <div>
      <h2>My questions</h2>
      <p className="muted-text" style={{ marginTop: -8, marginBottom: 16 }}>
        Every question you've asked, from pending review through to its final result.
      </p>

      <div className="sort-tabs" style={{ marginBottom: 16, flexWrap: "wrap" }}>
        {STATUS_FILTERS.map((opt) => (
          <button
            key={opt.value}
            type="button"
            className={filter === opt.value ? "is-active" : ""}
            onClick={() => setFilter(opt.value)}
          >
            {opt.label}
          </button>
        ))}
      </div>

      {loading && <p className="muted-text">Loading…</p>}
      {error && <p className="error-text">{error}</p>}
      {!loading && !error && visible.length === 0 && (
        <p className="muted-text">
          {questions.length === 0 ? (
            <>
              You haven't asked any questions yet. <Link to="/new">Ask your first one →</Link>
            </>
          ) : (
            "No questions in this status."
          )}
        </p>
      )}

      <div className="question-list">
        {visible.map((q) => {
          const note = statusNote(q);
          return (
            <Link key={q.id} to={`/questions/${q.id}`} className="card question-card__title-link" style={{ display: "block" }}>
              <div className="question-card__topline">
                <span className="status-pill">{q.status}</span>
                <CategoryTag category={q.category} />
                <span className="muted-text">{formatTimeAgo(q.createdAt)}</span>
              </div>
              <p className="question-card__title" style={{ marginBottom: 8 }}>
                {q.title}
              </p>
              <div className="question-card__row" style={{ marginTop: 0 }}>
                {!q.aggregate.splitHidden && <YesNoBadges yesWeightedPct={q.aggregate.yesWeightedPct} outcomes={q} />}
                <span className="muted-text">
                  {q.aggregate.totalVotes} vote{q.aggregate.totalVotes === 1 ? "" : "s"} · 💬 {q.commentCount} ·{" "}
                  {formatCloses(q.closesAt)}
                </span>
              </div>
              {note && (
                <p className="muted-text" style={{ marginTop: 8, marginBottom: 0 }}>
                  {note}
                </p>
              )}
            </Link>
          );
        })}
      </div>
    </div>
  );
}
