// Shared so the leaderboard and the profile page can never compute badges
// differently for the same underlying numbers.

export function creatorBadges(rank: number, avgRating: number): string[] {
  const badges: string[] = [];
  if (rank <= 10) badges.push("Top 10 Asker");
  if (avgRating >= 4.5) badges.push("Highly Rated");
  return badges;
}

export function accuracyBadges(rank: number, accuracyScore: number): string[] {
  const badges: string[] = [];
  if (rank <= 10) badges.push("Top 10 Caller");
  if (accuracyScore >= 80) badges.push("Sharpshooter");
  return badges;
}

const FORECAST_BADGE_LABELS: Record<string, string> = {
  ORACLE: "🔮 Oracle",
  CONTRARIAN: "🦉 Contrarian",
  HOT_STREAK: "🔥 Hot Streak",
  DEEP_THINKER: "🧠 Deep Thinker",
  SPECIALIST: "🎯 Specialist",
};

export function forecastBadgeLabels(badges: string[]): string[] {
  return badges.map((b) => FORECAST_BADGE_LABELS[b] ?? b);
}
