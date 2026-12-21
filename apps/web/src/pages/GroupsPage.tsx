import { useEffect, useRef, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import type { GroupSummaryDTO } from "@mitro/shared";
import { api } from "../lib/api.js";
import { CIRCLE_STARTERS, type CircleStarter } from "../lib/circleStarters.js";
import { REVEAL_KEY } from "../components/CircleChecklist.js";
import { AvatarStack } from "../components/feed/AvatarStack.js";

interface CircleTemplate {
  name: string;
  tagline: string;
  starterIndex: number;
}

const TEMPLATES: CircleTemplate[] = [
  { name: "Cricket buddies", tagline: "Match calls & weekend banter", starterIndex: 5 },
  { name: "Office crew", tagline: "Releases, launches & team bets", starterIndex: 0 },
  { name: "College gang", tagline: "Weekend plans & hot takes", starterIndex: 2 },
  { name: "Family", tagline: "Weddings, trips & daily calls", starterIndex: 3 },
  { name: "Flatmates", tagline: "Who's actually showing up", starterIndex: 2 },
];

export function GroupsPage() {
  const navigate = useNavigate();
  const { hash } = useLocation();
  const [groups, setGroups] = useState<GroupSummaryDTO[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [newName, setNewName] = useState("");
  const [selectedStarter, setSelectedStarter] = useState<CircleStarter | null>(CIRCLE_STARTERS[5]);
  const [customFirstQ, setCustomFirstQ] = useState("");
  const [weeklyReveal, setWeeklyReveal] = useState(true);
  const [creating, setCreating] = useState(false);
  const [joinCode, setJoinCode] = useState("");
  const [joining, setJoining] = useState(false);
  const [joinError, setJoinError] = useState<string | null>(null);
  const createRef = useRef<HTMLInputElement>(null);
  const joinRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    api
      .getMyGroups()
      .then(setGroups)
      .catch((err) => setError(err instanceof Error ? err.message : "Couldn't load your circles"))
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    if (hash === "#create") createRef.current?.focus();
    if (hash === "#join") joinRef.current?.focus();
  }, [hash]);

  const pickTemplate = (tpl: CircleTemplate) => {
    setNewName(tpl.name);
    setSelectedStarter(CIRCLE_STARTERS[tpl.starterIndex] ?? CIRCLE_STARTERS[0]);
    setCustomFirstQ("");
  };

  const handleCreate = async () => {
    if (!newName.trim()) return;
    setCreating(true);
    setError(null);
    try {
      const group = await api.createGroup({ name: newName.trim() });
      if (weeklyReveal) {
        try {
          localStorage.setItem(REVEAL_KEY(group.id), "1");
        } catch {
          // Ignore storage errors.
        }
      }
      const firstTitle = customFirstQ.trim() || selectedStarter?.title || "";
      if (firstTitle.length >= 10) {
        // Default close: 3 days from now so it lands inside this week's challenge.
        const closesAt = new Date(Date.now() + 3 * 24 * 60 * 60 * 1000).toISOString();
        await api
          .createQuestion({
            title: firstTitle,
            description: `First prediction in ${group.name}. Make your call before it locks!`,
            resolutionCriteria: "Resolves YES if the event happens as stated before close; NO otherwise.",
            category: selectedStarter?.category ?? "Lifestyle",
            closesAt,
            groupId: group.id,
            hiddenVotes: weeklyReveal,
            revealVotesAtClose: weeklyReveal,
          })
          .catch(() => {
            // Never block circle creation if the optional starter fails validation.
          });
      }
      navigate(`/groups/${group.id}?invite=1`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't create the circle");
      setCreating(false);
    }
  };

  const handleJoin = async () => {
    const code = joinCode.trim().split("/").pop() ?? "";
    if (!code) return;
    setJoining(true);
    setJoinError(null);
    try {
      const group = await api.joinGroup(code);
      navigate(`/groups/${group.id}`);
    } catch (err) {
      setJoinError(err instanceof Error ? err.message : "That invite link didn't work");
      setJoining(false);
    }
  };

  return (
    <div className="circles">
      <header className="circles__intro">
        <h1>Your circles</h1>
        <p>Private predictions for family, friends or coworkers. Your own questions, your own standings, nothing public.</p>
      </header>

      <div className="circles__forms">
        <form
          id="create"
          className="card circles__form"
          onSubmit={(e) => {
            e.preventDefault();
            handleCreate();
          }}
        >
          <h2>Start a circle in 30 seconds</h2>
          <p>Pick a template, name your crew, and launch with a live first question ready for WhatsApp.</p>
          <div className="circles__names" aria-label="Circle templates">
            {TEMPLATES.map((tpl) => (
              <button
                key={tpl.name}
                type="button"
                className={newName === tpl.name ? "is-on" : ""}
                onClick={() => pickTemplate(tpl)}
              >
                {tpl.name}
              </button>
            ))}
          </div>
          <div>
            <input
              ref={createRef}
              placeholder="Circle name (e.g. College gang, Sharma family)"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              maxLength={60}
              aria-label="Circle name"
            />
            <button className="btn" type="submit" disabled={creating || !newName.trim()}>
              {creating ? "Creating…" : "Create & invite"}
            </button>
          </div>
          <div className="circles__firstq">
            <label htmlFor="circle-first-q">First question (optional — goes live straight away)</label>
            <input
              id="circle-first-q"
              placeholder={selectedStarter ? selectedStarter.title : "Or write your own first question…"}
              value={customFirstQ}
              onChange={(e) => setCustomFirstQ(e.target.value)}
              maxLength={200}
            />
            <div className="circles__firstq-row">
              <label className="circles__reveal-toggle">
                <input type="checkbox" checked={weeklyReveal} onChange={(e) => setWeeklyReveal(e.target.checked)} />
                <span>Hide votes until close (weekly Sunday reveal)</span>
              </label>
              {selectedStarter && !customFirstQ && (
                <button type="button" className="circles__skip-q" onClick={() => setSelectedStarter(null)}>
                  Skip starter
                </button>
              )}
            </div>
          </div>
        </form>
        <form
          id="join"
          className="card circles__form"
          onSubmit={(e) => {
            e.preventDefault();
            handleJoin();
          }}
        >
          <h2>Join with a code</h2>
          <p>Paste the invite link or code a friend sent you.</p>
          <div>
            <input ref={joinRef} placeholder="Invite link or code" value={joinCode} onChange={(e) => setJoinCode(e.target.value)} aria-label="Invite link or code" />
            <button className="btn" type="submit" disabled={joining || !joinCode.trim()}>
              {joining ? "Joining…" : "Join"}
            </button>
          </div>
          {joinError && <p className="error-text">{joinError}</p>}
        </form>
      </div>

      {error && <p className="error-text">{error}</p>}
      {loading ? (
        <p className="muted-text">Loading your circles…</p>
      ) : (
        groups.length > 0 && (
          <div className="circle-grid">
            {groups.map((g) => (
              <Link key={g.id} to={`/groups/${g.id}`} className="circle-card">
                <div className="circle-card__top">
                  <div>
                    <span className="circle-card__name">🔒 {g.name}</span>
                    <p>{g.isOwner ? "You run this circle" : "Member"}</p>
                  </div>
                  <AvatarStack initials={g.memberInitials} total={g.memberCount} members />
                </div>
                <div className="circle-card__foot">
                  <span className="num">
                    {g.memberCount} member{g.memberCount === 1 ? "" : "s"} · {g.openQuestionCount} open
                  </span>
                  <span className="circle-card__go">Open →</span>
                </div>
              </Link>
            ))}
          </div>
        )
      )}
    </div>
  );
}
