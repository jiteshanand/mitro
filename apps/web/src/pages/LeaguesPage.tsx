import { useEffect, useMemo, useState } from "react";
import { Link, Navigate, useParams } from "react-router-dom";
import type { CastVoteInput, LeagueDTO, LeagueDetailDTO, LeagueStandingDTO, QuestionSummaryDTO } from "@predictor/shared";
import { api } from "../lib/api.js";
import { useAuth } from "../lib/AuthContext.js";
import { categoryPhotoUrl } from "../lib/apiBase.js";
import { FeedCard } from "../components/feed/FeedCard.js";
import { isLiveFlashRoom } from "../components/feed/FlashRooms.js";

type Filter = "all" | "flash" | "ab" | "unvoted";

const FILTERS: { value: Filter; label: string }[] = [
  { value: "all", label: "All calls" },
  { value: "flash", label: "Live flash" },
  { value: "ab", label: "Head-to-head" },
  { value: "unvoted", label: "Needs your vote" },
];

/** `/leagues` goes to the first active league. */
export function LeaguesIndexPage() {
  const [leagues, setLeagues] = useState<LeagueDTO[] | null>(null);
  useEffect(() => {
    api.getLeagues().then(setLeagues).catch(() => setLeagues([]));
  }, []);
  if (!leagues) return <p className="muted-text">Loading…</p>;
  if (leagues.length === 0) return <p className="muted-text">No leagues are running right now.</p>;
  return <Navigate to={`/leagues/${leagues[0].slug}`} replace />;
}

