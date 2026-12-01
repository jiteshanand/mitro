import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import type { CastVoteInput, GroupSummaryDTO, LeagueDTO, QuestionSummaryDTO, StreakDTO } from "@predictor/shared";
import { api } from "../lib/api.js";
import { categoryPhotoUrl } from "../lib/apiBase.js";
import { useAuth } from "../lib/AuthContext.js";
import { SpotlightCard } from "../components/feed/SpotlightCard.js";
import { RapidFireDeck } from "../components/feed/RapidFireDeck.js";
import { FeedCard } from "../components/feed/FeedCard.js";
import { FlashRooms, isLiveFlashRoom } from "../components/feed/FlashRooms.js";

const RAPID_COUNT = 5;
const DEBATE_COUNT = 3;
const TRENDING_COUNT = 6;
const WEEKLY_TARGET = 3;

type SortKey = "trending" | "split" | "voted" | "closing" | "newest";

const SORTS: { value: SortKey; label: string }[] = [
  { value: "trending", label: "Trending" },
  { value: "split", label: "Spiciest 50/50" },
  { value: "voted", label: "Most voted" },
  { value: "closing", label: "Closing soon" },
  { value: "newest", label: "Newest" },
];

const reactionTotal = (q: QuestionSummaryDTO) => q.reactions.fire + q.reactions.target + q.reactions.popcorn;
const heat = (q: QuestionSummaryDTO) => q.commentCount * 4 + reactionTotal(q);
const engagement = (q: QuestionSummaryDTO) => q.aggregate.totalVotes * 3 + heat(q);
const splitGap = (q: QuestionSummaryDTO) => Math.abs(q.aggregate.yesWeightedPct - 50);
const closesAt = (q: QuestionSummaryDTO) => new Date(q.closesAt).getTime();

function sortQuestions(list: QuestionSummaryDTO[], sort: SortKey): QuestionSummaryDTO[] {
  const out = [...list];
  switch (sort) {
    case "split":
      return out.sort((a, b) => splitGap(a) - splitGap(b));
    case "voted":
      return out.sort((a, b) => b.aggregate.totalVotes - a.aggregate.totalVotes);
    case "closing":
      return out.sort((a, b) => closesAt(a) - closesAt(b));
    case "newest":
      return out.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
    default:
      return out.sort((a, b) => engagement(b) - engagement(a));
  }
}

