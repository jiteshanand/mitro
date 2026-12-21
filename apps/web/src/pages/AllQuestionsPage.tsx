import { useEffect, useState, type CSSProperties } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { outcomeLabel, type QuestionSummaryDTO, type CastVoteInput } from "@mitro/shared";
import { api } from "../lib/api.js";
import { useAuth } from "../lib/AuthContext.js";
import { trackEvent } from "../lib/analytics.js";
import { StarRating } from "../components/StarRating.js";
import { ConsensusGauge } from "../components/ConsensusGauge.js";
import { CategoryTag } from "../components/CategoryTag.js";
import { InlineVoteControl } from "../components/InlineVoteControl.js";
import { OutcomeRows } from "../components/OutcomeRows.js";
import { BookmarkButton } from "../components/BookmarkButton.js";
import { QuestionTile } from "../components/QuestionTile.js";
import { colorForCategory } from "../lib/categoryColors.js";
import { formatCloses } from "../lib/time.js";

const SORT_OPTIONS: { value: string; label: string }[] = [
  { value: "quality", label: "All" },
  { value: "active", label: "Active" },
  { value: "closing", label: "Closing soon" },
  { value: "newest", label: "Newest" },
];

/** The full browsing experience — search, sort, category filters, grid/list
 * toggle, the complete result set. The homepage only ever shows a small
 * preview and links here via "View all questions" so it doesn't grow to the
 * length of the whole question catalog. */