export function LeaguePage() {
  const { slug = "" } = useParams();
  const { user } = useAuth();
  const loggedIn = Boolean(user);
  const [leagues, setLeagues] = useState<LeagueDTO[]>([]);
  const [league, setLeague] = useState<LeagueDetailDTO | null>(null);
  const [questions, setQuestions] = useState<QuestionSummaryDTO[]>([]);
  const [standings, setStandings] = useState<LeagueStandingDTO[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<Filter>("all");
  const [search, setSearch] = useState("");

  useEffect(() => {
    api.getLeagues().then(setLeagues).catch(() => {});
  }, []);

  useEffect(() => {
    setLeague(null);
    setStandings(null);
    setError(null);
    setFilter("all");
    setSearch("");
    api
      .getLeague(slug)
      .then(setLeague)
      .catch((err) => setError(err instanceof Error ? err.message : "Couldn't load this league"));
    api.listQuestions({ status: "OPEN", league: slug, sort: "active" }).then(setQuestions).catch(() => setQuestions([]));
    api.getLeagueStandings(slug).then(setStandings).catch(() => setStandings([]));
  }, [slug, user?.id]);

  const patch = (id: string, change: Partial<QuestionSummaryDTO>) =>
    setQuestions((prev) => prev.map((q) => (q.id === id ? { ...q, ...change } : q)));

  const vote = async (id: string, input: CastVoteInput) => {
    const { aggregate, myVote, commentCount } = await api.castVote(id, input);
    const wasNew = !questions.find((q) => q.id === id)?.myVote;
    patch(id, { aggregate, myVote, commentCount });
    if (wasNew) {
      setLeague((l) => (l ? { ...l, stats: { ...l.stats, myPicks: l.stats.myPicks + 1, totalVotes: l.stats.totalVotes + 1 } } : l));
    }
  };

  const shown = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return questions
      .filter((q) => {
        if (filter === "flash" && !isLiveFlashRoom(q)) return false;
        if (filter === "ab" && q.type !== "AB") return false;
        if (filter === "unvoted" && q.myVote) return false;
        if (!needle) return true;
        return (
          q.title.toLowerCase().includes(needle) ||
          (q.matchFixture?.toLowerCase().includes(needle) ?? false) ||
          (q.optionA?.toLowerCase().includes(needle) ?? false) ||
          (q.optionB?.toLowerCase().includes(needle) ?? false)
        );
      })
      .sort((a, b) => Number(isLiveFlashRoom(b)) - Number(isLiveFlashRoom(a)));
  }, [questions, filter, search]);

  if (error) {
    return (
      <div className="lpage">
        <p className="error-text">{error}</p>
        <Link to="/">← Back to Home</Link>
      </div>
    );
  }

  const liveFlash = questions.filter((q) => isLiveFlashRoom(q)).length;

  return (
    <div className="lpage">
      {leagues.length > 1 && (
        <nav className="lpage__switch" aria-label="Leagues">
          {leagues.map((l) => (
            <Link key={l.id} to={`/leagues/${l.slug}`} className={l.slug === slug ? "is-active" : ""} aria-current={l.slug === slug ? "page" : undefined}>
              {l.shortName} Arena <span className="num">{l.openQuestionCount}</span>
            </Link>
          ))}
        </nav>
      )}

      {league ? (
        <section className="lhero" aria-labelledby="league-heading">
          <img className="lhero__img" src={categoryPhotoUrl(league.category)} alt="" aria-hidden="true" />
          <div className="lhero__shade" aria-hidden="true" />
          <div className="lhero__body">
            <div className="lhero__kicker">
              <span className="lhero__tag">{league.shortName}</span>
              {league.season && <span>Season {league.season}</span>}
              <span aria-hidden="true">·</span>
              <span className="num">
                {league.stats.activeCalls} open prediction{league.stats.activeCalls === 1 ? "" : "s"}
              </span>
              {liveFlash > 0 && <span className="lhero__live num">● {liveFlash} live flash room{liveFlash === 1 ? "" : "s"}</span>}
            </div>
            <h1 id="league-heading">{league.name} fan predictions</h1>
            {league.tagline && <p>{league.tagline}</p>}
          </div>
          <dl className="lhero__stats">
            <div>
              <dt>Active calls</dt>
              <dd className="num">{league.stats.activeCalls}</dd>
            </div>
            <div>
              <dt>Total votes</dt>
              <dd className="num">{league.stats.totalVotes}</dd>
            </div>
            {loggedIn && (
              <div>
                <dt>Your picks</dt>
                <dd className="num">{league.stats.myPicks}</dd>
              </div>
            )}
          </dl>
        </section>
      ) : (
        <div className="lhero lhero--loading" aria-hidden="true" />
      )}

      <div className="lpage__layout">
        <section className="lpage__main" aria-label="League questions">
          <div className="lpage__filters">
            <div className="home__tabs" role="tablist" aria-label="Filter league questions">
              {FILTERS.filter((f) => loggedIn || f.value !== "unvoted").map((f) => (
                <button
                  key={f.value}
                  type="button"
                  role="tab"
                  aria-selected={filter === f.value}
                  className={filter === f.value ? "is-active" : ""}
                  onClick={() => setFilter(f.value)}
                >
                  {f.label}
                </button>
              ))}
            </div>
            <div className="home__search">
              <span aria-hidden="true">⌕</span>
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={`Search ${league?.shortName ?? ""} teams, players…`}
                aria-label="Search league questions"
              />
            </div>
          </div>

          {shown.length === 0 ? (
            <div className="home__empty">
              <p className="home__empty-title">
                {questions.length === 0 ? `No open ${league?.shortName ?? ""} questions yet` : "Nothing matches that filter"}
              </p>
              <p>Ask the first one and get the debate going.</p>
              <div>
                <Link to={`/new?league=${slug}`} className="btn">
                  + Ask in {league?.shortName ?? "this league"}
                </Link>
              </div>
            </div>
          ) : (
            <div className="fgrid fgrid--2">
              {shown.map((q) => (
                <FeedCard key={q.id} question={q} loggedIn={loggedIn} onVote={(input) => vote(q.id, input)} onPatch={(change) => patch(q.id, change)} />
              ))}
            </div>
          )}
        </section>

        <aside className="lpage__rail">
          <section className="card lstand" aria-labelledby="standings-heading">
            <h2 id="standings-heading">{league?.shortName ?? ""} standings</h2>
            {standings === null ? (
              <p className="muted-text">Loading…</p>
            ) : standings.length === 0 ? (
              <p className="lstand__empty">No one's ranked yet. Standings fill in as {league?.shortName ?? "league"} questions resolve.</p>
            ) : (
              <ol className="lstand__list">
                {standings.slice(0, 10).map((s) => (
                  <li key={s.userId} className={s.userId === user?.id ? "is-me" : ""}>
                    <span className="lstand__rank num">#{s.rank}</span>
                    <Link to={`/u/${s.userId}`} className="lstand__name">
                      {s.displayName}
                    </Link>
                    <span className="lstand__meta num">
                      {s.hits}/{s.resolvedCalls} right
                    </span>
                    <span className={`lstand__pts num${s.points < 0 ? " is-neg" : ""}`}>
                      {s.points > 0 ? "+" : ""}
                      {s.points}
                    </span>
                  </li>
                ))}
              </ol>
            )}
            <p className="lstand__rule">Ranked by points, then hit rate, then average confidence, then whoever called first.</p>
          </section>

          <section className="card lask">
            <h2>Start a matchday debate</h2>
            <p>A 1–3 hour flash room for tonight's match, or a season-long call.</p>
            <Link to={`/new?league=${slug}`} className="btn btn--ghost">
              Ask in {league?.shortName ?? "this league"} →
            </Link>
          </section>
        </aside>
      </div>
    </div>
  );
}
