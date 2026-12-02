import { useEffect, useRef, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import type { GroupSummaryDTO } from "@predictor/shared";
import { api } from "../lib/api.js";
import { AvatarStack } from "../components/feed/AvatarStack.js";

const NAME_IDEAS = ["Family", "College gang", "Office crew", "Cricket buddies", "Flatmates"];

export function GroupsPage() {
  const navigate = useNavigate();
  const { hash } = useLocation();
  const [groups, setGroups] = useState<GroupSummaryDTO[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [newName, setNewName] = useState("");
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

  const handleCreate = async () => {
    if (!newName.trim()) return;
    setCreating(true);
    try {
      const group = await api.createGroup({ name: newName.trim() });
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
          <h2>Start a circle</h2>
          <p>Name it after your crew, then invite them on WhatsApp in one tap.</p>
          <div>
            <input ref={createRef} placeholder="e.g. College gang, Sharma family" value={newName} onChange={(e) => setNewName(e.target.value)} maxLength={60} aria-label="Circle name" />
            <button className="btn" type="submit" disabled={creating || !newName.trim()}>
              {creating ? "Creating…" : "Create & invite"}
            </button>
          </div>
          <div className="circles__names" aria-label="Name ideas">
            {NAME_IDEAS.map((n) => (
              <button key={n} type="button" className={newName === n ? "is-on" : ""} onClick={() => setNewName(n)}>
                {n}
              </button>
            ))}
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
