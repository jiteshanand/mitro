import { useEffect, useState } from "react";
import type { ForecastStatsDTO } from "@predictor/shared";
import { api } from "../lib/api.js";
import { ForecastStatsView } from "../components/ForecastStatsView.js";

export function MyForecastStatsPage() {
  const [stats, setStats] = useState<ForecastStatsDTO | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api
      .getMyForecastStats()
      .then(setStats)
      .catch((err) => setError(err instanceof Error ? err.message : "Failed to load your stats"));
  }, []);

  if (error) return <p className="error-text">{error}</p>;
  if (!stats) return <p className="muted-text">Loading…</p>;

  return (
    <div>
      <h2>My forecast stats</h2>
      <ForecastStatsView stats={stats} />
    </div>
  );
}