export function AllQuestionsPage() {
  const { user } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const statusFilter: "OPEN" | "RESOLVED" = searchParams.get("status") === "RESOLVED" ? "RESOLVED" : "OPEN";
  const [questions, setQuestions] = useState<QuestionSummaryDTO[]>([]);
  const [categories, setCategories] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [searchInput, setSearchInput] = useState("");
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState("");
  const [sort, setSort] = useState("quality");
  const [view, setView] = useState<"grid" | "list">("grid");

  const setStatusTab = (next: "OPEN" | "RESOLVED") => {
    if (next === "RESOLVED" && statusFilter !== "RESOLVED") {
      trackEvent("resolved_filter_click");
    }
    const p = new URLSearchParams(searchParams);
    if (next === "RESOLVED") p.set("status", "RESOLVED");
    else p.delete("status");
    setSearchParams(p, { replace: true });
  };

  useEffect(() => {
    api.getCategories().then(setCategories).catch(() => {});
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => setSearch(searchInput.trim()), 300);
    return () => clearTimeout(timer);
  }, [searchInput]);

  useEffect(() => {
    if (!user) {
      setQuestions((prev) => prev.map((q) => (q.myVote ? { ...q, myVote: null } : q)));
    }
    setLoading(true);
    api
      .listQuestions({ status: statusFilter, sort, ...(category ? { category } : {}), ...(search ? { search } : {}) })
      .then(setQuestions)
      .catch((err) => setError(err instanceof Error ? err.message : "Failed to load questions"))
      .finally(() => setLoading(false));
  }, [statusFilter, search, category, sort, user?.id]);

  const handleVote = async (questionId: string, input: CastVoteInput) => {
    const { aggregate, myVote, commentCount } = await api.castVote(questionId, input);
    setQuestions((prev) => prev.map((q) => (q.id === questionId ? { ...q, aggregate, myVote, commentCount } : q)));
  };

  return (
    <div>
      <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: 12, marginBottom: 12 }}>
        <div>
          <h2 style={{ marginBottom: 4 }}>All questions</h2>
          <p className="muted-text" style={{ margin: 0 }}>
            {statusFilter === "RESOLVED"
              ? "Public resolved questions with outcomes and evidence."
              : "Browse and filter every open question on Mitro."}
          </p>
        </div>
        <div className="sort-tabs" role="tablist" aria-label="Question status">
          <button type="button" role="tab" aria-selected={statusFilter === "OPEN"} className={statusFilter === "OPEN" ? "is-active" : ""} onClick={() => setStatusTab("OPEN")}>
            Open
          </button>
          <button type="button" role="tab" aria-selected={statusFilter === "RESOLVED"} className={statusFilter === "RESOLVED" ? "is-active" : ""} onClick={() => setStatusTab("RESOLVED")}>
            Resolved
          </button>
        </div>
      </div>

      <div className="controls-bar">
        <div className="controls-bar__search">
          <span aria-hidden="true">🔍</span>
          <input
            type="search"
            placeholder="Search questions…"
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
          />
        </div>
        <div className="controls-bar__divider" />
        <select
          className="controls-bar__sort"
          value={sort}
          onChange={(e) => setSort(e.target.value)}
          aria-label="Sort questions"
        >
          {SORT_OPTIONS.map((opt) => (
            <option key={opt.value} value={opt.value}>
              {opt.label}
            </option>
          ))}
        </select>
        <div className="controls-bar__view-toggle">
          <button
            type="button"
            className={view === "grid" ? "is-active" : ""}
            onClick={() => setView("grid")}
            aria-label="Grid view"
            title="Grid view"
          >
            ▦
          </button>
          <button
            type="button"
            className={view === "list" ? "is-active" : ""}
            onClick={() => setView("list")}
            aria-label="List view"
            title="List view"
          >
            ☰
          </button>
        </div>
      </div>

      <div className="feed-controls__pills">
        <button type="button" className={`cat-pill ${category === "" ? "is-active" : ""}`} onClick={() => setCategory("")}>
          All
        </button>
        {categories.map((c) => (
          <button
            key={c}
            type="button"
            className={`cat-pill ${category === c ? "is-active" : ""}`}
            style={{ "--c": colorForCategory(c) } as CSSProperties}
            onClick={() => setCategory(c)}
          >
            {c}
          </button>
        ))}
      </div>

      {loading && <p className="muted-text">Loading questions…</p>}
      {error && <p className="error-text">{error}</p>}

      {!loading && !error && questions.length === 0 && (
        <p className="muted-text">No questions match — try a different filter.</p>
      )}

      {!loading && !error && questions.length > 0 && view === "grid" && (
        <div className="tile-grid">
          {questions.map((q) => (
            <QuestionTile
              key={q.id}
              question={q}
              loggedIn={Boolean(user)}
              canVote={Boolean(user) && q.status === "OPEN"}
              onVote={(input) => handleVote(q.id, input)}
            />
          ))}
        </div>
      )}

      {!loading && !error && questions.length > 0 && view === "list" && (
        <div className="question-list">
          {questions.map((q) => (
            <div key={q.id} className="card question-card question-card--split">
              <div className="question-card__main">
                <div className="question-card__topline">
                  <CategoryTag category={q.category} />
                  {user && <BookmarkButton questionId={q.id} isFollowing={q.isFollowing} />}
                </div>

                <Link to={`/questions/${q.id}`} className="question-card__title-link">
                  <p className="question-card__title">{q.title}</p>
                </Link>

                {q.status === "RESOLVED" && q.resolution && (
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
                {q.status === "RESOLVED" && q.resolutionNote && <p className="tile__evidence-note muted-text">{q.resolutionNote}</p>}

                <ConsensusGauge yesWeightedPct={q.aggregate.yesWeightedPct} outcomes={q} totalVotes={q.aggregate.totalVotes} />

                <div className="question-card__footer-stats">
                  <span className="muted-text">
                    {q.aggregate.totalVotes} called
                  </span>
                  <Link to={`/questions/${q.id}#discussion`} className="comment-count-link">
                    💬 {q.commentCount}
                  </Link>
                  <StarRating readOnly avgRating={q.quality.avgRating} count={q.quality.ratingCount} />
                  <span className="muted-text">
                    {q.status === "RESOLVED"
                      ? q.resolvedAt
                        ? `Resolved ${new Date(q.resolvedAt).toLocaleDateString("en-IN", { day: "numeric", month: "short" })}`
                        : "Resolved"
                      : formatCloses(q.closesAt)}
                  </span>
                </div>
              </div>

              <div className="question-card__divider" />

              <div className="question-card__action">
                {user && q.status === "OPEN" ? (
                  <InlineVoteControl
                    myVote={q.myVote}
                    outcomes={q}
                    yesWeightedPct={q.aggregate.yesWeightedPct}
                    onVote={(input) => handleVote(q.id, input)}
                  />
                ) : (
                  <OutcomeRows
                    outcomes={q}
                    yesWeightedPct={q.aggregate.yesWeightedPct}
                    to={!user && q.status === "OPEN" ? `/questions/${q.id}` : undefined}
                  />
                )}
                <Link to={`/questions/${q.id}`} className="view-details-link">
                  View details →
                </Link>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
