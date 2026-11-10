import { useEffect, useState } from "react";
import { useParams } from "react-router-dom";
import type { ForecastStatsDTO } from "@predictor/shared";
import { api } from "../lib/api.js";
import { ForecastStatsView } from "../components/ForecastStatsView.js";

export function PublicForecastStatsPage() {
  const { userId } = useParams<{ userId: string }>();
  const [stats, setStats] = useState<ForecastStatsDTO | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!userId) return;
    api
      .getForecastStats(userId)
      .then(setStats)
      .catch((err) => setError(err instanceof Error ? err.message : "Couldn't load these stats"));
  }, [userId]);

  if (error) return <p className="error-text">{error}</p>;
  if (!stats) return <p className="muted-text">Loading…</p>;

  return (
    <div>
      <h2>Forecast stats</h2>
      <ForecastStatsView stats={stats} />
    </div>
  );
}
