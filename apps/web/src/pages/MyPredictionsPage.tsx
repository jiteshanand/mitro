import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import {
  outcomeLabel,
  type PredictionHistoryEntryDTO,
  type PredictionResult,
  type QuestionOutcomes,
  type VoteEventDTO,
} from "@predictor/shared";
import { api } from "../lib/api.js";
import { CategoryTag } from "../components/CategoryTag.js";
import { SharePredictionButton } from "../components/SharePredictionButton.js";
import { formatTimeAgo } from "../lib/time.js";

const RESULT_FILTERS: { value: PredictionResult | "ALL"; label: string }[] = [
  { value: "ALL", label: "All" },
  { value: "PENDING", label: "Pending" },
  { value: "CORRECT", label: "Correct" },
  { value: "INCORRECT", label: "Incorrect" },
  { value: "CANCELLED", label: "Cancelled" },
];

const SORT_OPTIONS = [
  { value: "newest", label: "Newest" },
  { value: "oldest", label: "Oldest" },
  { value: "recently-resolved", label: "Recently resolved" },
] as const;
type SortOption = (typeof SORT_OPTIONS)[number]["value"];

function resultBadge(result: PredictionResult): string {
  switch (result) {
    case "CORRECT":
      return "✅ Correct";
    case "INCORRECT":
      return "❌ Incorrect";
    case "CANCELLED":
      return "🚫 Cancelled";
    default:
      return "⏳ Pending";
  }
}

function PredictionTimeline({ questionId, outcomes }: { questionId: string; outcomes: QuestionOutcomes }) {
  const [events, setEvents] = useState<VoteEventDTO[] | null>(null);

  useEffect(() => {
    api.getVoteHistory(questionId).then(setEvents).catch(() => setEvents([]));
  }, [questionId]);

  if (events === null) return <p className="muted-text">Loading…</p>;

  return (
    <ul style={{ listStyle: "none", padding: 0, margin: "8px 0 0" }}>
      {events.map((e) => (
        <li key={e.id} style={{ padding: "4px 0", borderTop: "1px solid var(--border)" }}>
          <strong>{outcomeLabel(outcomes, e.direction)}</strong> at {e.confidence}%{" "}
          <span className="muted-text">
            — {e.type === "CREATED" ? "first prediction" : "changed mind"} · {new Date(e.createdAt).toLocaleString()}
          </span>
        </li>
      ))}
    </ul>
  );
}

