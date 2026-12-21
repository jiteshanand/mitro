import { useEffect, useRef, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import type { GroupPreviewDTO } from "@mitro/shared";
import { api } from "../lib/api.js";
import { useAuth } from "../lib/AuthContext.js";
import { trackEvent } from "../lib/analytics.js";
import { AvatarStack } from "../components/feed/AvatarStack.js";

export function JoinGroupPage() {
  const { code } = useParams<{ code: string }>();
  const [searchParams] = useSearchParams();
  const questionId = searchParams.get("q");
  const ref = searchParams.get("ref");
  // Set on the way back from login/sign-up, so the visitor isn't asked to tap Join twice.
  const autoJoin = searchParams.get("join") === "1";
  const navigate = useNavigate();
  const { user } = useAuth();
  const [preview, setPreview] = useState<GroupPreviewDTO | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [joining, setJoining] = useState(false);
  const autoJoined = useRef(false);

  // Never fetch or leak private circle name, members, or questions before login.
  useEffect(() => {
    if (!code || !user) return;
    api
      .previewInvite(code, questionId, ref)
      .then(setPreview)
      .catch((err) => setError(err instanceof Error ? err.message : "This invite link is invalid"));
  }, [code, questionId, ref, user]);

  const handleJoin = async () => {
    if (!code) return;
    setJoining(true);
    try {
      const group = await api.joinGroup(code);
      if (autoJoin || sessionStorage.getItem("mitro.justLoggedIn") === "1") {
        trackEvent("invite_join_after_login", { meta: { hasQuestion: Boolean(preview?.question) } });
      }
      navigate(preview?.question ? `/questions/${preview.question.id}` : `/groups/${group.id}`, { replace: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to join group");
    } finally {
      setJoining(false);
    }
  };

  useEffect(() => {
    if (autoJoin && user && preview && !autoJoined.current) {
      autoJoined.current = true;
      handleJoin();
    }
  });

  const back = new URLSearchParams(searchParams);
  back.set("join", "1");
  const returnTo = { from: { pathname: `/groups/join/${code}`, search: `?${back.toString()}` } };

  if (!user) {
    return (
      <div className="card cjoin">
        <div className="cjoin__badge">🔒 Private circle invite</div>
        <h1>You've been invited to a private circle</h1>
        <p className="muted-text">
          Private circles keep their name, members, and questions gated. Log in or sign up to join straight away.
        </p>
        <Link className="btn cjoin__cta" to="/register" state={returnTo}>
          Sign up &amp; join
        </Link>
        <p className="cjoin__login">
          Already on Mitro?{" "}
          <Link to="/login" state={returnTo}>
            Log in
          </Link>{" "}
          and you'll join straight away.
        </p>
      </div>
    );
  }

  if (error) return <p className="error-text">{error}</p>;
  if (!preview) return <p>Loading…</p>;

  return (
    <div className="card cjoin">
      <div className="cjoin__badge">🔒 Private circle</div>
      <AvatarStack initials={preview.memberInitials} total={preview.memberCount} members />
      <p className="cjoin__by">{preview.inviterName ? `${preview.inviterName} invited you to join` : "You're invited to join"}</p>
      <h1>{preview.name}</h1>
      <p className="muted-text">
        {preview.memberCount} member{preview.memberCount === 1 ? "" : "s"} · predict together, keep receipts, see who really called it
      </p>

      {preview.question && (
        <div className="join-invite__question">
          <div className="join-invite__label">They want your call on</div>
          <p className="join-invite__title">{preview.question.title}</p>
          <div className="muted-text" style={{ fontSize: 13 }}>
            {preview.question.totalVotes} call{preview.question.totalVotes === 1 ? "" : "s"} so far · join to make yours
          </div>
        </div>
      )}

      {user ? (
        <button className="btn cjoin__cta" onClick={handleJoin} disabled={joining}>
          {joining ? "Joining…" : preview.question ? "Join & make your call" : `Join ${preview.name}`}
        </button>
      ) : (
        <>
          <Link className="btn cjoin__cta" to="/register" state={returnTo}>
            Sign up & join
          </Link>
          <p className="cjoin__login">
            Already on Mitro?{" "}
            <Link to="/login" state={returnTo}>
              Log in
            </Link>{" "}
            and you'll join straight away.
          </p>
        </>
      )}
    </div>
  );
}
