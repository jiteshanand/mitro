import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import type {
  CreatorLeaderboardEntryDTO,
  AccuracyLeaderboardEntryDTO,
  ForecasterLeaderboardEntryDTO,
  PointsLeaderboardEntryDTO,
} from "@mitro/shared";
import { api } from "../lib/api.js";
import { creatorBadges } from "../lib/badges.js";
import { trackEvent } from "../lib/analytics.js";

const MEDALS = ["🥇", "🥈", "🥉"];

type Range = "all" | "week";

function NameWithBadges({
  userId,
  username,
  profileVisible = true,
  rank,
  name,
  badges,
}: {
  userId: string;
  username?: string | null;
  profileVisible?: boolean;
  rank: number;
  name: string;
  badges: string[];
}) {
  const inner = (
    <>
      <div>
        {rank <= 3 && <span style={{ marginRight: 6 }}>{MEDALS[rank - 1]}</span>}
        {name}
      </div>
      {badges.length > 0 && (
        <div className="badge-row">
          {badges.map((b) => (
            <span key={b} className="badge-pill">
              {b}
            </span>
          ))}
        </div>
      )}
    </>
  );
  if (!profileVisible) {
    return (
      <div className="question-card__title-link" style={{ minWidth: 0, cursor: "default" }}>
        {inner}
      </div>
    );
  }
  return (
    <Link
      to={`/u/${username ?? userId}`}
      className="question-card__title-link"
      style={{ minWidth: 0 }}
      onClick={() => trackEvent("leaderboard_profile_click", { meta: { rank } })}
    >
      {inner}
    </Link>
  );
}

