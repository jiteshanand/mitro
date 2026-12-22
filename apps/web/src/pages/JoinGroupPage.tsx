import { useEffect, useRef, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import type { GroupPreviewDTO } from "@mitro/shared";
import { api } from "../lib/api.js";
import { useAuth } from "../lib/AuthContext.js";
import { trackEvent } from "../lib/analytics.js";
import { clearPendingCircleInvite, savePendingCircleInvite } from "../lib/pendingCircleInvite.js";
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

  // Fetch invite preview for both guests (who hold the secret invite code) and
  // logged-in users (so we know if they're already a member or if the code is invalid).
  useEffect(() => {
    if (!code) return;
    setPreview(null);
    setError(null);
    api
      .previewInvite(code, questionId, ref)
      .then(setPreview)
      .catch((err) => setError(err instanceof Error ? err.message : "This invite link is invalid or has expired"));
  }, [code, questionId, ref, user?.id]);

  const handleJoin = async () => {
    if (!code) return;
    setJoining(true);
    try {
      const group = await api.joinGroup(code);
      clearPendingCircleInvite();
      if (autoJoin || sessionStorage.getItem("mitro.justLoggedIn") === "1") {
        trackEvent("invite_join_after_login", { meta: { hasQuestion: Boolean(preview?.question) } });
      }
      const lastResultAt = Number(sessionStorage.getItem("mitro.lastResultViewAt") ?? "0");
      if (lastResultAt > 0 && Date.now() - lastResultAt <= 30 * 60_000) {
        trackEvent("circle_join_after_result", { meta: { hasQuestion: Boolean(preview?.question) } });
      }
      navigate(preview?.question ? `/questions/${preview.question.id}` : `/groups/${group.id}`, { replace: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to join group");
    } finally {
      setJoining(false);
    }
  };

  useEffect(() => {
    if (autoJoin && user && preview && !preview.alreadyMember && !autoJoined.current) {
      autoJoined.current = true;
      handleJoin();
    }
  });

  if (error) {
    return (
      <div className="card cjoin">
        <div className="cjoin__badge">⚠️ Invalid invite</div>
        <h1>This invite link didn't work</h1>
        <p className="muted-text">
          {error}. Ask a circle member for a fresh invite link or check that you copied the full URL.
        </p>
        <Link className="btn cjoin__cta" to={user ? "/groups" : "/"}>
          {user ? "Go to your circles" : "Explore Mitro"}
        </Link>
      </div>
    );
  }

  if (!preview) return <p className="muted-text">Loading invite…</p>;

  const back = new URLSearchParams(searchParams);
  back.set("join", "1");
  const circleInvite = {
    code: code!,
    name: preview.name,
    inviterName: preview.inviterName,
    memberCount: preview.memberCount,
  };
  const returnTo = {
    from: { pathname: `/groups/join/${code}`, search: `?${back.toString()}` },
    circleInvite,
  };

  const rememberInvite = () => savePendingCircleInvite(circleInvite);

  if (user && preview.alreadyMember && preview.groupId) {
    const dest = preview.question ? `/questions/${preview.question.id}` : `/groups/${preview.groupId}`;
    return (
      <div className="card cjoin">
        <div className="cjoin__badge">✓ Already a member</div>
        <AvatarStack initials={preview.memberInitials} total={preview.memberCount} members />
        <h1>{preview.name}</h1>
        <p className="muted-text">
          You're already in this circle ({preview.memberCount} member{preview.memberCount === 1 ? "" : "s"}). Jump straight back in.
        </p>
        {preview.question && (
          <div className="join-invite__question">
            <div className="join-invite__label">Shared question</div>
            <p className="join-invite__title">{preview.question.title}</p>
          </div>
        )}
        <Link className="btn cjoin__cta" to={dest} onClick={() => clearPendingCircleInvite()}>
          {preview.question ? "Open question" : `Open ${preview.name}`}
        </Link>
      </div>
    );
  }

  return (
    <div className="card cjoin">
      <div className="cjoin__badge">🔒 Private circle invite</div>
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
          <Link className="btn cjoin__cta" to="/register" state={returnTo} onClick={rememberInvite}>
            Sign up &amp; join {preview.name}
          </Link>
          <p className="cjoin__login">
            Already on Mitro?{" "}
            <Link to="/login" state={returnTo} onClick={rememberInvite}>
              Log in
            </Link>{" "}
            and you'll join straight away.
          </p>
        </>
      )}
    </div>
  );
}
