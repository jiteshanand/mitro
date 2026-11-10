import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import type { MyChallengeDTO } from "@predictor/shared";
import { api } from "../lib/api.js";
import { formatTimeAgo } from "../lib/time.js";

export function MyChallengesPage() {
  const [challenges, setChallenges] = useState<MyChallengeDTO[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    api
      .getMyChallenges()
      .then(setChallenges)
      .catch((err) => setError(err instanceof Error ? err.message : "Failed to load your challenges"))
      .finally(() => setLoading(false));
  }, []);

  return (
    <div>
      <h2>My challenges</h2>
      <p className="muted-text" style={{ marginTop: -8, marginBottom: 16 }}>
        Every "Challenge a friend" link you've created, and who's responded.
      </p>

      {loading && <p className="muted-text">Loading…</p>}
      {error && <p className="error-text">{error}</p>}
      {!loading && !error && challenges.length === 0 && (
        <p className="muted-text">
          You haven't challenged anyone yet — vote on a question, then hit "Challenge a friend" on its page.
        </p>
      )}

      <div className="question-list">
        {challenges.map((c) => (
          <Link key={c.id} to={`/challenges/${c.inviteCode}`} className="card question-card__title-link" style={{ display: "block" }}>
            <p className="question-card__title" style={{ marginBottom: 8 }}>
              {c.questionTitle}
            </p>
            <span className="muted-text">
              {c.acceptedCount}/{c.participantCount} responded · created {formatTimeAgo(c.createdAt)} ·{" "}
              {c.questionStatus}
            </span>
          </Link>
        ))}
      </div>
    </div>
  );
}