export function LeaderboardPage() {
  const [range, setRange] = useState<Range>("all");
  const [points, setPoints] = useState<PointsLeaderboardEntryDTO[]>([]);
  const [creators, setCreators] = useState<CreatorLeaderboardEntryDTO[]>([]);
  const [accuracy, setAccuracy] = useState<AccuracyLeaderboardEntryDTO[]>([]);
  const [forecasters, setForecasters] = useState<ForecasterLeaderboardEntryDTO[]>([]);
  const [categories, setCategories] = useState<string[]>([]);
  const [category, setCategory] = useState("");
  const [categoryBoard, setCategoryBoard] = useState<AccuracyLeaderboardEntryDTO[]>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    Promise.all([api.getPointsLeaderboard(range), api.getCreatorLeaderboard(range), api.getAccuracyLeaderboard(range)])
      .then(([p, c, a]) => {
        setPoints(p);
        setCreators(c);
        setAccuracy(a);
      })
      .catch((err) => setError(err instanceof Error ? err.message : "Failed to load leaderboards"));
  }, [range]);

  useEffect(() => {
    api.getForecasterLeaderboard().then(setForecasters).catch(() => {});
    api.getCategories().then((cats) => {
      setCategories(cats);
      if (cats.length > 0) setCategory((prev) => prev || cats[0]);
    }).catch(() => {});
  }, []);

  useEffect(() => {
    if (!category) return;
    api.getCategoryLeaderboard(category).then(setCategoryBoard).catch(() => {});
  }, [category]);

  if (error) return <p className="error-text">{error}</p>;

  const minQuestions: number = range === "week" ? 1 : 3;
  const minVotes: number = range === "week" ? 2 : 20;

  return (
    <div>
      <div className="question-card__row" style={{ marginTop: 0 }}>
        <h2 style={{ margin: 0 }}>Leaderboards</h2>
        <div className="sort-tabs">
          <button type="button" className={range === "all" ? "is-active" : ""} onClick={() => setRange("all")}>
            All-time
          </button>
          <button type="button" className={range === "week" ? "is-active" : ""} onClick={() => setRange("week")}>
            This week
          </button>
        </div>
      </div>

      <div className="card">
        <h3 style={{ marginTop: 0 }}>Top callers</h3>
        <p className="muted-text" style={{ marginTop: -8, marginBottom: 12 }}>
          Forecast points from resolved public questions{range === "week" ? " resolved this week" : ""}. A right call earns
          more the more confident you were, up to 2× for calling it against the crowd, plus a bonus for upvoted hot takes.
          A confident miss costs more than a cautious one.
        </p>
        {points.length === 0 ? (
          <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 10 }}>
            <p className="muted-text" style={{ margin: 0 }}>
              {range === "week"
                ? "No public questions resolved in the last 7 days."
                : "No resolved public predictions yet."}
            </p>
            {range === "week" && (
              <button type="button" className="btn btn--ghost" style={{ padding: "5px 10px", fontSize: 12.5 }} onClick={() => setRange("all")}>
                View All-time Top callers →
              </button>
            )}
          </div>
        ) : (
          <table className="leaderboard-table">
            <thead>
              <tr>
                <th>#</th>
                <th>Name</th>
                <th>Points</th>
                <th>Right</th>
              </tr>
            </thead>
            <tbody>
              {points.map((p, i) => (
                <tr key={p.userId}>
                  <td>{i + 1}</td>
                  <td>
                    <NameWithBadges userId={p.userId} username={p.username} profileVisible={p.profileVisible} rank={i + 1} name={p.displayName} badges={[]} />
                  </td>
                  <td className="num">{p.points}</td>
                  <td className="num">
                    {p.correctCount}/{p.resolvedVoteCount}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      <div className="card">
        <h3 style={{ marginTop: 0 }}>Top question askers</h3>
        <p className="muted-text" style={{ marginTop: -8, marginBottom: 12 }}>
          Ranked by question quality rating combined with how much engagement each question drew. Needs at least{" "}
          {minQuestions} approved question{minQuestions === 1 ? "" : "s"}
          {range === "week" ? " this week" : ""} to qualify.
        </p>
        {creators.length === 0 ? (
          <p className="muted-text">No one has qualified yet.</p>
        ) : (
          <table className="leaderboard-table">
            <thead>
              <tr>
                <th>#</th>
                <th>Name</th>
                <th>Score</th>
                <th>Questions</th>
                <th>Avg rating</th>
              </tr>
            </thead>
            <tbody>
              {creators.map((c, i) => (
                <tr key={c.userId}>
                  <td>{i + 1}</td>
                  <td>
                    <NameWithBadges
                      userId={c.userId}
                      username={c.username}
                      profileVisible={c.profileVisible}
                      rank={i + 1}
                      name={c.displayName}
                      badges={creatorBadges(i + 1, c.avgRating)}
                    />
                  </td>
                  <td>{c.score.toFixed(1)}</td>
                  <td>{c.questionCount}</td>
                  <td>{c.avgRating.toFixed(1)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      <div className="card">
        <h3 style={{ marginTop: 0 }}>A. Accuracy leaderboard</h3>
        <p className="muted-text" style={{ marginTop: -8, marginBottom: 12 }}>
          Ranked by % of resolved predictions called correctly. Needs at least {minVotes} resolved vote
          {minVotes === 1 ? "" : "s"}
          {range === "week" ? " this week" : ""} to qualify.
        </p>
        {accuracy.length === 0 ? (
          <p className="muted-text">No one has qualified yet.</p>
        ) : (
          <table className="leaderboard-table">
            <thead>
              <tr>
                <th>#</th>
                <th>Name</th>
                <th>Accuracy</th>
                <th>Resolved votes</th>
              </tr>
            </thead>
            <tbody>
              {accuracy.map((a, i) => (
                <tr key={a.userId}>
                  <td>{i + 1}</td>
                  <td>
                    <NameWithBadges userId={a.userId} username={a.username} profileVisible={a.profileVisible} rank={i + 1} name={a.displayName} badges={[]} />
                  </td>
                  <td>{a.accuracyScore.toFixed(1)}%</td>
                  <td>{a.resolvedVoteCount}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {range === "all" && (
        <div className="card">
          <h3 style={{ marginTop: 0 }}>B. Forecaster leaderboard</h3>
          <p className="muted-text" style={{ marginTop: -8, marginBottom: 12 }}>
            Ranked by Brier score (lowest avg error), shown as 100 × (1 − avg Brier) — rewards genuine calibration,
            not just picking the right side. Needs at least 20 resolved votes to qualify.
          </p>
          {forecasters.length === 0 ? (
            <p className="muted-text">No one has qualified yet.</p>
          ) : (
            <table className="leaderboard-table">
              <thead>
                <tr>
                  <th>#</th>
                  <th>Name</th>
                  <th>Forecast score</th>
                  <th>Resolved votes</th>
                </tr>
              </thead>
              <tbody>
                {forecasters.map((f, i) => (
                  <tr key={f.userId}>
                    <td>{i + 1}</td>
                    <td>
                      <NameWithBadges userId={f.userId} username={f.username} profileVisible={f.profileVisible} rank={i + 1} name={f.displayName} badges={[]} />
                    </td>
                    <td>{f.forecastScore.toFixed(1)}</td>
                    <td>{f.resolvedVoteCount}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}

      {range === "all" && categories.length > 0 && (
        <div className="card">
          <div className="question-card__row" style={{ marginTop: 0 }}>
            <h3 style={{ margin: 0 }}>C. Category leaderboard</h3>
            <select value={category} onChange={(e) => setCategory(e.target.value)}>
              {categories.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>
          <p className="muted-text" style={{ marginTop: -8, marginBottom: 12 }}>
            Accuracy within {category} specifically. Needs at least 5 resolved votes in this category to qualify.
          </p>
          {categoryBoard.length === 0 ? (
            <p className="muted-text">No one has qualified yet.</p>
          ) : (
            <table className="leaderboard-table">
              <thead>
                <tr>
                  <th>#</th>
                  <th>Name</th>
                  <th>Accuracy</th>
                  <th>Resolved votes</th>
                </tr>
              </thead>
              <tbody>
                {categoryBoard.map((a, i) => (
                  <tr key={a.userId}>
                    <td>{i + 1}</td>
                    <td>
                      <NameWithBadges userId={a.userId} username={a.username} profileVisible={a.profileVisible} rank={i + 1} name={a.displayName} badges={[]} />
                    </td>
                    <td>{a.accuracyScore.toFixed(1)}%</td>
                    <td>{a.resolvedVoteCount}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}
    </div>
  );
}
