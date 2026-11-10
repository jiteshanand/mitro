import type { ForecastStatsDTO } from "@predictor/shared";
import { forecastBadgeLabels } from "../lib/badges.js";

export function ForecastStatsView({ stats }: { stats: ForecastStatsDTO }) {
  return (
    <div>
      <div className="stat-tiles">
        <div className="stat-tile">
          <div className="stat-tile__value">{stats.totalPredictions}</div>
          <div className="stat-tile__label">Total predictions</div>
        </div>
        <div className="stat-tile">
          <div className="stat-tile__value">{stats.resolvedPredictions}</div>
          <div className="stat-tile__label">Resolved</div>
        </div>
        <div className="stat-tile">
          <div className="stat-tile__value">{stats.correctPredictions}</div>
          <div className="stat-tile__label">Correct</div>
        </div>
        <div className="stat-tile">
          <div className="stat-tile__value">{stats.incorrectPredictions}</div>
          <div className="stat-tile__label">Incorrect</div>
        </div>
        <div className="stat-tile">
          <div className="stat-tile__value">{stats.cancelledPredictions}</div>
          <div className="stat-tile__label">Cancelled</div>
        </div>
      </div>

      <div className="card">
        <h3 style={{ marginTop: 0 }}>Overall</h3>
        <p>
          <strong>{stats.accuracyPct.toFixed(1)}%</strong> accurate ·{" "}
          <strong>{stats.forecastScore.toFixed(1)}</strong> forecast score (Brier-based)
        </p>
        {stats.badges.length > 0 && (
          <div className="badge-row">
            {forecastBadgeLabels(stats.badges).map((b) => (
              <span key={b} className="badge-pill">
                {b}
              </span>
            ))}
          </div>
        )}
      </div>

      {stats.categoryBreakdown.length > 0 && (
        <div className="card">
          <h3 style={{ marginTop: 0 }}>Category accuracy</h3>
          <table className="leaderboard-table">
            <thead>
              <tr>
                <th>Category</th>
                <th>Accuracy</th>
                <th>Resolved</th>
              </tr>
            </thead>
            <tbody>
              {stats.categoryBreakdown.map((c) => (
                <tr key={c.category}>
                  <td>{c.category}</td>
                  <td>{c.accuracyPct.toFixed(1)}%</td>
                  <td>{c.resolvedVoteCount}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {stats.calibration.length > 0 && (
        <div className="card">
          <h3 style={{ marginTop: 0 }}>Confidence calibration</h3>
          <p className="muted-text" style={{ marginTop: -8, marginBottom: 12 }}>
            Well-calibrated means your confidence roughly matches your actual hit rate — e.g. predictions made at
            80% confidence come true about 80% of the time.
          </p>
          <table className="leaderboard-table">
            <thead>
              <tr>
                <th>Confidence</th>
                <th>Avg confidence</th>
                <th>Actual accuracy</th>
                <th>Count</th>
              </tr>
            </thead>
            <tbody>
              {stats.calibration.map((b) => (
                <tr key={b.bucketLabel}>
                  <td>{b.bucketLabel}</td>
                  <td>{b.avgConfidence.toFixed(1)}%</td>
                  <td>{b.actualAccuracyPct.toFixed(1)}%</td>
                  <td>{b.count}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
