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
  defaultClose: ClosePreset;
}

type ClosePreset = "24h" | "3d" | "sunday" | "custom";

const TEMPLATES: CircleTemplate[] = [
  { name: "Cricket buddies", tagline: "Match calls & weekend banter", starterIndex: 5, defaultClose: "24h" },
  { name: "Office crew", tagline: "Releases, launches & team bets", starterIndex: 0, defaultClose: "3d" },
  { name: "College gang", tagline: "Weekend plans & hot takes", starterIndex: 2, defaultClose: "sunday" },
  { name: "Family", tagline: "Weddings, trips & daily calls", starterIndex: 3, defaultClose: "3d" },
  { name: "Flatmates", tagline: "Who's actually showing up", starterIndex: 2, defaultClose: "24h" },
];

function computeCloseIso(preset: ClosePreset, customLocal: string): string {
  const now = Date.now();
  if (preset === "24h") return new Date(now + 24 * 3600_000).toISOString();
  if (preset === "3d") return new Date(now + 3 * 24 * 3600_000).toISOString();
  if (preset === "sunday") {
    // Next Sunday 22:00 IST (16:30 UTC).
    const d = new Date();
    const daysUntilSun = (7 - d.getUTCDay()) % 7 || 7;
    const target = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + daysUntilSun, 16, 30, 0));
    return target.toISOString();
  }
  const parsed = customLocal ? new Date(customLocal) : null;
  if (parsed && !Number.isNaN(parsed.getTime()) && parsed.getTime() > now + 5 * 60_000) {
    return parsed.toISOString();
  }
  return new Date(now + 3 * 24 * 3600_000).toISOString();
}

function defaultCustomLocal(): string {
  const d = new Date(Date.now() + 2 * 24 * 3600_000);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function GroupsPage() {
  const navigate = useNavigate();
  const { hash } = useLocation();
  const [groups, setGroups] = useState<GroupSummaryDTO[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [newName, setNewName] = useState("");
  const [activeTemplate, setActiveTemplate] = useState<string | null>(null);
  const [selectedStarter, setSelectedStarter] = useState<CircleStarter | null>(null);
  const [firstQuestion, setFirstQuestion] = useState("");
  const [closePreset, setClosePreset] = useState<ClosePreset>("3d");
  const [customClose, setCustomClose] = useState(defaultCustomLocal);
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
    const starter = CIRCLE_STARTERS[tpl.starterIndex] ?? CIRCLE_STARTERS[0];
    setActiveTemplate(tpl.name);
    setNewName(tpl.name);
    setSelectedStarter(starter);
    // Prefill the real editable value (not just placeholder text) so the user can tweak or clear it.
    setFirstQuestion(starter.title);
    setClosePreset(tpl.defaultClose);
  };

  const clearFirstQuestion = () => {
    setFirstQuestion("");
    setSelectedStarter(null);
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
      const firstTitle = firstQuestion.trim();
      if (firstTitle.length >= 10) {
        const closesAt = computeCloseIso(closePreset, customClose);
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
          <p>Pick a template to prefill your circle name and an editable first question — tweak or clear it anytime.</p>
          <div className="circles__names" aria-label="Circle templates">
            {TEMPLATES.map((tpl) => (
              <button
                key={tpl.name}
                type="button"
                className={activeTemplate === tpl.name ? "is-on" : ""}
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
            <div className="circles__firstq-head">
              <label htmlFor="circle-first-q">First question (optional — goes live straight away)</label>
              {firstQuestion && (
                <button type="button" className="circles__skip-q" onClick={clearFirstQuestion}>
                  Clear
                </button>
              )}
            </div>
            <input
              id="circle-first-q"
              placeholder="Pick a template above or write your own Yes/No question…"
              value={firstQuestion}
              onChange={(e) => setFirstQuestion(e.target.value)}
              maxLength={200}
            />
            {firstQuestion.trim().length > 0 && (
              <div className="circles__firstq-meta">
                <span className="circles__opts-pill">Options: Yes / No</span>
                <div className="circles__close-presets" role="group" aria-label="First question close time">
                  {(
                    [
                      ["24h", "Closes in 24h"],
                      ["3d", "3 days"],
                      ["sunday", "Sunday IST"],
                      ["custom", "Custom"],
                    ] as [ClosePreset, string][]
                  ).map(([key, label]) => (
                    <button
                      key={key}
                      type="button"
                      className={closePreset === key ? "is-on" : ""}
                      onClick={() => setClosePreset(key)}
                    >
                      {label}
                    </button>
                  ))}
                </div>
                {closePreset === "custom" && (
                  <input
                    type="datetime-local"
                    className="circles__custom-close"
                    value={customClose}
                    onChange={(e) => setCustomClose(e.target.value)}
                    aria-label="Custom close date and time"
                  />
                )}
              </div>
            )}
            <div className="circles__firstq-row">
              <label className="circles__reveal-toggle">
                <input type="checkbox" checked={weeklyReveal} onChange={(e) => setWeeklyReveal(e.target.checked)} />
                <span>Hide votes until close (weekly Sunday reveal)</span>
              </label>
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
