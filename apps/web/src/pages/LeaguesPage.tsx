import { useEffect, useMemo, useState } from "react";
import { Link, useParams } from "react-router-dom";
import type { CastVoteInput, LeagueDTO, LeagueDetailDTO, LeagueStandingDTO, QuestionSummaryDTO } from "@mitro/shared";
import { api } from "../lib/api.js";
import { useAuth } from "../lib/AuthContext.js";
import { trackEvent } from "../lib/analytics.js";
import { categoryPhotoUrl } from "../lib/apiBase.js";
import { FeedCard } from "../components/feed/FeedCard.js";
import { isLiveFlashRoom } from "../components/feed/FlashRooms.js";

type Filter = "all" | "flash" | "ab" | "unvoted";
type ArenaTab = "questions" | "standings";

const FILTERS: { value: Filter; label: string }[] = [
  { value: "all", label: "All calls" },
  { value: "flash", label: "Live flash" },
  { value: "ab", label: "Head-to-head" },
  { value: "unvoted", label: "Needs your vote" },
];

const STATE_LABEL: Record<LeagueDTO["state"], string> = {
  LIVE: "● Live",
  UPCOMING: "Upcoming",
  OFF_SEASON: "Past season",
  HIDDEN: "Hidden",
};

function stateBadgeClass(state: LeagueDTO["state"]): string {
  if (state === "LIVE") return "league-badge league-badge--live";
  if (state === "UPCOMING") return "league-badge league-badge--upcoming";
  return "league-badge league-badge--offseason";
}

function fmtDate(iso: string | null): string | null {
  if (!iso) return null;
  return new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
}

