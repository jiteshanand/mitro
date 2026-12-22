import { useCallback, useEffect, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import {
  initialsOf,
  type CastVoteInput,
  type CircleChallengeDTO,
  type GroupDetailDTO,
  type GroupSummaryDTO,
  type QuestionSummaryDTO,
  type Resolution,
  type StandingDTO,
} from "@mitro/shared";
import { api } from "../lib/api.js";
import { getGroupShareUrl, warmShareCard } from "../lib/apiBase.js";
import { useAuth } from "../lib/AuthContext.js";
import { CIRCLE_STARTERS, starterHref } from "../lib/circleStarters.js";
import { FeedCard } from "../components/feed/FeedCard.js";
import { AvatarStack } from "../components/feed/AvatarStack.js";
import { DisputeQueue } from "../components/DisputeQueue.js";
import { CircleInvitePanel, CircleInviteSheet } from "../components/CircleInvite.js";
import { CircleChallenge, buildStandingsShare } from "../components/CircleChallenge.js";
import { ShareMenu } from "../components/ShareMenu.js";
import { CircleChecklist, STANDINGS_VIEWED_KEY } from "../components/CircleChecklist.js";
import { FlashRooms, isLiveFlashRoom } from "../components/feed/FlashRooms.js";
import { ReportModal } from "../components/ReportModal.js";

type Tab = "questions" | "standings" | "members" | "disputes";
type Board = "week" | "all" | "flash";

const BOARDS: { id: Board; label: string; note: string }[] = [
  { id: "week", label: "This week", note: "Mitro points from questions resolved this week (Monday to Sunday, IST)" },
  { id: "all", label: "All time", note: "Mitro points from all of this circle's resolved questions" },
  { id: "flash", label: "Flash rounds", note: "Mitro points from this circle's resolved flash rooms only" },
];

const pts = (n: number) => `${n > 0 ? "+" : ""}${n} pts`;

export function GroupDetailPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { user } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const showInvite = searchParams.get("invite") === "1";
  const closeInvite = useCallback(() => setSearchParams({}, { replace: true }), [setSearchParams]);
  const [group, setGroup] = useState<GroupDetailDTO | null>(null);
  const [circles, setCircles] = useState<GroupSummaryDTO[]>([]);
  const [questions, setQuestions] = useState<QuestionSummaryDTO[] | null>(null);
  const [standings, setStandings] = useState<StandingDTO[] | null>(null);
  const [flashStandings, setFlashStandings] = useState<StandingDTO[] | null>(null);
  const [reportingCircle, setReportingCircle] = useState(false);
  const [challenge, setChallenge] = useState<CircleChallengeDTO | null>(null);
  const [board, setBoard] = useState<Board>("week");
  const [tab, setTab] = useState<Tab>("questions");
  const [standingsViewed, setStandingsViewed] = useState(() => {
    try {
      return id ? localStorage.getItem(STANDINGS_VIEWED_KEY(id)) === "1" : false;
    } catch {
      return false;
    }
  });
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    if (!id) return;
    api
      .getGroup(id)
      .then(setGroup)
      .catch((err) => setError(err instanceof Error ? err.message : "Couldn't load this circle"));
    api.getGroupQuestions(id).then(setQuestions).catch(() => setQuestions([]));
    api.getCircleStandings(id).then(setStandings).catch(() => setStandings([]));
    api.getCircleChallenge(id).then(setChallenge).catch(() => setChallenge(null));
  }, [id]);

  useEffect(() => {
    setGroup(null);
    setQuestions(null);
    setStandings(null);
    setFlashStandings(null);
    setChallenge(null);
    setBoard("week");
    setError(null);
    setTab("questions");
    try {
      setStandingsViewed(id ? localStorage.getItem(STANDINGS_VIEWED_KEY(id)) === "1" : false);
    } catch {
      setStandingsViewed(false);
    }
    load();
  }, [id, load]);

  useEffect(() => {
    api.getMyGroups().then(setCircles).catch(() => {});
  }, [id]);

  // Pre-warm the invite share card image as soon as the circle loads so opening Invite is instant.
  useEffect(() => {
    if (group?.inviteCode) warmShareCard(getGroupShareUrl(group.inviteCode, user?.referralCode));
  }, [group?.inviteCode, user?.referralCode]);

  const loadDisputes = useCallback(() => api.listGroupDisputes(id!), [id]);
  const upholdDispute = useCallback(
    (disputeId: string, resolution: Resolution, sourceUrl?: string, note?: string) =>
      api.upholdGroupDispute(id!, disputeId, resolution, sourceUrl, note),
    [id],
  );
  const dismissDispute = useCallback((disputeId: string) => api.dismissGroupDispute(id!, disputeId), [id]);

  const patch = (questionId: string, change: Partial<QuestionSummaryDTO>) =>
    setQuestions((prev) => prev?.map((q) => (q.id === questionId ? { ...q, ...change } : q)) ?? prev);

  const vote = async (questionId: string, input: CastVoteInput) => {
    const { aggregate, myVote, commentCount } = await api.castVote(questionId, input);
    patch(questionId, { aggregate, myVote, commentCount });
  };

  if (error) {
    return (
      <div className="circle">
        <p className="error-text">{error}</p>
        <Link to="/groups">← Your circles</Link>
      </div>
    );
  }
  if (!group) return <p className="muted-text">Loading…</p>;

  const liveFlash = (questions ?? []).filter((q) => isLiveFlashRoom(q));
  const open = (questions ?? []).filter((q) => q.status === "OPEN" && !liveFlash.includes(q));
  const past = (questions ?? []).filter((q) => q.status !== "OPEN");
  const weekLeader = challenge?.standings[0];
  const leader = weekLeader && weekLeader.points > 0 ? weekLeader : standings?.[0];
  const leadsThisWeek = leader === weekLeader;
  const boardRows = board === "week" ? (challenge?.standings ?? null) : board === "flash" ? flashStandings : standings;

  const pickBoard = (b: Board) => {
    setBoard(b);
    if (b === "flash" && flashStandings === null) api.getCircleStandings(group.id, "flash").then(setFlashStandings).catch(() => setFlashStandings([]));
  };
  const openTab = (next: Tab) => {
    setTab(next);
    if (next === "standings" && id) {
      setStandingsViewed(true);
      try {
        localStorage.setItem(STANDINGS_VIEWED_KEY(id), "1");
      } catch {
        // Ignore storage errors.
      }
    }
  };
  const seeWeekTable = () => {
    pickBoard("week");
    openTab("standings");
  };

  return (
    <div className="circle">
      <nav className="circle__switch" aria-label="Your circles">
        {circles.map((c) => (
          <Link key={c.id} to={`/groups/${c.id}`} className={c.id === group.id ? "is-active" : ""} aria-current={c.id === group.id ? "page" : undefined}>
            🔒 {c.name} <span className="num">{c.openQuestionCount}</span>
          </Link>
        ))}
        <Link to="/groups#join" className="circle__switch-alt">
          Join with code
        </Link>
        <Link to="/groups#create" className="circle__switch-new">
          + New circle
        </Link>
      </nav>

      <section className="card chead">
        <div className="chead__top">
          <div className="chead__id">
            <span className="chead__icon" aria-hidden="true">
              🔒
            </span>
            <div>
              <h1>{group.name}</h1>
              <p>
                Private circle · <span className="num">{group.memberCount}</span> member{group.memberCount === 1 ? "" : "s"}
                {leader && leader.points > 0 && (
                  <>
                    {" "}
                    ·{" "}
                    <span className="chead__leader">
                      👑 {leader.userId === user?.id ? "You lead" : `${leader.displayName} leads`}
                      {leadsThisWeek ? " this week" : ""} with {pts(leader.points)}
                    </span>
                  </>
                )}
              </p>
            </div>
          </div>
          <div className="chead__actions">
            <AvatarStack initials={group.members.map((m) => initialsOf(m.displayName))} total={group.memberCount} members />
            <button type="button" className="btn btn--ghost" onClick={() => setSearchParams({ invite: "1" }, { replace: true })}>
              Invite
            </button>
            <Link className="btn btn--ghost" to={`/new?groupId=${group.id}&flash=1`} title="A 1–3 hour call for something happening right now">
              ⚡ Flash round
            </Link>
            <Link className="btn" to={`/new?groupId=${group.id}`}>
              + Ask in this circle
            </Link>
            {!group.isOwner && (
              <button type="button" className="btn btn--ghost" onClick={() => setReportingCircle(true)}>
                Report
              </button>
            )}
          </div>
        </div>
        {reportingCircle && (
          <ReportModal
            targetType="GROUP"
            targetId={group.id}
            targetLabel={`circle "${group.name}"`}
            onClose={() => setReportingCircle(false)}
          />
        )}

        <div className="chead__tabs" role="tablist" aria-label="Circle sections">
          {(
            [
              ["questions", `Questions (${questions?.length ?? 0})`],
              ["standings", "Standings"],
              ["members", `Members & invite (${group.memberCount})`],
              ...(group.isOwner ? [["disputes", "Disputes"]] : []),
            ] as [Tab, string][]
          ).map(([key, label]) => (
            <button key={key} type="button" role="tab" aria-selected={tab === key} className={tab === key ? "is-active" : ""} onClick={() => openTab(key)}>
              {label}
            </button>
          ))}
        </div>
      </section>

      {tab === "questions" &&
        (questions === null ? (
          <p className="muted-text">Loading…</p>
        ) : (
          <div className="circle__questions">
            <CircleChecklist
              key={group.id}
              group={group}
              questions={questions}
              challenge={challenge}
              standingsViewed={standingsViewed}
              onInvite={() => setSearchParams({ invite: "1" })}
              onViewStandings={seeWeekTable}
            />
            {questions.length === 0 ? (
              <section className="card cstart">
                <h2>Start the first prediction in {group.name}</h2>
                <p>Circle questions skip the public review queue and go live for your circle straight away. Pick a starter or write your own.</p>
                <div className="cstart__grid">
                  {CIRCLE_STARTERS.map((s) => (
                    <Link key={s.label} to={starterHref(group.id, s)} className="cstart__idea">
                      <span className="cstart__label">
                        {s.label}
                        {s.votes !== "open" && <span className="hidden-votes">{s.votes === "never" ? "Secret" : "Hidden till close"}</span>}
                      </span>
                      <strong>“{s.title}”</strong>
                      <small>{s.hint}</small>
                    </Link>
                  ))}
                </div>
              </section>
            ) : (
              <>
                {challenge && (
                  <CircleChallenge
                    challenge={challenge}
                    groupId={group.id}
                    meId={user?.id}
                    openCount={open.length + liveFlash.length}
                    closingSoonCount={open.filter((q) => new Date(q.closesAt).getTime() - Date.now() <= 6 * 3600_000).length}
                    recentlyResolvedCount={past.filter((q) => q.status === "RESOLVED" && q.resolvedAt && Date.now() - new Date(q.resolvedAt).getTime() <= 24 * 3600_000).length}
                    onSeeAll={seeWeekTable}
                  />
                )}
                {liveFlash.length > 0 && (
                  <FlashRooms
                    questions={liveFlash}
                    loggedIn={Boolean(user)}
                    onVote={vote}
                    heading={`Live in ${group.name}`}
                    sub="Quick calls that close within hours"
                    newHref={`/new?groupId=${group.id}&flash=1`}
                  />
                )}
                <div className="cquick">
                  <span>Quick starts:</span>
                  {CIRCLE_STARTERS.slice(0, 4).map((s) => (
                    <Link key={s.label} to={starterHref(group.id, s)} title={s.title}>
                      {s.label}
                      {s.votes !== "open" && <span className="hidden-votes" aria-label="hidden votes" />}
                    </Link>
                  ))}
                </div>
                {open.length > 0 && (
                  <div className="fgrid fgrid--2">
                    {open.map((q) => (
                      <FeedCard key={q.id} question={q} loggedIn={Boolean(user)} onVote={(input) => vote(q.id, input)} onPatch={(change) => patch(q.id, change)} />
                    ))}
                  </div>
                )}
                {past.length > 0 && (
                  <>
                    <h2 className="circle__sub">Closed &amp; resolved</h2>
                    <div className="fgrid fgrid--2">
                      {past.map((q) => (
                        <FeedCard key={q.id} question={q} loggedIn={Boolean(user)} onVote={(input) => vote(q.id, input)} onPatch={(change) => patch(q.id, change)} />
                      ))}
                    </div>
                  </>
                )}
              </>
            )}
          </div>
        ))}

      {tab === "standings" && (() => {
        const standingsShare = buildStandingsShare(challenge, group.id);
        return (
        <section className="card cstand">
          <div className="cstand__head">
            <div className="cstand__head-row">
              <h2>{group.name} standings</h2>
              {challenge?.shareToken && (
                <ShareMenu
                  url={standingsShare.url}
                  title="Weekly circle standings on Mitro"
                  summary={standingsShare.summary}
                  whatsappText={standingsShare.whatsappText}
                  label="Share table"
                  note="Shares an aggregates-only link — never reveals names or lets strangers join your circle."
                  pill
                />
              )}
            </div>
            <span>{BOARDS.find((b) => b.id === board)!.note}</span>
          </div>
          <div className="cstand__boards" role="tablist" aria-label="Standings period">
            {BOARDS.map((b) => (
              <button key={b.id} type="button" role="tab" aria-selected={board === b.id} className={board === b.id ? "is-active" : ""} onClick={() => pickBoard(b.id)}>
                {b.label}
              </button>
            ))}
          </div>
          {board === "week" && challenge?.lastWeek.champion && (
            <p className="cstand__champ">
              👑 Last week's champion: <strong>{challenge.lastWeek.champion.displayName}</strong> with {pts(challenge.lastWeek.champion.points)}
            </p>
          )}
          {boardRows === null ? (
            <p className="muted-text">Loading…</p>
          ) : boardRows.length === 0 ? (
            <p className="lstand__empty">
              {board === "week"
                ? "No one's scored this week yet. The table fills in as circle questions resolve."
                : board === "flash"
                  ? "No flash rounds have resolved yet. Start one with ⚡ Flash round."
                  : "No one's ranked yet. Standings fill in once a circle question is resolved."}
            </p>
          ) : (
            <ol className="cstand__list">
              {boardRows.map((s) => (
                <li key={s.userId} className={s.userId === user?.id ? "is-me" : ""}>
                  <span className="cstand__rank num">#{s.rank}</span>
                  <span className="cstand__avatar" aria-hidden="true">
                    {initialsOf(s.displayName)}
                  </span>
                  <span className="cstand__who">
                    <strong>{s.displayName}</strong>
                    <span className="num">
                      {s.hits}/{s.resolvedCalls} right · {s.avgConfidence}% avg confidence
                    </span>
                  </span>
                  <span className={`cstand__pts num${s.points < 0 ? " is-neg" : ""}`}>{pts(s.points)}</span>
                </li>
              ))}
            </ol>
          )}
          <p className="lstand__rule">Ranked by points, then hit rate, then average confidence, then whoever called first. Only counts here, never on the public leaderboard.</p>
        </section>
        );
      })()}

      {showInvite && <CircleInviteSheet group={group} onClose={closeInvite} />}

      {tab === "members" && <MembersTab group={group} onChanged={load} onGone={() => navigate("/groups")} />}

      {tab === "disputes" && group.isOwner && (
        <section className="card">
          <p className="muted-text" style={{ marginTop: 0 }}>
            Members can dispute how a circle question was resolved. As the owner, you decide whether to change it.
          </p>
          <DisputeQueue load={loadDisputes} uphold={upholdDispute} dismiss={dismissDispute} />
        </section>
      )}
    </div>
  );
}