export function MyPredictionsPage() {
  const [entries, setEntries] = useState<PredictionHistoryEntryDTO[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [resultFilter, setResultFilter] = useState<PredictionResult | "ALL">("ALL");
  const [categoryFilter, setCategoryFilter] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [sort, setSort] = useState<SortOption>("newest");
  const [expandedId, setExpandedId] = useState<string | null>(null);

  useEffect(() => {
    api
      .getMyPredictions()
      .then(setEntries)
      .catch((err) => setError(err instanceof Error ? err.message : "Failed to load your predictions"))
      .finally(() => setLoading(false));
  }, []);

  const categories = useMemo(() => Array.from(new Set(entries.map((e) => e.category))).sort(), [entries]);

  const visible = useMemo(() => {
    let rows = entries;
    if (resultFilter !== "ALL") rows = rows.filter((e) => e.result === resultFilter);
    if (categoryFilter) rows = rows.filter((e) => e.category === categoryFilter);
    if (from) rows = rows.filter((e) => new Date(e.firstCastAt) >= new Date(from));
    if (to) rows = rows.filter((e) => new Date(e.firstCastAt) <= new Date(`${to}T23:59:59`));

    const sorted = [...rows];
    switch (sort) {
      case "oldest":
        sorted.sort((a, b) => new Date(a.firstCastAt).getTime() - new Date(b.firstCastAt).getTime());
        break;
      case "recently-resolved":
        sorted.sort((a, b) => new Date(b.lastUpdatedAt).getTime() - new Date(a.lastUpdatedAt).getTime());
        break;
      case "newest":
      default:
        sorted.sort((a, b) => new Date(b.firstCastAt).getTime() - new Date(a.firstCastAt).getTime());
    }
    return sorted;
  }, [entries, resultFilter, categoryFilter, from, to, sort]);

  return (
    <div>
      <h2>My predictions</h2>
      <p className="muted-text" style={{ marginTop: -8, marginBottom: 16 }}>
        Every prediction you've made — your final answer before each question closed, and how it turned out.
      </p>

      <div className="sort-tabs" style={{ marginBottom: 12, flexWrap: "wrap" }}>
        {RESULT_FILTERS.map((opt) => (
          <button
            key={opt.value}
            type="button"
            className={resultFilter === opt.value ? "is-active" : ""}
            onClick={() => setResultFilter(opt.value)}
          >
            {opt.label}
          </button>
        ))}
      </div>

      <div style={{ display: "flex", gap: 12, flexWrap: "wrap", marginBottom: 16, alignItems: "center" }}>
        <select value={categoryFilter} onChange={(e) => setCategoryFilter(e.target.value)}>
          <option value="">All categories</option>
          {categories.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>
        <label className="muted-text" style={{ fontSize: 13 }}>
          From
          <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} style={{ marginLeft: 6 }} />
        </label>
        <label className="muted-text" style={{ fontSize: 13 }}>
          To
          <input type="date" value={to} onChange={(e) => setTo(e.target.value)} style={{ marginLeft: 6 }} />
        </label>
        <select value={sort} onChange={(e) => setSort(e.target.value as SortOption)}>
          {SORT_OPTIONS.map((opt) => (
            <option key={opt.value} value={opt.value}>
              Sort: {opt.label}
            </option>
          ))}
        </select>
      </div>

      {loading && <p className="muted-text">Loading…</p>}
      {error && <p className="error-text">{error}</p>}
      {!loading && !error && visible.length === 0 && (
        <p className="muted-text">
          {entries.length === 0 ? "You haven't made any predictions yet." : "No predictions match these filters."}
        </p>
      )}

      <div className="question-list">
        {visible.map((e) => (
          <div key={e.questionId} className="card">
            <div className="question-card__topline">
              <CategoryTag category={e.category} />
              {e.groupName && <span className="group-pill">🔒 {e.groupName}</span>}
              <span className="status-pill">{resultBadge(e.result)}</span>
            </div>
            <Link to={`/questions/${e.questionId}`} className="question-card__title-link">
              <p className="question-card__title">{e.title}</p>
            </Link>
            <div className="question-card__row" style={{ marginTop: 0 }}>
              <span>
                Final prediction: <strong>{outcomeLabel(e.outcomes, e.direction)}</strong> at {e.confidence}%
                {e.score !== null && (
                  <>
                    {" · "}score <strong>{Math.round(e.score)}</strong>/100
                  </>
                )}
              </span>
              <span className="muted-text">
                First predicted {formatTimeAgo(e.firstCastAt)}
                {e.changeCount > 0 && ` · changed mind ${e.changeCount} time${e.changeCount === 1 ? "" : "s"}`}
              </span>
            </div>
            {e.hotTake && <p className="my-hot-take">🔥 “{e.hotTake}”</p>}
            {!e.groupId && (
              <SharePredictionButton
                questionId={e.questionId}
                title={e.title}
                direction={e.direction}
                confidence={e.confidence}
                resolution={e.resolution}
                outcomes={e.outcomes}
                compact
              />
            )}
            {e.result !== "PENDING" && (e.resolutionNote || e.resolutionSourceUrl) && (
              <p className="muted-text" style={{ marginTop: 8, marginBottom: 0 }}>
                {e.resolutionNote}
                {e.resolutionSourceUrl && (
                  <>
                    {" "}
                    <a href={e.resolutionSourceUrl} target="_blank" rel="noreferrer">
                      Source
                    </a>
                  </>
                )}
              </p>
            )}
            <button
              type="button"
              className="btn btn--ghost"
              style={{ marginTop: 8 }}
              onClick={() => setExpandedId(expandedId === e.questionId ? null : e.questionId)}
            >
              {expandedId === e.questionId ? "Hide" : "Show"} prediction timeline
            </button>
            {expandedId === e.questionId && <PredictionTimeline questionId={e.questionId} outcomes={e.outcomes} />}
          </div>
        ))}
      </div>
    </div>
  );
}