function StandingsTable({
  standings,
  currentUserId,
  limit,
}: {
  standings: LeagueStandingDTO[];
  currentUserId?: string;
  limit?: number;
}) {
  const rows = limit ? standings.slice(0, limit) : standings;
  return (
    <div className="lstand-table-wrap">
      <table className="lstand-table">
        <thead>
          <tr>
            <th>Rank</th>
            <th>Forecaster</th>
            <th>Resolved</th>
            <th>Hit rate</th>
            <th>Points</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((s) => {
            const hitRate = s.resolvedCalls > 0 ? Math.round((s.hits / s.resolvedCalls) * 100) : 0;
            return (
              <tr key={s.userId} className={s.userId === currentUserId ? "is-me" : ""}>
                <td className="num">#{s.rank}</td>
                <td>
                  {s.profileVisible ? (
                    <Link to={`/u/${s.username ?? s.userId}`} className="lstand__name">
                      {s.displayName}
                    </Link>
                  ) : (
                    <span className="lstand__name">{s.displayName}</span>
                  )}
                  {s.userId === currentUserId && (
                    <span className="muted-text" style={{ marginLeft: 6, fontSize: 11.5 }}>
                      (You)
                    </span>
                  )}
                </td>
                <td className="num">
                  {s.resolvedCalls}
                  {s.earlySample && (
                    <span className="league-badge league-badge--offseason" style={{ marginLeft: 6 }}>
                      Early sample
                    </span>
                  )}
                </td>
                <td className="num">
                  {hitRate}% ({s.hits}/{s.resolvedCalls})
                </td>
                <td className={`lstand__pts num${s.points < 0 ? " is-neg" : ""}`}>
                  {s.points > 0 ? "+" : ""}
                  {s.points}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

/** `/leagues` index page listing Live, Upcoming, and Past-season leagues. */
export function LeaguesIndexPage() {
  const { user } = useAuth();
  const loggedIn = Boolean(user);
  const [leagues, setLeagues] = useState<LeagueDTO[] | null>(null);
  const [busySlug, setBusySlug] = useState<string | null>(null);

  useEffect(() => {
    trackEvent("league_list_view");
    api.getLeagues().then(setLeagues).catch(() => setLeagues([]));
  }, [user?.id]);

  const toggleFollow = async (l: LeagueDTO) => {
    if (!loggedIn) return;
    setBusySlug(l.slug);
    try {
      const res = l.isFollowing ? await api.unfollowLeague(l.slug) : await api.followLeague(l.slug);
      setLeagues((prev) =>
        prev ? prev.map((item) => (item.id === l.id ? { ...item, isFollowing: res.following, followerCount: res.followerCount } : item)) : prev,
      );
      trackEvent("league_follow_click", { meta: { slug: l.slug, following: res.following } });
    } finally {
      setBusySlug(null);
    }
  };

  if (!leagues) return <p className="muted-text">Loading leagues…</p>;

  const live = leagues.filter((l) => l.state === "LIVE");
  const upcoming = leagues.filter((l) => l.state === "UPCOMING");
  const past = leagues.filter((l) => l.state === "OFF_SEASON");

  const renderCard = (l: LeagueDTO) => {
    const windowStr = [fmtDate(l.seasonStartAt), fmtDate(l.seasonEndAt)].filter(Boolean).join(" – ");
    return (
      <article key={l.id} className="lindex__card">
        <div className="lindex__cover">
          <img src={categoryPhotoUrl(l.category)} alt="" aria-hidden="true" />
          <div className="lindex__cover-overlay">
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
              <span className={stateBadgeClass(l.state)}>{STATE_LABEL[l.state]}</span>
              {l.season && <span style={{ fontSize: 12, opacity: 0.9 }}>Season {l.season}</span>}
            </div>
            <div>
              <strong style={{ fontSize: 17, display: "block" }}>{l.name}</strong>
              {windowStr && <span style={{ fontSize: 12, opacity: 0.88 }}>{windowStr}</span>}
            </div>
          </div>
        </div>
        <div className="lindex__body">
          {l.tagline && (
            <p className="muted-text" style={{ margin: 0, fontSize: 13.5 }}>
              {l.tagline}
            </p>
          )}
          <div style={{ fontSize: 13, color: "var(--text-secondary)" }} className="num">
            {l.state === "LIVE" && `${l.openQuestionCount} open call${l.openQuestionCount === 1 ? "" : "s"} · ${l.resolvedQuestionCount} resolved`}
            {l.state === "UPCOMING" && "Season not started yet · Standings open once first calls resolve"}
            {l.state === "OFF_SEASON" && `Season complete · ${l.resolvedQuestionCount} resolved call${l.resolvedQuestionCount === 1 ? "" : "s"}`}
          </div>
          <div className="lindex__actions">
            <Link to={`/leagues/${l.slug}`} className={l.state === "LIVE" ? "btn btn--primary" : "btn btn--ghost"}>
              {l.state === "LIVE" ? "Enter arena →" : l.state === "UPCOMING" ? "View preview →" : "Final standings →"}
            </Link>
            {l.state === "UPCOMING" &&
              (loggedIn ? (
                <button type="button" className="btn btn--ghost" disabled={busySlug === l.slug} onClick={() => toggleFollow(l)}>
                  {l.isFollowing ? "✓ Following" : "🔔 Notify me"}
                </button>
              ) : (
                <Link
                  to="/register"
                  className="btn btn--ghost"
                  onClick={() => trackEvent("signup_after_league", { meta: { slug: l.slug, state: l.state } })}
                >
                  Sign up for alerts
                </Link>
              ))}
          </div>
        </div>
      </article>
    );
  };

  return (
    <div className="lindex">
      <header className="lindex__head">
        <div>
          <h1>Leagues</h1>
          <p className="muted-text" style={{ margin: "4px 0 0" }}>
            Season arenas with per-league open calls and verified public standings.
          </p>
        </div>
        <Link to="/questions" className="btn btn--ghost">
          Explore all public calls →
        </Link>
      </header>

      {leagues.length === 0 ? (
        <div className="card" style={{ textAlign: "center", padding: 28 }}>
          <h2 style={{ marginTop: 0 }}>No leagues running right now</h2>
          <p className="muted-text">Explore open public predictions while the next season gets ready.</p>
          <Link to="/questions" className="btn btn--primary">
            Explore open calls →
          </Link>
        </div>
      ) : (
        <>
          {live.length > 0 && (
            <section className="lindex__section" aria-labelledby="live-leagues-heading">
              <h2 id="live-leagues-heading" className="lindex__section-title">
                <span className="league-badge league-badge--live">● Live</span>
                <span>Active arenas</span>
              </h2>
              <div className="lindex__grid">{live.map(renderCard)}</div>
            </section>
          )}

          {upcoming.length > 0 && (
            <section className="lindex__section" aria-labelledby="upcoming-leagues-heading">
              <h2 id="upcoming-leagues-heading" className="lindex__section-title">
                <span className="league-badge league-badge--upcoming">Upcoming</span>
                <span>Starting soon</span>
              </h2>
              <div className="lindex__grid">{upcoming.map(renderCard)}</div>
            </section>
          )}

          {past.length > 0 && (
            <section className="lindex__section" aria-labelledby="past-leagues-heading">
              <h2 id="past-leagues-heading" className="lindex__section-title">
                <span className="league-badge league-badge--offseason">Past season</span>
                <span>Archived final standings</span>
              </h2>
              <div className="lindex__grid">{past.map(renderCard)}</div>
            </section>
          )}
        </>
      )}
    </div>
  );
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
  const [arenaTab, setArenaTab] = useState<ArenaTab>("questions");
  const [search, setSearch] = useState("");
  const [followBusy, setFollowBusy] = useState(false);
  const [shareNote, setShareNote] = useState<string | null>(null);

  useEffect(() => {
    api.getLeagues().then(setLeagues).catch(() => {});
  }, []);

  useEffect(() => {
    setLeague(null);
    setStandings(null);
    setError(null);
    setFilter("all");
    setArenaTab("questions");
    setSearch("");
    api
      .getLeague(slug)
      .then((l) => {
        setLeague(l);
        trackEvent("league_view", { meta: { slug: l.slug, state: l.state } });
        if (l.state !== "UPCOMING") {
          api.getLeagueStandings(slug).then(setStandings).catch(() => setStandings([]));
        } else {
          setStandings([]);
        }
      })
      .catch((err) => setError(err instanceof Error ? err.message : "Couldn't load this league"));
    api.listQuestions({ status: "OPEN", league: slug, sort: "active" }).then(setQuestions).catch(() => setQuestions([]));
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

  const toggleFollow = async () => {
    if (!league || !loggedIn) return;
    setFollowBusy(true);
    try {
      const res = league.isFollowing ? await api.unfollowLeague(league.slug) : await api.followLeague(league.slug);
      setLeague({ ...league, isFollowing: res.following, followerCount: res.followerCount });
      trackEvent("league_follow_click", { meta: { slug: league.slug, following: res.following } });
    } finally {
      setFollowBusy(false);
    }
  };

  const handleShareLeague = async () => {
    if (!league) return;
    const url = `${window.location.origin}/leagues/${league.slug}`;
    // Aggregates-only share text — zero member names, zero invite codes.
    const text = `${league.name}${league.season ? ` (${league.season})` : ""} on Mitro · ${STATE_LABEL[league.state]} · ${league.openQuestionCount} open calls, ${league.resolvedQuestionCount} resolved.`;
    trackEvent("league_share_click", { meta: { slug: league.slug, state: league.state } });
    try {
      await navigator.clipboard.writeText(`${text} ${url}`);
      setShareNote("Link copied");
      setTimeout(() => setShareNote(null), 1800);
    } catch {
      window.open(`https://wa.me/?text=${encodeURIComponent(`${text} ${url}`)}`, "_blank", "noopener,noreferrer");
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
        <div className="card" style={{ maxWidth: 560, margin: "24px auto", textAlign: "center", padding: 28 }}>
          <h2 style={{ marginTop: 0 }}>League unavailable</h2>
          <p className="muted-text">{error}</p>
          <div style={{ display: "flex", gap: 8, justifyContent: "center" }}>
            <Link to="/leagues" className="btn btn--primary">
              All leagues
            </Link>
            <Link to="/" className="btn btn--ghost">
              Home
            </Link>
          </div>
        </div>
      </div>
    );
  }

  const liveFlash = questions.filter((q) => isLiveFlashRoom(q)).length;
  const liveLeagues = leagues.filter((l) => l.state === "LIVE" && l.slug !== slug);
  const seasonWindow = [fmtDate(league?.seasonStartAt ?? null), fmtDate(league?.seasonEndAt ?? null)].filter(Boolean).join(" – ");

  return (
    <div className="lpage">
      <nav className="lpage__switch" aria-label="Leagues">
        <Link to="/leagues">← All leagues</Link>
        {leagues.map((l) => (
          <Link key={l.id} to={`/leagues/${l.slug}`} className={l.slug === slug ? "is-active" : ""} aria-current={l.slug === slug ? "page" : undefined}>
            {l.shortName}
            <span className="num">{l.state === "LIVE" ? `${l.openQuestionCount} open` : STATE_LABEL[l.state]}</span>
          </Link>
        ))}
      </nav>

      {league ? (
        <section className="lhero" aria-labelledby="league-heading">
          <img className="lhero__img" src={categoryPhotoUrl(league.category)} alt="" aria-hidden="true" />
          <div className="lhero__shade" aria-hidden="true" />
          <div className="lhero__body">
            <div className="lhero__kicker">
              <span className="lhero__tag">{league.shortName}</span>
              <span className={stateBadgeClass(league.state)}>{STATE_LABEL[league.state]}</span>
              {league.season && <span>Season {league.season}</span>}
              {seasonWindow && <span>· {seasonWindow}</span>}
              {league.state === "LIVE" && liveFlash > 0 && (
                <span className="lhero__live num">● {liveFlash} live flash room{liveFlash === 1 ? "" : "s"}</span>
              )}
            </div>
            <h1 id="league-heading">{league.name}</h1>
            {league.tagline && <p>{league.tagline}</p>}
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 10 }}>
              {loggedIn ? (
                <button type="button" className="btn btn--ghost" disabled={followBusy} onClick={toggleFollow}>
                  {league.isFollowing
                    ? "✓ Following league"
                    : league.state === "UPCOMING"
                      ? "🔔 Notify me when live"
                      : "+ Follow league"}
                </button>
              ) : (
                <Link
                  to="/register"
                  className="btn btn--primary"
                  onClick={() => trackEvent("signup_after_league", { meta: { slug: league.slug, state: league.state } })}
                >
                  {league.state === "UPCOMING" ? "Sign up for launch alerts" : "Sign up to call"}
                </Link>
              )}
              <button type="button" className="btn btn--ghost" onClick={handleShareLeague}>
                {shareNote ?? "Share league"}
              </button>
            </div>
          </div>
          {league.state === "LIVE" && (
            <dl className="lhero__stats">
              <div>
                <dt>Open calls</dt>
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
          )}
        </section>
      ) : (
        <div className="lhero lhero--loading" aria-hidden="true" />
      )}

      {league?.state === "UPCOMING" ? (
        <section className="card" style={{ padding: 24, display: "flex", flexDirection: "column", gap: 12 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
            <span className="league-badge league-badge--upcoming">Upcoming</span>
            <h2 style={{ margin: 0 }}>Season hasn’t started yet</h2>
          </div>
          <p className="muted-text" style={{ margin: 0 }}>
            {seasonWindow
              ? `${league.name} runs ${seasonWindow}. `
              : `${league.name} is getting ready for the upcoming season. `}
            Expect matchday flash calls, tournament winners, and head-to-head picks once the season opens.
          </p>
          <p className="muted-text" style={{ margin: 0, fontSize: 13 }}>
            Per-league standings open automatically once the first questions resolve — no fake or placeholder rankings.
          </p>
          <div style={{ display: "flex", gap: 10, flexWrap: "wrap", marginTop: 4 }}>
            <Link to="/questions" className="btn btn--primary">
              Explore live public calls →
            </Link>
            {liveLeagues.map((l) => (
              <Link key={l.id} to={`/leagues/${l.slug}`} className="btn btn--ghost">
                Play {l.shortName} ({l.openQuestionCount} open) →
              </Link>
            ))}
          </div>
        </section>
      ) : league?.state === "OFF_SEASON" ? (
        <section className="card lstand" style={{ padding: 22 }} aria-labelledby="standings-heading">
          <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap", marginBottom: 6 }}>
            <span className="league-badge league-badge--offseason">Past season</span>
            <h2 id="standings-heading" style={{ margin: 0 }}>
              {league.shortName} {league.season ? `${league.season} ` : ""}final standings
            </h2>
          </div>
          <p className="muted-text" style={{ marginTop: 0 }}>
            This season has wrapped ({league.resolvedQuestionCount} resolved questions). Final verified aggregates below.
          </p>
          {standings && standings.length > 0 && <StandingsTable standings={standings} currentUserId={user?.id} />}
          <div style={{ marginTop: 14, display: "flex", gap: 10, flexWrap: "wrap" }}>
            <Link to="/questions" className="btn btn--primary">
              Explore live public calls →
            </Link>
            {liveLeagues.map((l) => (
              <Link key={l.id} to={`/leagues/${l.slug}`} className="btn btn--ghost">
                Play {l.shortName} →
              </Link>
            ))}
          </div>
        </section>
      ) : (
        <div className="lpage__layout">
          <section className="lpage__main" aria-label="League arena">
            <div className="home__tabs" role="tablist" aria-label="League arena sections" style={{ marginBottom: 4 }}>
              <button
                type="button"
                role="tab"
                aria-selected={arenaTab === "questions"}
                className={arenaTab === "questions" ? "is-active" : ""}
                onClick={() => setArenaTab("questions")}
              >
                Open calls ({questions.length})
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={arenaTab === "standings"}
                className={arenaTab === "standings" ? "is-active" : ""}
                onClick={() => setArenaTab("standings")}
              >
                Standings ({standings?.length ?? 0})
              </button>
            </div>

            {arenaTab === "standings" ? (
              <section className="card lstand" style={{ padding: 20 }} aria-labelledby="arena-standings-heading">
                <h2 id="arena-standings-heading" style={{ marginTop: 0 }}>
                  {league?.shortName ?? ""} arena standings
                </h2>
                {standings === null ? (
                  <p className="muted-text">Loading standings…</p>
                ) : standings.length === 0 ? (
                  <div>
                    <p className="lstand__empty" style={{ marginBottom: 12 }}>
                      No resolved calls yet — first results land when questions close.
                    </p>
                    {questions[0] ? (
                      <Link to={`/questions/${questions[0].id}`} className="btn btn--primary">
                        Make your first call →
                      </Link>
                    ) : (
                      <Link to={`/new?league=${slug}`} className="btn btn--primary">
                        + Ask in {league?.shortName ?? "this league"}
                      </Link>
                    )}
                  </div>
                ) : (
                  <StandingsTable standings={standings} currentUserId={user?.id} />
                )}
                <p className="lstand__rule">
                  Public resolved calls in {league?.name ?? "this league"} only · &lt;5 resolved calls marked Early sample · Private profiles anonymized.
                </p>
              </section>
            ) : (
              <>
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
                      {questions.length === 0 ? `No open ${league?.shortName ?? ""} questions right now` : "Nothing matches that filter"}
                    </p>
                    <p>Ask the next matchday call or browse open public questions.</p>
                    <div style={{ display: "flex", gap: 8, justifyContent: "center", flexWrap: "wrap" }}>
                      <Link to={`/new?league=${slug}`} className="btn">
                        + Ask in {league?.shortName ?? "this league"}
                      </Link>
                      <Link to="/questions" className="btn btn--ghost">
                        Browse all public calls
                      </Link>
                    </div>
                  </div>
                ) : (
                  <div className="fgrid fgrid--2">
                    {shown.map((q) => (
                      <div
                        key={q.id}
                        onClick={() => trackEvent("league_question_click", { questionId: q.id, meta: { slug } })}
                      >
                        <FeedCard question={q} loggedIn={loggedIn} onVote={(input) => vote(q.id, input)} onPatch={(change) => patch(q.id, change)} />
                      </div>
                    ))}
                  </div>
                )}
              </>
            )}
          </section>

          <aside className="lpage__rail">
            <section className="card lstand" aria-labelledby="standings-heading">
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
                <h2 id="standings-heading" style={{ margin: 0 }}>
                  {league?.shortName ?? ""} standings
                </h2>
                {standings && standings.length > 0 && arenaTab !== "standings" && (
                  <button type="button" className="btn btn--ghost" style={{ padding: "4px 10px", fontSize: 12 }} onClick={() => setArenaTab("standings")}>
                    Full table →
                  </button>
                )}
              </div>
              {standings === null ? (
                <p className="muted-text">Loading…</p>
              ) : standings.length === 0 ? (
                <div>
                  <p className="lstand__empty" style={{ marginBottom: 10 }}>
                    No resolved calls yet — first results land when questions close.
                  </p>
                  {questions[0] && (
                    <Link to={`/questions/${questions[0].id}`} className="btn btn--ghost">
                      Make your first call →
                    </Link>
                  )}
                </div>
              ) : (
                <ol className="lstand__list">
                  {standings.slice(0, 10).map((s) => {
                    const hitRate = s.resolvedCalls > 0 ? Math.round((s.hits / s.resolvedCalls) * 100) : 0;
                    return (
                      <li key={s.userId} className={s.userId === user?.id ? "is-me" : ""}>
                        <span className="lstand__rank num">#{s.rank}</span>
                        {s.profileVisible ? (
                          <Link to={`/u/${s.username ?? s.userId}`} className="lstand__name">
                            {s.displayName}
                          </Link>
                        ) : (
                          <span className="lstand__name">{s.displayName}</span>
                        )}
                        <span className="lstand__meta num">
                          {hitRate}% ({s.hits}/{s.resolvedCalls}){s.earlySample ? " · early" : ""}
                        </span>
                        <span className={`lstand__pts num${s.points < 0 ? " is-neg" : ""}`}>
                          {s.points > 0 ? "+" : ""}
                          {s.points}
                        </span>
                      </li>
                    );
                  })}
                </ol>
              )}
              <p className="lstand__rule">
                Public calls in this league only · &lt;5 resolved marked early sample.
              </p>
            </section>

            <section className="card lask">
              <h2>Start a matchday debate</h2>
              <p>A 15m–3h flash room for tonight's match, or a season-long call.</p>
              <Link to={`/new?league=${slug}`} className="btn btn--ghost">
                Ask in {league?.shortName ?? "this league"} →
              </Link>
            </section>
          </aside>
        </div>
      )}
    </div>
  );
}
