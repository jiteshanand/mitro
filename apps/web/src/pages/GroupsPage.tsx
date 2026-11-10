import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import type { GroupSummaryDTO } from "@predictor/shared";
import { api } from "../lib/api.js";

export function GroupsPage() {
  const navigate = useNavigate();
  const [groups, setGroups] = useState<GroupSummaryDTO[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [newName, setNewName] = useState("");
  const [creating, setCreating] = useState(false);
  const [joinCode, setJoinCode] = useState("");
  const [joining, setJoining] = useState(false);
  const [joinError, setJoinError] = useState<string | null>(null);

  const load = () => {
    setLoading(true);
    api
      .getMyGroups()
      .then(setGroups)
      .catch((err) => setError(err instanceof Error ? err.message : "Failed to load groups"))
      .finally(() => setLoading(false));
  };

  useEffect(load, []);

  const handleCreate = async () => {
    if (!newName.trim()) return;
    setCreating(true);
    try {
      const group = await api.createGroup({ name: newName.trim() });
      setNewName("");
      navigate(`/groups/${group.id}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to create group");
    } finally {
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
    } finally {
      setJoining(false);
    }
  };

  return (
    <div className="feed-layout">
      <div className="feed-layout__main">
        <h1 className="hero__title" style={{ fontSize: 28 }}>
          Your groups
        </h1>
        <p className="hero__subtitle">
          Private questions just for your family, friend group, or any crew — "Will we go to Goa before end of
          2026?" stays between you.
        </p>

        <div className="card" style={{ display: "flex", flexWrap: "wrap", gap: 24 }}>
          <div style={{ flex: "1 1 260px" }}>
            <h3 style={{ marginTop: 0 }}>Create a group</h3>
            <div style={{ display: "flex", gap: 8 }}>
              <input
                placeholder="e.g. College friends"
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                maxLength={60}
              />
              <button className="btn" onClick={handleCreate} disabled={creating || !newName.trim()}>
                {creating ? "Creating…" : "Create"}
              </button>
            </div>
          </div>
          <div style={{ flex: "1 1 260px" }}>
            <h3 style={{ marginTop: 0 }}>Join with an invite link</h3>
            <div style={{ display: "flex", gap: 8 }}>
              <input
                placeholder="Paste invite link or code"
                value={joinCode}
                onChange={(e) => setJoinCode(e.target.value)}
              />
              <button className="btn" onClick={handleJoin} disabled={joining || !joinCode.trim()}>
                {joining ? "Joining…" : "Join"}
              </button>
            </div>
            {joinError && <p className="error-text">{joinError}</p>}
          </div>
        </div>

        {loading && <p className="muted-text">Loading groups…</p>}
        {error && <p className="error-text">{error}</p>}

        {!loading && !error && groups.length === 0 && (
          <p className="muted-text">You're not in any groups yet — create one above to get started.</p>
        )}

        {!loading && !error && groups.length > 0 && (
          <div className="question-list">
            {groups.map((g) => (
              <Link key={g.id} to={`/groups/${g.id}`} className="card question-card question-card--split">
                <div className="question-card__main">
                  <p className="question-card__title">{g.name}</p>
                  <span className="muted-text">
                    {g.memberCount} member{g.memberCount === 1 ? "" : "s"}
                    {g.isOwner ? " · you own this" : ""}
                  </span>
                </div>
              </Link>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
