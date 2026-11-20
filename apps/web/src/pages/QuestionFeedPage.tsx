import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import type {
  QuestionSummaryDTO,
  CastVoteInput,
  MyKarmaDTO,
  StreakDTO,
  AccuracyLeaderboardEntryDTO,
  GroupSummaryDTO,
} from "@predictor/shared";
import { api } from "../lib/api.js";
import { useAuth } from "../lib/AuthContext.js";
import { QuestionTile } from "../components/QuestionTile.js";
import { HomeHero } from "../components/HomeHero.js";
import { categoryPhotoUrl, photoFallback } from "../lib/apiBase.js";

const PREVIEW_ROWS = 2;
const PREVIEW_COLUMNS = 3;
const PREVIEW_COUNT = PREVIEW_ROWS * PREVIEW_COLUMNS;
const HOT_COUNT = 3;

const PREVIEW_SORT_OPTIONS: { value: string; label: string }[] = [
  { value: "active", label: "Trending" },
  { value: "closing", label: "Closing soon" },
  { value: "newest", label: "Newest" },
  { value: "quality", label: "Top rated" },
];

export function QuestionFeedPage() {
  const { user } = useAuth();
  const [questions, setQuestions] = useState<QuestionSummaryDTO[]>([]);
  const [featured, setFeatured] = useState<QuestionSummaryDTO | null>(null);
  const [featuredLoaded, setFeaturedLoaded] = useState(false);
  const [hot, setHot] = useState<QuestionSummaryDTO[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [previewSort, setPreviewSort] = useState("active");
  const [searchInput, setSearchInput] = useState("");
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState("");
  const [categories, setCategories] = useState<string[]>([]);

  const [karma, setKarma] = useState<MyKarmaDTO | null>(null);
  const [streak, setStreak] = useState<StreakDTO | null>(null);
  const [weeklyBoard, setWeeklyBoard] = useState<AccuracyLeaderboardEntryDTO[]>([]);
  const [myGroups, setMyGroups] = useState<GroupSummaryDTO[]>([]);
  const [groupsLoaded, setGroupsLoaded] = useState(false);

  useEffect(() => {
    // Featured slot always shows the most-active open question, independent of
    // the preview's own sort/search/category, so it doesn't flicker as those change below.
    api
      .listQuestions({ status: "OPEN", sort: "active" })
      .then((rows) => {
        setFeatured(rows[0] ?? null);
        setHot(rows.slice(1, 1 + HOT_COUNT));
      })
      .catch(() => {})
      .finally(() => setFeaturedLoaded(true));
    api.getAccuracyLeaderboard("week").then((rows) => setWeeklyBoard(rows.slice(0, 3))).catch(() => {});
    api.getCategories().then(setCategories).catch(() => {});
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => setSearch(searchInput.trim()), 300);
    return () => clearTimeout(timer);
  }, [searchInput]);

  useEffect(() => {
    if (!user) return;
    api.getMyKarma().then(setKarma).catch(() => {});
    api.getMyStreak().then(setStreak).catch(() => {});
    api
      .getMyGroups()
      .then((rows) => setMyGroups(rows.slice(0, 3)))
      .catch(() => {})
      .finally(() => setGroupsLoaded(true));
  }, [user]);

  // The homepage only ever shows a small preview (3 rows) — the full,
  // filterable catalog lives at /questions ("View all questions") so this
  // page doesn't grow to the length of the entire question list and push
  // everything below it (Your groups, the sidebar) further down. Search and
  // category still work here, they just always render against that same
  // capped preview rather than loading the whole matching set.
  useEffect(() => {
    setLoading(true);
    api
      .listQuestions({ status: "OPEN", sort: previewSort, ...(category ? { category } : {}), ...(search ? { search } : {}) })
      .then((rows) => setQuestions(rows.slice(0, PREVIEW_COUNT + 1 + HOT_COUNT)))
      .catch((err) => setError(err instanceof Error ? err.message : "Failed to load questions"))
      .finally(() => setLoading(false));
  }, [previewSort, category, search]);

  const handleVote = async (questionId: string, input: CastVoteInput) => {
    const { aggregate, myVote, commentCount } = await api.castVote(questionId, input);
    const patch = (q: QuestionSummaryDTO) => (q.id === questionId ? { ...q, aggregate, myVote, commentCount } : q);
    setQuestions((prev) => prev.map(patch));
    setHot((prev) => prev.map(patch));
    setFeatured((prev) => (prev ? patch(prev) : prev));
  };

  // The hero and the hot row already show these, so the grid skips them.
  // A search or category filter shows every match, though.
  const shownAbove = search || category ? new Set<string | undefined>() : new Set([featured?.id, ...hot.map((q) => q.id)]);
  const gridQuestions = questions.filter((q) => !shownAbove.has(q.id)).slice(0, PREVIEW_COUNT);

  // Tied to login state, not to whether the sidebar's data has finished
  // loading — the page narrows the instant you're logged in, with a loading
  // placeholder filling the reserved column until the real stats arrive,
  // rather than staying full-width and popping narrower a moment later.
  const showAside = Boolean(user);

  return (
    <div className={showAside ? "feed-layout" : "feed-layout feed-layout--full"}>
      <div className="feed-layout__main">
        <div className="home-intro">
          <h1>Predict. Discuss. Decide.</h1>
          <p>Call what happens next in India and the world, and see who gets it right.</p>
        </div>

        {featuredLoaded ? (
          <HomeHero
            question={featured}
            loggedIn={Boolean(user)}
            onVote={(input) => (featured ? handleVote(featured.id, input) : Promise.resolve())}
          />
        ) : (
          <div className="home-hero home-hero--loading" aria-hidden="true" />
        )}

        {hot.length > 0 && (
          <>
            <div className="section-head section-head--serif">
              <h2>Hot right now</h2>
            </div>
            <div className="tile-grid tile-grid--hot">
              {hot.map((q) => (
                <QuestionTile
                  key={q.id}
                  question={q}
                  loggedIn={Boolean(user)}
                  canVote={Boolean(user)}
                  ambient
                  onVote={(input) => handleVote(q.id, input)}
                />
              ))}
            </div>
          </>
        )}

        <div className="section-head section-head--serif">
          <h2>Trending in India</h2>
          <Link to="/questions" className="see-all">
            View all questions →
          </Link>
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
            value={previewSort}
            onChange={(e) => setPreviewSort(e.target.value)}
            className="controls-bar__sort"
            aria-label="Sort trending questions"
          >
            {PREVIEW_SORT_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        </div>

        <div className="feed-controls__pills">
          <button type="button" className={`cat-pill ${category === "" ? "is-active" : ""}`} onClick={() => setCategory("")}>
            All
          </button>
          {categories.map((c) => (
            <button
              key={c}
              type="button"
              className={`cat-pill cat-pill--photo ${category === c ? "is-active" : ""}`}
              onClick={() => setCategory(c)}
            >
              <img src={categoryPhotoUrl(c)} alt="" loading="lazy" onError={photoFallback(c)} />
              {c}
            </button>
          ))}
        </div>

        {loading && <p className="muted-text">Loading questions…</p>}
        {error && <p className="error-text">{error}</p>}

        {!loading && !error && gridQuestions.length === 0 && (
          <p className="muted-text">No questions match right now.</p>
        )}

        {!loading && !error && gridQuestions.length > 0 && (
          <div className="tile-grid">
            {gridQuestions.map((q) => (
              <QuestionTile
                key={q.id}
                question={q}
                loggedIn={Boolean(user)}
                canVote={Boolean(user)}
                onVote={(input) => handleVote(q.id, input)}
              />
            ))}
          </div>
        )}

        {user && groupsLoaded && (
          <>
            <div className="section-head" style={{ marginTop: 32 }}>
              <h2>Your groups</h2>
              {myGroups.length > 0 && (
                <Link to="/groups" className="see-all">
                  See all →
                </Link>
              )}
            </div>
            {myGroups.length === 0 ? (
              <p className="muted-text" style={{ marginTop: -8, marginBottom: 16 }}>
                You're not in any groups yet — create one to predict privately with your circle.
              </p>
            ) : null}
            <div className="groups-teaser">
              {myGroups.map((g) => (
                <Link key={g.id} to={`/groups/${g.id}`} className="home-group-card">
                  <div className="home-group-card__icon">🔒</div>
                  <div className="home-group-card__name">{g.name}</div>
                  <div className="home-group-card__meta">
                    {g.memberCount} member{g.memberCount === 1 ? "" : "s"}
                  </div>
                  {g.isOwner && <div className="home-group-card__activity">👑 You own this group</div>}
                </Link>
              ))}
              <Link to="/groups" className="home-group-card home-group-card--new">
                <div className="home-group-card__icon">➕</div>
                <div className="home-group-card__name">Create a group</div>
                <div className="home-group-card__meta">Predict privately with your circle</div>
              </Link>
            </div>
          </>
        )}

        {!user && (
          <div className="promo" style={{ marginTop: 32 }}>
            <div className="promo__emoji">🔒</div>
            <div>
              <h3>Predict privately with your circle</h3>
              <p>Create a private group for your family, friends, or coworkers — your own questions, your own leaderboard.</p>
            </div>
            <Link to="/register" className="btn promo__cta">
              Sign up to create a group →
            </Link>
          </div>
        )}
      </div>

      {showAside && (
        <div className="feed-layout__aside">
          {karma && streak ? (
            <div className="home-aside-card">
              <div className="home-aside__you">
                <div className="home-aside__you-avatar">{user!.displayName.charAt(0).toUpperCase()}</div>
                <div>
                  <div className="home-aside__you-name">
                    {karma.accuracy.qualifies ? `${karma.accuracy.accuracyScore.toFixed(0)}% accurate` : "New predictor"}
                  </div>
                  <div className="home-aside__you-sub">
                    🔥 {streak.currentStreak}-day streak{karma.accuracy.rank ? ` · #${karma.accuracy.rank}` : ""}
                  </div>
                </div>
              </div>
              <div className="home-aside__head">Leaderboard · this week</div>
              {weeklyBoard.length === 0 ? (
                <p className="muted-text" style={{ fontSize: 13, margin: 0 }}>
                  No one has qualified yet this week.
                </p>
              ) : (
                weeklyBoard.map((entry, i) => (
                  <div className="home-aside__lb-row" key={entry.userId}>
                    <span className="home-aside__lb-rank">{i + 1}</span>
                    <span className="home-aside__lb-avatar">{entry.displayName.slice(0, 2).toUpperCase()}</span>
                    <span className="home-aside__lb-name">{entry.displayName}</span>
                    <span className="home-aside__lb-score">{entry.accuracyScore.toFixed(0)}%</span>
                  </div>
                ))
              )}
              <Link to="/leaderboard" className="home-aside__link">
                View full leaderboard →
              </Link>
            </div>
          ) : (
            <div className="home-aside-card">
              <p className="muted-text" style={{ margin: 0, fontSize: 13 }}>
                Loading your stats…
              </p>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
