import { useEffect, useRef, useState } from "react";
import { Link, useLocation, useParams } from "react-router-dom";
import { initialsOf, type PublicProfileDTO, type QuestionSummaryDTO } from "@mitro/shared";
import { api } from "../lib/api.js";
import { useAuth } from "../lib/AuthContext.js";
import { trackEvent } from "../lib/analytics.js";
import { QuestionTile } from "../components/QuestionTile.js";
import { ShareMenu } from "../components/ShareMenu.js";

function formatMemberSince(iso: string): string {
  return new Date(iso).toLocaleDateString("en-IN", { month: "long", year: "numeric" });
}

function formatShortDate(iso: string): string {
  return new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short" });
}

export function PublicProfilePage() {
  const { userId } = useParams<{ userId: string }>();
  const location = useLocation();
  const { user: viewer } = useAuth();
  const [profile, setProfile] = useState<PublicProfileDTO | null>(null);
  const [questions, setQuestions] = useState<QuestionSummaryDTO[]>([]);
  const [followBusy, setFollowBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const trackedRef = useRef<string | null>(null);

  useEffect(() => {
    if (!userId) return;
    setProfile(null);
    setQuestions([]);
    setError(null);
    api
      .getPublicProfile(userId)
      .then((p) => {
        setProfile(p);
        if (trackedRef.current !== `${p.id}:${Boolean(viewer)}`) {
          trackedRef.current = `${p.id}:${Boolean(viewer)}`;
          trackEvent("profile_view", { meta: { restricted: p.restricted ?? "none", loggedIn: Boolean(viewer) } });
        }
        if (!p.restricted) {
          api
            .listQuestions({ authorId: p.id, status: "OPEN" })
            .then((rows) => setQuestions(rows.slice(0, 3)))
            .catch(() => {});
        }
      })
      .catch((err) => setError(err instanceof Error ? err.message : "This profile couldn't be found"));
  }, [userId, viewer?.id]);

  if (error) {
    return (
      <div className="card cjoin">
        <h1>Profile not found</h1>
        <p className="muted-text">{error}</p>
        <Link className="btn cjoin__cta" to="/questions">
          Explore public calls
        </Link>
      </div>
    );
  }

  if (!profile) return <p className="muted-text">Loading profile…</p>;

  // Restricted landings: never leak stats, calls, city, or circles.
  if (profile.restricted === "PRIVATE") {
    return (
      <div className="card cjoin">
        <div className="cjoin__badge">🔒 Private profile</div>
        <h1>This profile is private</h1>
        <p className="muted-text">
          This caller keeps their track record private on Mitro. Explore open public questions to make your own calls.
        </p>
        <Link className="btn cjoin__cta" to="/questions">
          Explore public calls
        </Link>
      </div>
    );
  }

  if (profile.restricted === "MEMBERS_ONLY") {
    const returnState = { from: { pathname: location.pathname, search: location.search } };
    return (
      <div className="card cjoin">
        <div className="cjoin__badge">🔒 Members-only profile</div>
        <h1>Log in to view this track record</h1>
        <p className="muted-text">
          This caller shares their public track record with logged-in Mitro members only. Sign up or log in to view it.
        </p>
        <Link
          className="btn cjoin__cta"
          to="/register"
          state={returnState}
          onClick={() => trackEvent("signup_after_profile", { meta: { source: "members_only_gate" } })}
        >
          Sign up to view
        </Link>
        <p className="cjoin__login">
          Already on Mitro?{" "}
          <Link to="/login" state={returnState}>
            Log in
          </Link>{" "}
          or{" "}
          <Link to="/questions">explore public calls</Link>.
        </p>
      </div>
    );
  }

  const isSelf = viewer?.id === profile.id;
  const tr = profile.trackRecord;
  const slug = profile.username ?? profile.id;
  const shareUrl = `${window.location.origin}/u/${slug}`;
  const shareSummary = tr && tr.resolvedCalls > 0
    ? `${profile.displayName} on Mitro: ${tr.hitRate ?? 0}% hit rate across ${tr.resolvedCalls} resolved public calls (${tr.points >= 0 ? "+" : ""}${tr.points} pts).`
    : `${profile.displayName} on Mitro — see their public prediction track record.`;

  const toggleFollow = async () => {
    if (!viewer || isSelf || followBusy) return;
    setFollowBusy(true);
    try {
      const res = profile.isFollowing ? await api.unfollowUser(profile.id) : await api.followUser(profile.id);
      setProfile((prev) => (prev ? { ...prev, isFollowing: res.following, followerCount: res.followerCount } : prev));
      trackEvent("follow_click", { meta: { action: res.following ? "follow" : "unfollow" } });
    } catch {
      // Ignore transient errors.
    } finally {
      setFollowBusy(false);
    }
  };

  return (
    <div className="pprof">
      <section className="card pprof__head">
        <div className="pprof__id">
          <span className="pprof__avatar" aria-hidden="true">
            {initialsOf(profile.displayName)}
          </span>
          <div>
            <div className="pprof__name-row">
              <h1>{profile.displayName}</h1>
              {profile.username && <span className="pprof__handle">@{profile.username}</span>}
              {profile.isFoundingMember && <span className="badge-pill">🌱 Founding Member</span>}
            </div>
            <p className="muted-text pprof__meta">
              Joined {formatMemberSince(profile.memberSince)}
              {profile.city ? ` · ${profile.city}` : ""}
              {profile.language ? ` · ${profile.language}` : ""}
              {profile.circlesCount !== null && profile.circlesCount !== undefined
                ? ` · ${profile.circlesCount} private circle${profile.circlesCount === 1 ? "" : "s"}`
                : ""}
              {" · "}
              <strong className="num">{profile.followerCount ?? 0}</strong> follower{(profile.followerCount ?? 0) === 1 ? "" : "s"}
            </p>
          </div>
        </div>

        <div className="pprof__actions">
          {!isSelf && viewer && (
            <button
              type="button"
              className={`btn ${profile.isFollowing ? "btn--ghost" : ""}`}
              onClick={toggleFollow}
              disabled={followBusy}
            >
              {profile.isFollowing ? "✓ Following" : "+ Follow"}
            </button>
          )}
          {!viewer && (
            <Link
              to="/register"
              state={{ from: { pathname: location.pathname, search: location.search } }}
              className="btn"
              onClick={() => trackEvent("signup_after_profile", { meta: { source: "header_follow" } })}
            >
              Sign up to follow
            </Link>
          )}
          <Link
            to="/questions"
            className="btn btn--ghost"
            onClick={() => trackEvent("challenge_click", { meta: { target: "public_questions" } })}
          >
            ⚔️ Challenge on a call
          </Link>
          <span onClick={() => trackEvent("profile_share", { meta: { isSelf } })}>
            <ShareMenu
              url={shareUrl}
              title={`${profile.displayName} on Mitro`}
              summary={shareSummary}
              label="Share profile"
              pill
            />
          </span>
          {isSelf && (
            <Link to="/profile#privacy" className="btn btn--ghost">
              Privacy settings
            </Link>
          )}
        </div>
      </section>

      {tr && tr.badges.length > 0 && (
        <div className="badge-row">
          {tr.badges.map((b) => (
            <span key={b} className="badge-pill">
              {b}
            </span>
          ))}
        </div>
      )}

      {tr && (
        <section className="card pprof__stats" aria-label="Track record stats">
          <div className="pprof__stats-head">
            <div>
              <h2>Public track record</h2>
              <span className="muted-text" style={{ fontSize: 12 }}>
                Public questions only · private circle calls are always excluded
              </span>
            </div>
            {tr.resolvedCalls > 0 && tr.resolvedCalls < 10 && (
              <span className="muted-text" style={{ fontSize: 12.5 }}>
                Early sample ({tr.resolvedCalls} resolved — 10+ needed for full ranking)
              </span>
            )}
          </div>

          <div className="pprof__grid">
            <div className="pprof__tile">
              <span className="pprof__val num">{tr.totalCalls}</span>
              <span className="pprof__lbl">Total public calls</span>
            </div>
            <div className="pprof__tile">
              <span className="pprof__val num">{tr.resolvedCalls}</span>
              <span className="pprof__lbl">Resolved calls</span>
            </div>
            <div className="pprof__tile">
              <span className="pprof__val num">{tr.hitRate !== null ? `${tr.hitRate}%` : "—"}</span>
              <span className="pprof__lbl">
                Hit rate{tr.resolvedCalls > 0 ? ` (${tr.correctCalls}/${tr.resolvedCalls})` : ""}
              </span>
            </div>
            <div className="pprof__tile">
              <span className="pprof__val num">
                {tr.points >= 0 ? `+${tr.points}` : tr.points}
              </span>
              <span className="pprof__lbl">Mitro points</span>
            </div>
            <div className="pprof__tile">
              <span className="pprof__val num">🔥 {tr.currentStreak}</span>
              <span className="pprof__lbl">Day streak</span>
            </div>
            <div className="pprof__tile">
              <span className="pprof__val num">{tr.avgConfidence !== null ? `${tr.avgConfidence}%` : "—"}</span>
              <span className="pprof__lbl">Avg confidence</span>
            </div>
            <div className="pprof__tile">
              <span className="pprof__val">{tr.bestCategory ?? "—"}</span>
              <span className="pprof__lbl">Best category</span>
            </div>
          </div>

          {tr.calibrationNote && <p className="pprof__calib">📊 {tr.calibrationNote}</p>}

          <div style={{ marginTop: 10 }}>
            <Link to={isSelf ? "/me/stats" : `/u/${slug}/stats`} className="btn btn--ghost">
              View detailed forecast stats →
            </Link>
          </div>
        </section>
      )}

      <section className="card pprof__calls">
        <h2>Recent resolved public calls</h2>
        {!profile.recentResolvedCalls || profile.recentResolvedCalls.length === 0 ? (
          <p className="muted-text" style={{ margin: 0 }}>
            {tr && tr.resolvedCalls === 0
              ? "No track record yet. Make your first call."
              : "Recent resolved calls are hidden by this user's privacy settings."}
          </p>
        ) : (
          <ul className="pprof__call-list">
            {profile.recentResolvedCalls.map((c) => (
              <li key={c.questionId} className={c.correct ? "is-hit" : "is-miss"}>
                <div className="pprof__call-main">
                  <Link to={`/questions/${c.questionId}`} className="pprof__call-title">
                    {c.title}
                  </Link>
                  <span className="muted-text" style={{ fontSize: 12.5 }}>
                    {c.category} · Outcome: <strong>{c.outcomeLabel}</strong> · Picked {c.userPickLabel} · {formatShortDate(c.resolvedAt)}
                  </span>
                </div>
                <div className="pprof__call-right">
                  <span className={`pprof__badge ${c.correct ? "is-hit" : "is-miss"}`}>
                    {c.correct ? "✓ Called it" : "✗ Missed"}
                  </span>
                  {c.points !== null && (
                    <span className={`num pprof__pts ${c.points < 0 ? "is-neg" : ""}`}>
                      {c.points >= 0 ? `+${c.points}` : c.points} pts
                    </span>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      {profile.openCalls && profile.openCalls.length > 0 && (
        <section className="card pprof__calls">
          <h2>Open public calls</h2>
          <ul className="pprof__call-list">
            {profile.openCalls.map((c) => (
              <li key={c.questionId}>
                <div className="pprof__call-main">
                  <Link to={`/questions/${c.questionId}`} className="pprof__call-title">
                    {c.title}
                  </Link>
                  <span className="muted-text" style={{ fontSize: 12.5 }}>
                    {c.category} · Picked <strong>{c.pickLabel}</strong> · Closes {formatShortDate(c.closesAt)}
                  </span>
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}

      {questions.length > 0 && (
        <section className="card">
          <h2 style={{ marginTop: 0 }}>Open questions asked</h2>
          <div className="question-grid">
            {questions.map((q) => (
              <QuestionTile
                key={q.id}
                question={q}
                loggedIn={Boolean(viewer)}
                canVote={false}
                onVote={() => Promise.resolve()}
              />
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
