import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import type { CastVoteInput, GroupSummaryDTO, LeagueDTO, QuestionSummaryDTO, StreakDTO } from "@mitro/shared";
import { api } from "../lib/api.js";
import { categoryPhotoUrl } from "../lib/apiBase.js";
import { useAuth } from "../lib/AuthContext.js";
import { SpotlightCard } from "../components/feed/SpotlightCard.js";
import { RapidFireDeck } from "../components/feed/RapidFireDeck.js";
import { FeedCard } from "../components/feed/FeedCard.js";
import { FlashRooms, isLiveFlashRoom } from "../components/feed/FlashRooms.js";
import { HomeCircles, useCircleSnapshots } from "../components/HomeCircles.js";

const RAPID_COUNT = 5;
const FLASH_COUNT = 3;
const DEBATE_COUNT = 6;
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
  const { user, needsOnboarding } = useAuth();
  const loggedIn = Boolean(user);
  const [questions, setQuestions] = useState<QuestionSummaryDTO[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [streak, setStreak] = useState<StreakDTO | null>(null);
  const [groups, setGroups] = useState<GroupSummaryDTO[] | null>(null);
  const [leagues, setLeagues] = useState<LeagueDTO[]>([]);
  const [rapidOpen, setRapidOpen] = useState(false);

  const [search, setSearch] = useState("");
  const [searchOpen, setSearchOpen] = useState(false);
  const [category, setCategory] = useState("All");
  const [sort, setSort] = useState<SortKey>("trending");

  useEffect(() => {
    if (!user) {
      // Clear pressed vote states & rapid-fire sheet immediately on logout.
      setQuestions((prev) => prev.map((q) => (q.myVote ? { ...q, myVote: null } : q)));
      setRapidOpen(false);
    }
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

  useEffect(() => {
    if (!rapidOpen) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setRapidOpen(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [rapidOpen]);

  const { snaps, patchQuestion: patchCircleQuestion } = useCircleSnapshots(groups);

  const patch = (id: string, change: Partial<QuestionSummaryDTO>) => {
    setQuestions((prev) => prev.map((q) => (q.id === id ? { ...q, ...change } : q)));
    patchCircleQuestion(id, change);
  };

  const vote = async (id: string, input: CastVoteInput) => {
    const { aggregate, myVote, commentCount } = await api.castVote(id, input);
    patch(id, { aggregate, myVote, commentCount });
    api.getMyStreak().then(setStreak).catch(() => {});
  };

  // Flash rooms get their own strip, the viewer's live circle rounds included; everything else draws from `regular`.
  const flash = useMemo(() => {
    const circleRooms = Object.values(snaps).flatMap((s) => s.questions.filter((q) => isLiveFlashRoom(q)));
    return [...questions.filter((q) => isLiveFlashRoom(q)), ...circleRooms].sort((a, b) => closesAt(a) - closesAt(b));
  }, [questions, snaps]);
  const regular = useMemo(() => questions.filter((q) => !isLiveFlashRoom(q)), [questions]);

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
  const rapidLeft = rapid.filter((q) => !q.myVote).length;

  const categories = useMemo(() => {
    const counts = new Map<string, number>();
    for (const q of questions) counts.set(q.category, (counts.get(q.category) ?? 0) + 1);
    return ["All", "⚡ Flash", ...[...counts.entries()].sort((a, b) => b[1] - a[1]).map(([c]) => c)];
  }, [questions]);

  const filtering = category !== "All" || search.trim() !== "";
  const debates = useMemo(() => {
    const shown = new Set([spotlight?.id, ...flash.slice(0, FLASH_COUNT).map((q) => q.id)]);
    const needle = search.trim().toLowerCase();
    const list = questions.filter((q) => {
      if (!filtering && shown.has(q.id)) return false;
      if (category === "⚡ Flash") {
        if (!isLiveFlashRoom(q)) return false;
      } else if (category !== "All" && q.category !== category) {
        return false;
      }
      if (!needle) return true;
      return (
        q.title.toLowerCase().includes(needle) ||
        q.category.toLowerCase().includes(needle) ||
        (q.featuredTake?.body.toLowerCase().includes(needle) ?? false)
      );
    });
    return sortQuestions(list, sort);
  }, [questions, spotlight?.id, flash, category, search, sort, filtering]);

  const weeklyCalls = streak?.weeklyCalls ?? null;
  const weeklyTarget = streak?.weeklyTarget ?? WEEKLY_TARGET;

  const savedOnboardingStep = (() => {
    try {
      const s = Number(localStorage.getItem("mitro.onboardingStep") || "0");
      return s >= 2 && s <= 4 ? s : 0;
    } catch {
      return 0;
    }
  })();

  return (
    <div className="home">
      {loggedIn && (needsOnboarding || savedOnboardingStep > 0) && (
        <div
          className="card"
          style={{
            display: "flex",
            flexWrap: "wrap",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 10,
            padding: "12px 16px",
          }}
        >
          <span style={{ fontSize: 13.5 }}>
            {savedOnboardingStep > 0 ? (
              <>
                <strong>Continue your setup (Step {savedOnboardingStep} of 4)</strong> — finish your starter calls, notification opt-in, and Circle invite.
              </>
            ) : (
              <>
                <strong>Finish your 30-second setup</strong> — pick your interests to personalise your feed and unlock starter calls.
              </>
            )}
          </span>
          <Link to="/welcome" className="btn btn--primary" style={{ padding: "6px 12px", fontSize: 13 }}>
            {savedOnboardingStep > 0 ? `Resume Step ${savedOnboardingStep} →` : "Resume setup →"}
          </Link>
        </div>
      )}
      <section className="home__hero" aria-labelledby="home-heading">
        <div className="home__intro">
          <div>
            <h1 id="home-heading">India’s favourite place to say “told you so”.</h1>
            <p>Call what happens next in cricket, cinema, politics and tech, then see who really knew.</p>
          </div>
          {loggedIn && weeklyCalls !== null && (
            <div
              className="home__streak"
              title={weeklyCalls >= weeklyTarget ? "Ranked this week" : `Make ${weeklyTarget} calls this week to rank`}
            >
              <span aria-hidden="true">🔥</span>
              <div>
                <span className="home__streak-bar" aria-hidden="true">
                  {Array.from({ length: weeklyTarget }, (_, i) => (
                    <i key={i} className={i < weeklyCalls ? "is-on" : ""} />
                  ))}
                </span>
                <span className="num">
                  {weeklyCalls >= weeklyTarget
                    ? `${weeklyCalls} calls · ranked this week`
                    : `${weeklyCalls} of ${weeklyTarget} calls this week`}
                </span>
              </div>
            </div>
          )}
        </div>

        {!loggedIn && (
          <div className="home__pitch">
            <p>
              <strong>Call what happens next.</strong> Pick a side on cricket, politics and markets, set your confidence, and
              every question resolves against a public source.
            </p>
            <Link to="/register" className="btn">
              Sign up free
            </Link>
          </div>
        )}

        {error && <p className="error-text">{error}</p>}
      </section>

      {loaded && (
        <FlashRooms
          questions={flash}
          loggedIn={loggedIn}
          onVote={vote}
          limit={FLASH_COUNT}
          empty="No live flash rooms right now — start a 15m–3h flash room for a live moment."
        />
      )}

      {spotlight ? (
        <SpotlightCard
          question={spotlight}
          loggedIn={loggedIn}
          onVote={(input) => vote(spotlight.id, input)}
          onPatch={(change) => patch(spotlight.id, change)}
        />
      ) : (
        !loaded && <div className="spot spot--loading" aria-hidden="true" />
      )}

      <HomeCircles groups={groups} snaps={snaps} />

      <section aria-labelledby="play-heading">
        <div className="home__head">
          <div>
            <h2 id="play-heading">More ways to play</h2>
            <span>Fan leagues and one-tap rounds</span>
          </div>
          <Link to="/leagues" className="home__more">
            All leagues →
          </Link>
        </div>
        <div className="hplay">
          {leagues
            .filter((l) => l.state === "LIVE" || l.state === "UPCOMING")
            .map((l) => (
              <Link key={l.id} to={`/leagues/${l.slug}`} className="hplay__tile">
                <img src={categoryPhotoUrl(l.category)} alt="" aria-hidden="true" />
                <span>
                  <strong style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                    <span>
                      {l.name}
                      {l.season ? ` ${l.season}` : ""}
                    </span>
                    <span className={l.state === "LIVE" ? "league-badge league-badge--live" : "league-badge league-badge--upcoming"}>
                      {l.state === "LIVE" ? "● Live" : "Upcoming"}
                    </span>
                  </strong>
                  <span className="num">
                    {l.state === "LIVE"
                      ? `${l.openQuestionCount} open ${l.openQuestionCount === 1 ? "call" : "calls"}`
                      : "Season upcoming · Get notified"}
                  </span>
                </span>
              </Link>
            ))}
          <button type="button" className="hplay__tile is-rapid" onClick={() => setRapidOpen(true)}>
            <span className="hplay__icon" aria-hidden="true">
              ⚡
            </span>
            <span>
              <strong>Rapid-fire</strong>
              <span className="num">
                {rapid.length === 0 ? "All caught up" : `${rapid.length} quick calls · ${rapid.length - rapidLeft} done`}
              </span>
            </span>
          </button>
        </div>
      </section>

      <section aria-labelledby="debates-heading" className="home__trending">
        <div className="home__head">
          <div>
            <h2 id="debates-heading">Open debates</h2>
            <span className="num">{debates.length} open</span>
          </div>
        </div>

        <div className="home__controls">
          {searchOpen ? (
            <div className="home__search">
              <span aria-hidden="true">⌕</span>
              <input
                type="search"
                autoFocus
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                onBlur={() => !search.trim() && setSearchOpen(false)}
                onKeyDown={(e) => {
                  if (e.key !== "Escape") return;
                  setSearch("");
                  setSearchOpen(false);
                }}
                placeholder="Search questions"
                aria-label="Search questions"
              />
            </div>
          ) : (
            <>
              <button type="button" className="home__search-btn" onClick={() => setSearchOpen(true)} aria-label="Search questions">
                ⌕
              </button>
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
                    {c === "All" ? "For you" : c}
                  </button>
                ))}
              </div>
            </>
          )}
          <select value={sort} onChange={(e) => setSort(e.target.value as SortKey)} aria-label="Sort questions">
            {SORTS.map((s) => (
              <option key={s.value} value={s.value}>
                {s.label}
              </option>
            ))}
          </select>
        </div>

        {loaded && debates.length === 0 ? (
          <div className="home__empty">
            <p className="home__empty-title">Nothing in “{search.trim() || category}” yet</p>
            <p>Start the debate yourself and challenge your circle to call it.</p>
            <div>
              <button
                type="button"
                className="btn btn--ghost"
                onClick={() => {
                  setSearch("");
                  setSearchOpen(false);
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
            {debates.slice(0, DEBATE_COUNT).map((q) => (
              <FeedCard
                key={q.id}
                question={q}
                loggedIn={loggedIn}
                lean
                onVote={(input) => vote(q.id, input)}
                onPatch={(change) => patch(q.id, change)}
              />
            ))}
          </div>
        )}
        {debates.length > DEBATE_COUNT && (
          <div className="home__more">
            <Link to="/questions" className="btn btn--ghost">
              View all {debates.length} questions →
            </Link>
          </div>
        )}
      </section>

      {rapidOpen && (
        <div className="csheet" role="presentation" onClick={() => setRapidOpen(false)}>
          <div className="csheet__panel card hrapid" role="dialog" aria-modal="true" aria-label="Rapid-fire calls" onClick={(e) => e.stopPropagation()}>
            <button type="button" className="csheet__close" onClick={() => setRapidOpen(false)} aria-label="Close">
              ×
            </button>
            <RapidFireDeck
              key={user?.id ?? "guest"}
              questions={rapid}
              loggedIn={loggedIn}
              weeklyCalls={weeklyCalls}
              weeklyTarget={weeklyTarget}
              onVote={vote}
            />
          </div>
        </div>
      )}
    </div>
  );
}
