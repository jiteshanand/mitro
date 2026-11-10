import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import type { PublicProfileDTO, QuestionSummaryDTO, ForecastStatsDTO } from "@predictor/shared";
import { api } from "../lib/api.js";
import { useAuth } from "../lib/AuthContext.js";
import { creatorBadges, forecastBadgeLabels } from "../lib/badges.js";
import { QuestionTile } from "../components/QuestionTile.js";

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

function formatMemberSince(iso: string): string {
  return new Date(iso).toLocaleDateString([], { month: "long", year: "numeric" });
}

export function PublicProfilePage() {
  const { userId } = useParams<{ userId: string }>();
  const { user: viewer } = useAuth();
  const [profile, setProfile] = useState<PublicProfileDTO | null>(null);
  const [questions, setQuestions] = useState<QuestionSummaryDTO[]>([]);
  const [stats, setStats] = useState<ForecastStatsDTO | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!userId) return;
    api
      .getPublicProfile(userId)
      .then(setProfile)
      .catch((err) => setError(err instanceof Error ? err.message : "This profile couldn't be found"));
    api
      .listQuestions({ authorId: userId, status: "OPEN" })
      .then((rows) => setQuestions(rows.slice(0, 3)))
      .catch(() => {});
    api.getForecastStats(userId).then(setStats).catch(() => {});
  }, [userId]);

  if (error) return <p className="error-text">{error}</p>;
  if (!profile) return <p className="muted-text">Loading…</p>;

  return (
    <div>
      <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
        <h2 style={{ margin: 0 }}>{profile.displayName}</h2>
        {profile.isFoundingMember && <span className="badge-pill">🌱 Founding Member</span>}
      </div>
      <p className="muted-text" style={{ marginTop: 4, marginBottom: 16 }}>
        Member since {formatMemberSince(profile.memberSince)} · reputation on Mitro as an asker and predictor.
      </p>

      <div className="card">
        <h3 style={{ marginTop: 0, marginBottom: 4 }}>Asking</h3>
        {profile.creator.qualifies ? (
          <>
            <div className="question-card__row" style={{ marginTop: 0 }}>
              <span>
                <strong>Score {profile.creator.score.toFixed(1)}</strong>
                <span className="muted-text"> · rank #{profile.creator.rank}</span>
              </span>
              <span className="muted-text">
                {profile.creator.questionCount} questions · {profile.creator.avgRating.toFixed(1)} avg rating
              </span>
            </div>
            <BadgeRow badges={creatorBadges(profile.creator.rank ?? Infinity, profile.creator.avgRating)} />
          </>
        ) : (
          <p className="muted-text">
            Hasn't qualified for the asker leaderboard yet ({profile.creator.questionCount}/
            {MIN_QUESTIONS_FOR_CREATOR_BOARD} approved questions so far).
          </p>
        )}
      </div>

      <div className="card">
        <h3 style={{ marginTop: 0, marginBottom: 4 }}>Predicting</h3>
        {profile.accuracy.qualifies ? (
          <>
            <div className="question-card__row" style={{ marginTop: 0 }}>
              <span>
                <strong>{profile.accuracy.accuracyScore.toFixed(1)}% accurate</strong>
                <span className="muted-text"> · rank #{profile.accuracy.rank}</span>
              </span>
              <span className="muted-text">{profile.accuracy.resolvedVoteCount} resolved votes</span>
            </div>
            <div className="question-card__row" style={{ marginTop: 4 }}>
              <span>
                <strong>Forecast score {profile.accuracy.forecastScore.toFixed(1)}</strong>
                <span className="muted-text"> · rank #{profile.accuracy.forecastRank}</span>
              </span>
            </div>
            {stats && <BadgeRow badges={forecastBadgeLabels(stats.badges)} />}
          </>
        ) : (
          <p className="muted-text">
            Hasn't qualified for the accuracy leaderboard yet ({profile.accuracy.resolvedVoteCount}/
            {MIN_RESOLVED_VOTES_FOR_MAIN_BOARD} resolved votes so far).
          </p>
        )}
        <Link to={`/u/${userId}/stats`} className="btn btn--ghost" style={{ marginTop: 8 }}>
          View detailed forecast stats →
        </Link>
      </div>

      {questions.length > 0 && (
        <>
          <h3>Currently live</h3>
          <div className="tile-grid">
            {questions.map((q) => (
              <QuestionTile key={q.id} question={q} loggedIn={Boolean(viewer)} canVote={false} onVote={async () => {}} />
            ))}
          </div>
        </>
      )}
    </div>
  );
}
