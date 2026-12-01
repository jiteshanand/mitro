import { useCallback, useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import {
  initialsOf,
  type CastVoteInput,
  type GroupDetailDTO,
  type GroupSummaryDTO,
  type QuestionSummaryDTO,
  type Resolution,
  type StandingDTO,
} from "@predictor/shared";
import { api } from "../lib/api.js";
import { resolveApiBase, warmShareCard } from "../lib/apiBase.js";
import { useAuth } from "../lib/AuthContext.js";
import { CIRCLE_STARTERS, starterHref } from "../lib/circleStarters.js";
import { FeedCard } from "../components/feed/FeedCard.js";
import { AvatarStack } from "../components/feed/AvatarStack.js";
import { DisputeQueue } from "../components/DisputeQueue.js";

type Tab = "questions" | "standings" | "members" | "disputes";

const pts = (n: number) => `${n > 0 ? "+" : ""}${n} pts`;

export function GroupDetailPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { user } = useAuth();
  const [group, setGroup] = useState<GroupDetailDTO | null>(null);
  const [circles, setCircles] = useState<GroupSummaryDTO[]>([]);
  const [questions, setQuestions] = useState<QuestionSummaryDTO[] | null>(null);
  const [standings, setStandings] = useState<StandingDTO[] | null>(null);
  const [tab, setTab] = useState<Tab>("questions");
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    if (!id) return;
    api
      .getGroup(id)
      .then(setGroup)
      .catch((err) => setError(err instanceof Error ? err.message : "Couldn't load this circle"));
    api.getGroupQuestions(id).then(setQuestions).catch(() => setQuestions([]));
    api.getCircleStandings(id).then(setStandings).catch(() => setStandings([]));
  }, [id]);

  useEffect(() => {
    setGroup(null);
    setQuestions(null);
    setStandings(null);
    setError(null);
    setTab("questions");
    load();
  }, [load]);

  useEffect(() => {
    api.getMyGroups().then(setCircles).catch(() => {});
  }, [id]);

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

  const open = (questions ?? []).filter((q) => q.status === "OPEN");
  const past = (questions ?? []).filter((q) => q.status !== "OPEN");
  const leader = standings?.[0];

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
                    · <span className="chead__leader">{leader.userId === user?.id ? "You lead" : `${leader.displayName} leads`} with {pts(leader.points)}</span>
                  </>
                )}
              </p>
            </div>
          </div>
          <div className="chead__actions">
            <AvatarStack initials={group.members.map((m) => initialsOf(m.displayName))} total={group.memberCount} members />
            <Link className="btn" to={`/new?groupId=${group.id}`}>
              + Ask in this circle
            </Link>
          </div>
        </div>

        <div className="chead__tabs" role="tablist" aria-label="Circle sections">
          {(
            [
              ["questions", `Questions (${questions?.length ?? 0})`],
              ["standings", "Standings"],
              ["members", `Members & invite (${group.memberCount})`],
              ...(group.isOwner ? [["disputes", "Disputes"]] : []),
            ] as [Tab, string][]
          ).map(([key, label]) => (
            <button key={key} type="button" role="tab" aria-selected={tab === key} className={tab === key ? "is-active" : ""} onClick={() => setTab(key)}>
              {label}
            </button>
          ))}
        </div>
      </section>

      {tab === "questions" &&
        (questions === null ? (
          <p className="muted-text">Loading…</p>
        ) : questions.length === 0 ? (
          <section className="card cstart">
            <h2>Start the first prediction in {group.name}</h2>
            <p>Circle questions skip the public review queue and go live for your circle straight away. Pick a starter or write your own.</p>
            <div className="cstart__grid">
              {CIRCLE_STARTERS.map((s) => (
                <Link key={s.label} to={starterHref(group.id, s)} className="cstart__idea">
                  <span className="cstart__label">
                    {s.label}
                    {s.hidden && <span className="hidden-votes">Hidden</span>}
                  </span>
                  <strong>“{s.title}”</strong>
                  <small>{s.hint}</small>
                </Link>
              ))}
            </div>
          </section>
        ) : (
          <div className="circle__questions">
            <div className="cquick">
              <span>Quick starts:</span>
              {CIRCLE_STARTERS.slice(0, 4).map((s) => (
                <Link key={s.label} to={starterHref(group.id, s)} title={s.title}>
                  {s.label}
                  {s.hidden && <span className="hidden-votes" aria-label="hidden votes" />}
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
                <h2 className="circle__sub">Closed & resolved</h2>
                <div className="fgrid fgrid--2">
                  {past.map((q) => (
                    <FeedCard key={q.id} question={q} loggedIn={Boolean(user)} onVote={(input) => vote(q.id, input)} onPatch={(change) => patch(q.id, change)} />
                  ))}
                </div>
              </>
            )}
          </div>
        ))}

      {tab === "standings" && (
        <section className="card cstand">
          <div className="cstand__head">
            <h2>{group.name} standings</h2>
            <span>Mitro points from this circle's resolved questions</span>
          </div>
          {standings === null ? (
            <p className="muted-text">Loading…</p>
          ) : standings.length === 0 ? (
            <p className="lstand__empty">No one's ranked yet. Standings fill in once a circle question is resolved.</p>
          ) : (
            <ol className="cstand__list">
              {standings.map((s) => (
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
      )}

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
  const [copied, setCopied] = useState<"code" | "link" | null>(null);
  const [confirmRemove, setConfirmRemove] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const inviteUrl = `${window.location.origin}/groups/join/${group.inviteCode}`;
  useEffect(() => warmShareCard(`${resolveApiBase()}/share/groups/${group.inviteCode}`), [group.inviteCode]);
  const whatsapp = `https://wa.me/?text=${encodeURIComponent(
    `Join my "${group.name}" prediction circle on Mitro so we can keep receipts:\n${inviteUrl}`,
  )}`;

  const copy = async (what: "code" | "link") => {
    await navigator.clipboard.writeText(what === "code" ? group.inviteCode : inviteUrl);
    setCopied(what);
    setTimeout(() => setCopied(null), 2000);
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
      </section>

      <section className="card cinvite">
        <h2 className="cmembers__title">Invite friends to {group.name}</h2>
        <p>Anyone with this link or code can join, ask questions without public review, and compete on your standings.</p>
        <div className="cinvite__code">
          <span>
            Code: <strong className="num">{group.inviteCode}</strong>
          </span>
          <span>
            <button type="button" className="btn btn--ghost" onClick={() => copy("code")}>
              {copied === "code" ? "Copied" : "Copy code"}
            </button>
            {group.isOwner && (
              <button type="button" className="btn btn--ghost" onClick={regenerate} title="Make a new link and code">
                New link
              </button>
            )}
          </span>
        </div>
        <input className="cinvite__link num" readOnly value={inviteUrl} onFocus={(e) => e.target.select()} aria-label="Invite link" />
        <div className="cinvite__actions">
          <button type="button" className="btn" onClick={() => copy("link")}>
            {copied === "link" ? "✓ Link copied" : "Copy invite link"}
          </button>
          <a className="btn btn--whatsapp" href={whatsapp} target="_blank" rel="noopener noreferrer">
            Share on WhatsApp
          </a>
        </div>
      </section>
    </div>
  );
}
