import { useEffect, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import type { GroupPreviewDTO } from "@predictor/shared";
import { api } from "../lib/api.js";
import { useAuth } from "../lib/AuthContext.js";

export function JoinGroupPage() {
  const { code } = useParams<{ code: string }>();
  const [searchParams] = useSearchParams();
  const questionId = searchParams.get("q");
  const navigate = useNavigate();
  const { user } = useAuth();
  const [preview, setPreview] = useState<GroupPreviewDTO | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [joining, setJoining] = useState(false);

  useEffect(() => {
    if (!code) return;
    api
      .previewInvite(code, questionId)
      .then(setPreview)
      .catch((err) => setError(err instanceof Error ? err.message : "This invite link is invalid"));
  }, [code, questionId]);

  const handleJoin = async () => {
    if (!code) return;
    setJoining(true);
    try {
      const group = await api.joinGroup(code);
      navigate(preview?.question ? `/questions/${preview.question.id}` : `/groups/${group.id}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to join group");
    } finally {
      setJoining(false);
    }
  };

  if (error) return <p className="error-text">{error}</p>;
  if (!preview) return <p>Loading…</p>;

  // Login/register send the user back to `from` — keep the question in it.
  const returnTo = { from: { pathname: `/groups/join/${code}${questionId ? `?q=${encodeURIComponent(questionId)}` : ""}` } };

  return (
    <div className="card" style={{ maxWidth: 460, margin: "40px auto", textAlign: "center" }}>
      <p className="muted-text" style={{ margin: 0 }}>
        You're invited to
      </p>
      <h2 style={{ marginTop: 4 }}>🔒 {preview.name}</h2>
      <p className="muted-text">
        {preview.memberCount} member{preview.memberCount === 1 ? "" : "s"} · private group
      </p>

      {preview.question && (
        <div className="join-invite__question">
          <div className="join-invite__label">They want your call on</div>
          <p className="join-invite__title">{preview.question.title}</p>
          <div className="muted-text" style={{ fontSize: 13 }}>
            {preview.question.totalVotes} vote{preview.question.totalVotes === 1 ? "" : "s"} so far · join to see what the group thinks
          </div>
        </div>
      )}

      {user ? (
        <button className="btn" onClick={handleJoin} disabled={joining}>
          {joining ? "Joining…" : preview.question ? "Join group & vote" : "Join group"}
        </button>
      ) : (
        <>
          <p>Log in or sign up to join{preview.question ? " and make your call" : ""}.</p>
          <div style={{ display: "flex", gap: 8, justifyContent: "center" }}>
            <Link className="btn" to="/login" state={returnTo}>
              Log in
            </Link>
            <Link className="btn btn--ghost" to="/register" state={returnTo}>
              Sign up
            </Link>
          </div>
        </>
      )}
    </div>
  );
}
