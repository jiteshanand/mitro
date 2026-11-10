import { useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import type { GroupPreviewDTO } from "@predictor/shared";
import { api } from "../lib/api.js";
import { useAuth } from "../lib/AuthContext.js";

export function JoinGroupPage() {
  const { code } = useParams<{ code: string }>();
  const navigate = useNavigate();
  const { user } = useAuth();
  const [preview, setPreview] = useState<GroupPreviewDTO | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [joining, setJoining] = useState(false);

  useEffect(() => {
    if (!code) return;
    api
      .previewInvite(code)
      .then(setPreview)
      .catch((err) => setError(err instanceof Error ? err.message : "This invite link is invalid"));
  }, [code]);

  const handleJoin = async () => {
    if (!code) return;
    setJoining(true);
    try {
      const group = await api.joinGroup(code);
      navigate(`/groups/${group.id}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to join group");
    } finally {
      setJoining(false);
    }
  };

  if (error) return <p className="error-text">{error}</p>;
  if (!preview) return <p>Loading…</p>;

  return (
    <div className="card" style={{ maxWidth: 420, margin: "40px auto", textAlign: "center" }}>
      <h2>🔒 {preview.name}</h2>
      <p className="muted-text">
        {preview.memberCount} member{preview.memberCount === 1 ? "" : "s"} · private group
      </p>
      {user ? (
        <button className="btn" onClick={handleJoin} disabled={joining}>
          {joining ? "Joining…" : "Join group"}
        </button>
      ) : (
        <>
          <p>Log in or sign up, then come back to this link to join.</p>
          <div style={{ display: "flex", gap: 8, justifyContent: "center" }}>
            <a className="btn" href="/login">
              Log in
            </a>
            <a className="btn btn--ghost" href="/register">
              Sign up
            </a>
          </div>
        </>
      )}
    </div>
  );
}