function MembersTab({ group, onChanged, onGone }: { group: GroupDetailDTO; onChanged: () => void; onGone: () => void }) {
  const { user } = useAuth();
  const [copied, setCopied] = useState(false);
  const [confirmRemove, setConfirmRemove] = useState<string | null>(null);
  const [reportingMember, setReportingMember] = useState<{ id: string; name: string } | null>(null);
  const [safetyNotice, setSafetyNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const copyCode = async () => {
    await navigator.clipboard.writeText(group.inviteCode);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const run = async (action: () => Promise<unknown>, after: () => void) => {
    setError(null);
    try {
      await action();
      after();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong");
    }
  };

  const regenerate = () => {
    if (window.confirm("Make a new invite link? The old link and code will stop working.")) run(() => api.regenerateInvite(group.id), onChanged);
  };
  const leave = () => {
    if (window.confirm(`Leave ${group.name}?`)) run(() => api.leaveGroup(group.id), onGone);
  };
  const remove = () => {
    if (window.confirm(`Delete ${group.name} for everyone? All its questions will be deleted too.`)) run(() => api.deleteGroup(group.id), onGone);
  };

  const members = [...group.members].sort((a, b) => (a.role === "OWNER" ? -1 : b.role === "OWNER" ? 1 : b.points - a.points));

  return (
    <div className="cmembers">
      <section className="card">
        <h2 className="cmembers__title">Members ({group.memberCount})</h2>
        {error && <p className="error-text">{error}</p>}
        {safetyNotice && <p className="muted-text" style={{ color: "var(--good)", margin: "0 0 8px" }}>✓ {safetyNotice}</p>}
        <ul className="cmembers__list">
          {members.map((m) => (
            <li key={m.userId}>
              <span className="cstand__avatar" aria-hidden="true">
                {initialsOf(m.displayName)}
              </span>
              <span className="cstand__who">
                <Link to={`/u/${m.userId}`}>{m.displayName}</Link>
                <span className="num">
                  {pts(m.points)} · {m.hits}/{m.resolvedCalls} right
                </span>
              </span>
              <span className={`cmembers__role${m.role === "OWNER" ? " is-owner" : ""}`}>{m.role === "OWNER" ? "Owner" : "Member"}</span>
              {user && m.userId !== user.id && (
                <span style={{ display: "inline-flex", gap: 4, flexWrap: "wrap" }}>
                  <button
                    type="button"
                    className="btn btn--ghost"
                    style={{ padding: "4px 8px", fontSize: 12 }}
                    onClick={() => setReportingMember({ id: m.userId, name: m.displayName })}
                  >
                    Report
                  </button>
                  <button
                    type="button"
                    className="btn btn--ghost"
                    style={{ padding: "4px 8px", fontSize: 12 }}
                    onClick={() =>
                      run(
                        () => api.muteUser(m.userId),
                        () => setSafetyNotice(`Muted ${m.displayName}. Manage at /me#blocked.`),
                      )
                    }
                  >
                    Mute
                  </button>
                  <button
                    type="button"
                    className="btn btn--ghost"
                    style={{ padding: "4px 8px", fontSize: 12 }}
                    onClick={() => {
                      if (window.confirm(`Block ${m.displayName}? Blocking is one-way and silent, removes follows both ways, and hides their name for you here.`)) {
                        run(
                          () => api.blockUser(m.userId),
                          () => {
                            setSafetyNotice(`Blocked ${m.displayName}. Manage at /me#blocked.`);
                            onChanged();
                          },
                        );
                      }
                    }}
                  >
                    Block
                  </button>
                </span>
              )}
              {group.isOwner && m.role !== "OWNER" &&
                (confirmRemove === m.userId ? (
                  <span className="cmembers__confirm">
                    <button type="button" className="btn btn--danger" onClick={() => run(() => api.removeGroupMember(group.id, m.userId), onChanged)}>
                      Remove
                    </button>
                    <button type="button" className="btn btn--ghost" onClick={() => setConfirmRemove(null)}>
                      Keep
                    </button>
                  </span>
                ) : (
                  <button type="button" className="btn btn--ghost" onClick={() => setConfirmRemove(m.userId)} aria-label={`Remove ${m.displayName}`}>
                    Remove
                  </button>
                ))}
            </li>
          ))}
        </ul>
        <div className="cmembers__danger">
          {group.isOwner ? (
            <button type="button" className="btn btn--ghost" onClick={remove}>
              Delete circle
            </button>
          ) : (
            <button type="button" className="btn btn--ghost" onClick={leave}>
              Leave circle
            </button>
          )}
        </div>
        {reportingMember && (
          <ReportModal
            targetType="USER"
            targetId={reportingMember.id}
            targetLabel={reportingMember.name}
            onClose={() => setReportingMember(null)}
          />
        )}
      </section>

      <section className="card cinvite">
        <h2 className="cmembers__title">Invite friends to {group.name}</h2>
        <p>Anyone with this link or code can join, ask questions without public review, and compete on your standings.</p>
        <CircleInvitePanel group={group} />
        <div className="cinvite__code">
          <span>
            Code: <strong className="num">{group.inviteCode}</strong>
          </span>
          <span>
            <button type="button" className="btn btn--ghost" onClick={copyCode}>
              {copied ? "Copied" : "Copy code"}
            </button>
            {group.isOwner && (
              <button type="button" className="btn btn--ghost" onClick={regenerate} title="Make a new link and code">
                New link
              </button>
            )}
          </span>
        </div>
      </section>
    </div>
  );
}
