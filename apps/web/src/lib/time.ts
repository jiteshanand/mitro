export function formatCloses(closesAt: string): string {
  const diffMs = new Date(closesAt).getTime() - Date.now();
  if (diffMs <= 0) return "Closed";

  const hours = Math.round(diffMs / (60 * 60 * 1000));
  if (hours < 1) return "Closes soon";
  if (hours < 24) return `Closes in ${hours}h`;

  const days = Math.round(hours / 24);
  return `Closes in ${days}d`;
}

/** Like formatCloses, with hours and minutes inside two days ("Closes in 1d 8h"). */
export function closesInLabel(closesAt: string): string {
  const ms = new Date(closesAt).getTime() - Date.now();
  if (ms <= 0) return "Voting closed";
  const hours = Math.floor(ms / 3_600_000);
  if (hours < 1) return `Closes in ${Math.max(1, Math.round(ms / 60_000))}m`;
  if (hours < 48) return `Closes in ${Math.floor(hours / 24) ? `${Math.floor(hours / 24)}d ` : ""}${hours % 24}h`;
  return `Closes in ${Math.floor(hours / 24)}d`;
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

const IST_TIME_FMT = new Intl.DateTimeFormat("en-IN", {
  timeZone: "Asia/Kolkata",
  hour: "numeric",
  minute: "2-digit",
  hour12: true,
});

const IST_DATE_TIME_FMT = new Intl.DateTimeFormat("en-IN", {
  timeZone: "Asia/Kolkata",
  day: "numeric",
  month: "short",
  hour: "numeric",
  minute: "2-digit",
  hour12: true,
});

const IST_DAY_FMT = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Kolkata",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

export function isTodayIst(isoTimestamp: string): boolean {
  return IST_DAY_FMT.format(new Date(isoTimestamp)) === IST_DAY_FMT.format(new Date());
}

export function formatTimeIst(isoTimestamp: string): string {
  const d = new Date(isoTimestamp);
  return isTodayIst(isoTimestamp) ? `${IST_TIME_FMT.format(d)} IST` : `${IST_DATE_TIME_FMT.format(d)} IST`;
}
