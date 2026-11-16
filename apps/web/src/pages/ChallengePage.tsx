import { useEffect, useState } from "react";
import { Link, useLocation, useParams } from "react-router-dom";
import { outcomeLabel, type ChallengeComparisonDTO, type ChallengePreviewDTO, type CastVoteInput } from "@predictor/shared";
import { api } from "../lib/api.js";
import { useAuth } from "../lib/AuthContext.js";
import { VoteWidget } from "../components/VoteWidget.js";
import { CategoryTag } from "../components/CategoryTag.js";

export function ChallengePage() {
  const { code } = useParams<{ code: string }>();
  const location = useLocation();
  const { user } = useAuth();
  const [preview, setPreview] = useState<ChallengePreviewDTO | null>(null);
  const [comparison, setComparison] = useState<ChallengeComparisonDTO | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [declined, setDeclined] = useState(false);

  const load = () => {
    if (!code) return;
    api
      .getChallengePreview(code)
      .then(setPreview)
      .catch((err) => setError(err instanceof Error ? err.message : "This challenge link doesn't work"));
    api.getChallengeComparison(code).then(setComparison).catch(() => {});
  };

  useEffect(load, [code]);

  const handleVote = async (input: CastVoteInput) => {
    if (!code || !preview) return;
    setSubmitting(true);
    try {
      await api.castVote(preview.questionId, input);
      await api.acceptChallenge(code);
      load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't submit your prediction");
    } finally {
      setSubmitting(false);
    }
  };

  const handleDecline = async () => {
    if (!code) return;
    await api.declineChallenge(code);
    setDeclined(true);
  };

  if (error) return <p className="error-text">{error}</p>;
  if (!preview) return <p className="muted-text">Loading…</p>;

  const isChallengeOpen = preview.questionStatus === "OPEN";
  const canRespond = isChallengeOpen && preview.myStatus !== "EXPIRED";

  return (
    <div>
      <div className="card" style={{ textAlign: "center" }}>
        <CategoryTag category={preview.questionCategory} />
        <h2 style={{ marginBottom: 4 }}>
          {preview.challengerDisplayName} thinks <Link to={`/questions/${preview.questionId}`}>"{preview.questionTitle}"</Link>
        </h2>
        <p className="muted-text" style={{ marginTop: 0 }}>
          They predicted <strong>{outcomeLabel(preview.outcomes, preview.challengerVote.direction)}</strong> at{" "}
          <strong>{preview.challengerVote.confidence}%</strong> confidence. Do you agree?
        </p>

        {!isChallengeOpen && (
          <p className="muted-text">
            This question is no longer open for new predictions ({preview.questionStatus.toLowerCase()}).
          </p>
        )}

        {!user && isChallengeOpen && (
          <p>
            <Link to="/login" state={{ from: location }}>
              Log in
            </Link>{" "}
            or{" "}
            <Link to="/register" state={{ from: location }}>
              sign up
            </Link>{" "}
            to respond — you'll come right back here.
          </p>
        )}

        {user && preview.myVote && (
          <p className="muted-text">
            You already predicted <strong>{outcomeLabel(preview.outcomes, preview.myVote.direction)}</strong> at {preview.myVote.confidence}%.
          </p>
        )}

        {user && !preview.myVote && canRespond && !declined && preview.myStatus !== "DECLINED" && (
          <div style={{ maxWidth: 360, margin: "0 auto" }}>
            <VoteWidget outcomes={preview.outcomes} disabled={submitting} onSubmit={handleVote} />
            <button type="button" className="btn btn--ghost" style={{ marginTop: 8 }} onClick={handleDecline}>
              Not interested
            </button>
          </div>
        )}

        {(declined || preview.myStatus === "DECLINED") && <p className="muted-text">You declined this challenge.</p>}
      </div>

      {comparison && (
        <div className="card">
          <h3 style={{ marginTop: 0 }}>
            {comparison.participants.length > 0 ? "Who called it?" : "Be the first to respond"}
          </h3>
          <table className="leaderboard-table">
            <thead>
              <tr>
                <th>Name</th>
                <th>Prediction</th>
                <th>Agrees?</th>
                {comparison.resolution && <th>Result</th>}
              </tr>
            </thead>
            <tbody>
              <tr>
                <td>{comparison.challenger.displayName} (challenger)</td>
                <td>
                  {outcomeLabel(comparison.outcomes, comparison.challenger.direction)} {comparison.challenger.confidence}%
                </td>
                <td>—</td>
                {comparison.resolution && (
                  <td>{comparison.challenger.correct === null ? "Pending" : comparison.challenger.correct ? "✅" : "❌"}</td>
                )}
              </tr>
              {comparison.participants.map((p) => (
                <tr key={p.displayName}>
                  <td>{p.displayName}</td>
                  <td>
                    {p.direction ? outcomeLabel(comparison.outcomes, p.direction) : "—"} {p.confidence}%
                  </td>
                  <td>{p.agreesWithChallenger === null ? "—" : p.agreesWithChallenger ? "Agrees" : "Disagrees"}</td>
                  {comparison.resolution && <td>{p.correct === null ? "Pending" : p.correct ? "✅" : "❌"}</td>}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