export function QuestionFeedPage() {
  const { user } = useAuth();
  const loggedIn = Boolean(user);
  const [questions, setQuestions] = useState<QuestionSummaryDTO[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [streak, setStreak] = useState<StreakDTO | null>(null);
  const [groups, setGroups] = useState<GroupSummaryDTO[] | null>(null);
  const [leagues, setLeagues] = useState<LeagueDTO[]>([]);

  const [search, setSearch] = useState("");
  const [category, setCategory] = useState("All");
  const [sort, setSort] = useState<SortKey>("trending");

  useEffect(() => {
    api
      .listQuestions({ status: "OPEN", sort: "active" })
      .then(setQuestions)
      .catch((err) => setError(err instanceof Error ? err.message : "Failed to load questions"))
      .finally(() => setLoaded(true));
  }, [user?.id]);

  useEffect(() => {
    api.getLeagues().then(setLeagues).catch(() => setLeagues([]));
  }, []);

  useEffect(() => {
    if (!user) {
      setStreak(null);
      setGroups(null);
      return;
    }
    api.getMyStreak().then(setStreak).catch(() => {});
    api.getMyGroups().then(setGroups).catch(() => setGroups([]));
  }, [user?.id]);

  const patch = (id: string, change: Partial<QuestionSummaryDTO>) =>
    setQuestions((prev) => prev.map((q) => (q.id === id ? { ...q, ...change } : q)));

  const vote = async (id: string, input: CastVoteInput) => {
    const { aggregate, myVote, commentCount } = await api.castVote(id, input);
    patch(id, { aggregate, myVote, commentCount });
    api.getMyStreak().then(setStreak).catch(() => {});
  };

  // Flash rooms get their own strip; everything else on the page draws from `regular`.
  const flash = useMemo(() => questions.filter((q) => isLiveFlashRoom(q)), [questions]);
  const regular = useMemo(() => questions.filter((q) => !flash.includes(q)), [questions, flash]);

  const spotlight = useMemo(
    () => [...regular].sort((a, b) => b.aggregate.totalVotes - a.aggregate.totalVotes || reactionTotal(b) - reactionTotal(a))[0],
    [regular],
  );

  // Picked once per load so the deck doesn't reshuffle as the viewer votes through it.
  const [rapidIds, setRapidIds] = useState<string[]>([]);
  useEffect(() => {
    if (!loaded) return;
    const pool = regular.filter((q) => q.id !== spotlight?.id);
    const unvoted = pool.filter((q) => !q.myVote);
    const ordered = [...(unvoted.length >= 3 ? unvoted : pool)].sort(
      (a, b) => Number(Boolean(a.myVote)) - Number(Boolean(b.myVote)) || splitGap(a) - splitGap(b) || closesAt(a) - closesAt(b),
    );
    setRapidIds(ordered.slice(0, RAPID_COUNT).map((q) => q.id));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loaded, user?.id]);
  const rapid = rapidIds.map((id) => questions.find((q) => q.id === id)).filter((q): q is QuestionSummaryDTO => Boolean(q));

  const debates = useMemo(
    () =>
      regular
        .filter((q) => q.id !== spotlight?.id)
        .sort((a, b) => heat(b) - heat(a) || b.aggregate.totalVotes - a.aggregate.totalVotes)
        .slice(0, DEBATE_COUNT),
    [regular, spotlight?.id],
  );

  const categories = useMemo(() => {
    const counts = new Map<string, number>();
    for (const q of questions) counts.set(q.category, (counts.get(q.category) ?? 0) + 1);
    return ["All", ...[...counts.entries()].sort((a, b) => b[1] - a[1]).map(([c]) => c)];
  }, [questions]);

  const filtering = category !== "All" || search.trim() !== "";
  const trending = useMemo(() => {
    const shown = new Set([spotlight?.id, ...debates.map((q) => q.id), ...flash.map((q) => q.id)]);
    const needle = search.trim().toLowerCase();
    const list = questions.filter((q) => {
      if (!filtering && shown.has(q.id)) return false;
      if (category !== "All" && q.category !== category) return false;
      if (!needle) return true;
      return (
        q.title.toLowerCase().includes(needle) ||
        q.category.toLowerCase().includes(needle) ||
        (q.featuredTake?.body.toLowerCase().includes(needle) ?? false)
      );
    });
    return sortQuestions(list, sort);
  }, [questions, spotlight?.id, debates, flash, category, search, sort, filtering]);

  const weeklyCalls = streak?.weeklyCalls ?? null;
  const weeklyTarget = streak?.weeklyTarget ?? WEEKLY_TARGET;

  return (
    <div className="home">
      <section className="home__hero" aria-labelledby="home-heading">
        <div className="home__intro">
          <div>
            <h1 id="home-heading">Predict. Banter. Keep receipts.</h1>
            <p>Call what happens next across India, from cricket and cinema to politics and tech.</p>
          </div>
          <div className="home__streak">
            {loggedIn && weeklyCalls !== null && (
              <span className="num">
                🔥 {weeklyCalls >= weeklyTarget ? `${weeklyCalls} calls this week` : `${weeklyCalls}/${weeklyTarget} calls this week`}
              </span>
            )}
            {loggedIn && <Link to="/leaderboard">🏆 Leaderboard</Link>}
          </div>
        </div>

        {error && <p className="error-text">{error}</p>}

        <div className="home__top">
          {spotlight ? (
            <SpotlightCard
              question={spotlight}
              loggedIn={loggedIn}
              onVote={(input) => vote(spotlight.id, input)}
              onPatch={(change) => patch(spotlight.id, change)}
            />
          ) : (
            <div className="spot spot--loading" aria-hidden="true" />
          )}
          <RapidFireDeck
            questions={rapid}
            loggedIn={loggedIn}
            weeklyCalls={weeklyCalls}
            weeklyTarget={weeklyTarget}
            onVote={vote}
          />
        </div>
      </section>

      {loaded && (loggedIn || flash.length > 0) && <FlashRooms questions={flash} loggedIn={loggedIn} onVote={vote} />}

      {leagues.length > 0 && (
        <section aria-labelledby="leagues-heading">
          <div className="home__head">
            <div>
              <h2 id="leagues-heading">Fan Leagues</h2>
              <span>Matchday calls, live flash rooms and season-long standings</span>
            </div>
          </div>
          <div className="lcards">
            {leagues.map((l) => {
              const votes = questions.filter((q) => q.league?.id === l.id).reduce((n, q) => n + q.aggregate.totalVotes, 0);
              return (
                <Link key={l.id} to={`/leagues/${l.slug}`} className="lcard">
                  <img className="lcard__img" src={categoryPhotoUrl(l.category)} alt="" aria-hidden="true" />
                  <span className="lcard__shade" aria-hidden="true" />
                  <span className="lcard__body">
                    <span className="lcard__kicker">
                      <strong>{l.shortName}</strong>
                      <span aria-hidden="true">·</span>
                      <span className="num">
                        {l.openQuestionCount} open {l.openQuestionCount === 1 ? "prediction" : "predictions"}
                      </span>
                      {votes > 0 && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="num">
                            {votes} {votes === 1 ? "vote" : "votes"}
                          </span>
                        </>
                      )}
                    </span>
                    <span className="lcard__title">
                      {l.name}
                      {l.season ? ` ${l.season}` : ""}
                    </span>
                    {l.tagline && <span className="lcard__sub">{l.tagline}</span>}
                  </span>
                  <span className="lcard__go" aria-hidden="true">
                    →
                  </span>
                </Link>
              );
            })}
          </div>
        </section>
      )}

      {debates.length > 0 && (
        <section aria-labelledby="debates-heading">
          <div className="home__head">
            <h2 id="debates-heading">Debates heating up</h2>
            <span>Vote, react, or jump into the thread</span>
          </div>
          <div className="fgrid">
            {debates.map((q) => (
              <FeedCard
                key={q.id}
                question={q}
                loggedIn={loggedIn}
                onVote={(input) => vote(q.id, input)}
                onPatch={(change) => patch(q.id, change)}
              />
            ))}
          </div>
        </section>
      )}

      <section aria-labelledby="trending-heading" className="home__trending">
        <div className="home__head">
          <h2 id="trending-heading">Trending in India</h2>
          <span className="num">
            {trending.length} live {trending.length === 1 ? "debate" : "debates"}
          </span>
        </div>

        <div className="home__filters">
          <div className="home__search">
            <span aria-hidden="true">⌕</span>
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search cricket, Bollywood, markets, or hot takes…"
              aria-label="Search questions"
            />
          </div>
          <select value={sort} onChange={(e) => setSort(e.target.value as SortKey)} aria-label="Sort questions">
            {SORTS.map((s) => (
              <option key={s.value} value={s.value}>
                {s.label}
              </option>
            ))}
          </select>
        </div>

        <div className="home__tabs" role="tablist" aria-label="Filter by topic">
          {categories.map((c) => (
            <button
              key={c}
              type="button"
              role="tab"
              aria-selected={category === c}
              className={category === c ? "is-active" : ""}
              onClick={() => setCategory(c)}
            >
              {c}
            </button>
          ))}
        </div>

        {loaded && trending.length === 0 ? (
          <div className="home__empty">
            <p className="home__empty-title">Nothing in “{search.trim() || category}” yet</p>
            <p>Start the debate yourself and challenge your circle to call it.</p>
            <div>
              <button
                type="button"
                className="btn btn--ghost"
                onClick={() => {
                  setSearch("");
                  setCategory("All");
                }}
              >
                Reset filters
              </button>
              <Link to="/new" className="btn">
                + Ask this question
              </Link>
            </div>
          </div>
        ) : (
          <div className="fgrid">
            {trending.slice(0, TRENDING_COUNT).map((q) => (
              <FeedCard
                key={q.id}
                question={q}
                loggedIn={loggedIn}
                onVote={(input) => vote(q.id, input)}
                onPatch={(change) => patch(q.id, change)}
              />
            ))}
          </div>
        )}
        {trending.length > TRENDING_COUNT && (
          <div className="home__more">
            <Link to="/questions" className="btn btn--ghost">
              View all {trending.length} questions →
            </Link>
          </div>
        )}
      </section>

      {loggedIn ? (
        <section className="home__circles" aria-labelledby="circles-heading">
          <div className="home__head home__head--sm">
            <div>
              <h2 id="circles-heading">Your circles</h2>
              <span>Private predictions & bragging rights</span>
            </div>
            {groups && groups.length > 0 && (
              <Link to="/groups" className="home__link">
                See all →
              </Link>
            )}
          </div>
          <div className="circle-grid">
            {(groups ?? []).slice(0, 5).map((g) => (
              <Link key={g.id} to={`/groups/${g.id}`} className="circle-card">
                <div className="circle-card__top">
                  <div>
                    <span className="circle-card__name">🔒 {g.name}</span>
                    <p>{g.isOwner ? "You run this circle" : "Member"}</p>
                  </div>
                  <span aria-hidden="true">👥</span>
                </div>
                <div className="circle-card__foot">
                  <span className="num">
                    {g.memberCount} member{g.memberCount === 1 ? "" : "s"}
                  </span>
                  <span className="circle-card__go">Open →</span>
                </div>
              </Link>
            ))}
            <Link to="/groups" className="circle-card circle-card--new">
              <span className="circle-card__plus">+</span>
              <strong>Start a friend circle</strong>
              <span>Bragging rights on weekend cricket or office gossip</span>
            </Link>
          </div>
        </section>
      ) : (
        <section className="home__join">
          <div>
            <h2>Predict privately with your circle</h2>
            <p>Make a private circle for family, friends or coworkers: your own questions, your own leaderboard.</p>
          </div>
          <Link to="/register" className="btn">
            Sign up free →
          </Link>
        </section>
      )}
    </div>
  );
}
