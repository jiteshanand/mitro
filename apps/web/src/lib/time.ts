export function formatCloses(closesAt: string): string {
  const diffMs = new Date(closesAt).getTime() - Date.now();
  if (diffMs <= 0) return "Closed";

  const hours = Math.round(diffMs / (60 * 60 * 1000));
  if (hours < 1) return "Closes soon";
  if (hours < 24) return `Closes in ${hours}h`;

  const days = Math.round(hours / 24);
  return `Closes in ${days}d`;
}

/** Whole days until closesAt — used to flag "closing soon" urgency in the UI. */
export function daysUntilClose(closesAt: string): number {
  const diffMs = new Date(closesAt).getTime() - Date.now();
  return Math.ceil(diffMs / (24 * 60 * 60 * 1000));
}

export function formatTimeAgo(isoTimestamp: string): string {
  const diffMs = Date.now() - new Date(isoTimestamp).getTime();
  const minutes = Math.round(diffMs / (60 * 1000));
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes}m ago`;

  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours}h ago`;

  const days = Math.round(hours / 24);
  return `${days}d ago`;
}
