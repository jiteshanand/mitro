import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import type { MyKarmaDTO, StreakDTO, ForecastStatsDTO, ReferralStatsDTO } from "@predictor/shared";
import { api } from "../lib/api.js";
import { useAuth } from "../lib/AuthContext.js";
import { creatorBadges, forecastBadgeLabels } from "../lib/badges.js";
import { AccountSettings } from "../components/AccountSettings.js";

const MIN_QUESTIONS_FOR_CREATOR_BOARD = 3;
const MIN_RESOLVED_VOTES_FOR_MAIN_BOARD = 20;

function BadgeRow({ badges }: { badges: string[] }) {
  if (badges.length === 0) return null;
  return (
    <div className="badge-row" style={{ marginTop: 8 }}>
      {badges.map((b) => (
        <span key={b} className="badge-pill">
          {b}
        </span>
      ))}
    </div>
  );
}

export function ProfilePage() {
  const { user } = useAuth();
  const [karma, setKarma] = useState<MyKarmaDTO | null>(null);
  const [streak, setStreak] = useState<StreakDTO | null>(null);
  const [stats, setStats] = useState<ForecastStatsDTO | null>(null);
  const [referrals, setReferrals] = useState<ReferralStatsDTO | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [shareStatus, setShareStatus] = useState<string | null>(null);

  useEffect(() => {
    Promise.all([api.getMyKarma(), api.getMyStreak(), api.getMyForecastStats()])
      .then(([k, s, st]) => {
        setKarma(k);
        setStreak(s);
        setStats(st);
      })
      .catch((err) => setError(err instanceof Error ? err.message : "Failed to load your profile"));
    api.getMyReferrals().then(setReferrals).catch(() => {});
  }, []);

  if (error) return <p className="error-text">{error}</p>;
  if (!karma || !streak || !user) return <p className="muted-text">Loading…</p>;

  const profileUrl = `${window.location.origin}/u/${user.id}${user.referralCode ? `?ref=${encodeURIComponent(user.referralCode)}` : ""}`;

  const handleShare = async () => {
    if (navigator.share) {
      try {
        await navigator.share({ title: `${user.displayName} on Mitro`, url: profileUrl });
        return;
      } catch {
        // User cancelled the native share sheet — fall through to clipboard.
      }
    }
    await navigator.clipboard.writeText(profileUrl);
    setShareStatus("Link copied!");
    setTimeout(() => setShareStatus(null), 2000);
  };

  return (
    <div>
      <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
        <h2 style={{ margin: 0 }}>{user.displayName}</h2>
        {karma.isFoundingMember && <span className="badge-pill">🌱 Founding Member</span>}
      </div>
      <p className="muted-text" style={{ marginTop: 4, marginBottom: 16 }}>
        Your reputation on Mitro — as an asker and as a predictor.
      </p>

      <div className="stat-tiles">
        <div className="stat-tile">
          <div className="stat-tile__value">🔥 {streak.currentStreak}</div>
          <div className="stat-tile__label">Day voting streak</div>
        </div>
        <div className="stat-tile">
          <div className="stat-tile__value">{streak.longestStreak}</div>
          <div className="stat-tile__label">Longest streak</div>
        </div>
      </div>

      <div className="card">
        <h3 style={{ marginTop: 0, marginBottom: 4 }}>Asking</h3>
        <p className="muted-text" style={{ marginTop: 0, marginBottom: 12 }}>
          Based on question quality rating and how much engagement your questions draw.
        </p>
        {karma.creator.qualifies ? (
          <>
            <div className="question-card__row" style={{ marginTop: 0 }}>
              <span>
                <strong>Score {karma.creator.score.toFixed(1)}</strong>
                <span className="muted-text"> · rank #{karma.creator.rank}</span>
              </span>
              <span className="muted-text">
                {karma.creator.questionCount} questions · {karma.creator.avgRating.toFixed(1)} avg rating
              </span>
            </div>
            <BadgeRow badges={creatorBadges(karma.creator.rank ?? Infinity, karma.creator.avgRating)} />
          </>
        ) : (
          <p className="muted-text">
            Ask {MIN_QUESTIONS_FOR_CREATOR_BOARD - karma.creator.questionCount} more approved question
            {MIN_QUESTIONS_FOR_CREATOR_BOARD - karma.creator.questionCount === 1 ? "" : "s"} to qualify for the
            leaderboard ({karma.creator.questionCount}/{MIN_QUESTIONS_FOR_CREATOR_BOARD} so far).
          </p>
        )}
      </div>

      <div className="card">
        <h3 style={{ marginTop: 0, marginBottom: 4 }}>Predicting</h3>
        <p className="muted-text" style={{ marginTop: 0, marginBottom: 12 }}>
          Accuracy (% called correctly) and forecast score (Brier-based — rewards calibration, not just which
          side you picked) are tracked separately.
        </p>
        {karma.accuracy.qualifies ? (
          <>
            <div className="question-card__row" style={{ marginTop: 0 }}>
              <span>
                <strong>{karma.accuracy.accuracyScore.toFixed(1)}% accurate</strong>
                <span className="muted-text"> · rank #{karma.accuracy.rank}</span>
              </span>
              <span className="muted-text">{karma.accuracy.resolvedVoteCount} resolved votes</span>
            </div>
            <div className="question-card__row" style={{ marginTop: 4 }}>
              <span>
                <strong>Forecast score {karma.accuracy.forecastScore.toFixed(1)}</strong>
                <span className="muted-text"> · rank #{karma.accuracy.forecastRank}</span>
              </span>
            </div>
            {stats && <BadgeRow badges={forecastBadgeLabels(stats.badges)} />}
          </>
        ) : (
          <p className="muted-text">
            Vote on {MIN_RESOLVED_VOTES_FOR_MAIN_BOARD - karma.accuracy.resolvedVoteCount} more question
            {MIN_RESOLVED_VOTES_FOR_MAIN_BOARD - karma.accuracy.resolvedVoteCount === 1 ? "" : "s"} that go on
            to resolve to qualify for the leaderboard ({karma.accuracy.resolvedVoteCount}/
            {MIN_RESOLVED_VOTES_FOR_MAIN_BOARD} so far).
          </p>
        )}
        <Link to="/me/stats" className="btn btn--ghost" style={{ marginTop: 8 }}>
          View detailed forecast stats →
        </Link>
      </div>

      {referrals && (
        <div className="card">
          <h3 style={{ marginTop: 0, marginBottom: 4 }}>Your referrals</h3>
          <p className="muted-text" style={{ marginTop: 0, marginBottom: 12 }}>
            Every link you share carries your referral code — here's what it's brought in.
          </p>
          <div className="question-card__row" style={{ marginTop: 0 }}>
            <span className="muted-text">{referrals.clickCount} link opens</span>
            <span className="muted-text">{referrals.signupCount} signups</span>
            <span className="muted-text">{referrals.firstPredictionCount} made a first prediction</span>
          </div>
        </div>
      )}

      <AccountSettings />

      <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center" }}>
        <button className="btn" onClick={handleShare}>
          Share my profile
        </button>
        <Link to="/me/questions" className="btn btn--ghost">
          View my questions →
        </Link>
        <Link to="/about" className="btn btn--ghost">
          How scoring works →
        </Link>
        {shareStatus && <span className="muted-text">{shareStatus}</span>}
      </div>
    </div>
  );
}
