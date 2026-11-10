import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../lib/api.js";

export function StreakBadge() {
  const [streak, setStreak] = useState<number | null>(null);

  useEffect(() => {
    api
      .getMyStreak()
      .then((s) => setStreak(s.currentStreak))
      .catch(() => {});
  }, []);

  // No reason to show a cold "🔥 0" badge to a new or inactive user.
  if (!streak) return null;

  return (
    <Link to="/me" className="streak-badge" title={`${streak}-day voting streak`}>
      🔥 {streak}
    </Link>
  );
}
