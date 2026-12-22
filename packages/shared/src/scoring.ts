/**
 * Mitro points: a Brier-style reward for calibration, multiplied up for
 * calling against the crowd.
 *
 * - Base: 200 × (0.25 − error²), floored at ±5, so a wrong call at 100%
 *   costs far more than a right one earns, which stops people spamming 100%.
 * - Beat-the-crowd: ×1.0 when 70%+ of the crowd already agreed with you at
 *   the time you voted, rising smoothly to ×2.0 for lonely, early calls.
 *   Only correct calls are multiplied.
 * - Receipts: +2 per upvote on your hot take, capped at +10, correct calls only.
 */
export interface PointsBreakdown {
  baseIfRight: number;
  baseIfWrong: number;
  /** Share of the crowd on your side when you voted, 1–99. */
  crowdPct: number;
  crowdMultiplier: number;
  receiptBonus: number;
  ifRight: number;
  ifWrong: number;
}

export function forecastPoints({
  confidence,
  crowdPct,
  receiptUpvotes = 0,
}: {
  confidence: number;
  crowdPct: number;
  receiptUpvotes?: number;
}): PointsBreakdown {
  const c = Math.min(100, Math.max(50, Math.round(confidence)));
  const p = c / 100;
  const crowd = Math.min(99, Math.max(1, Math.round(crowdPct)));

  const rawRight = Math.round(200 * (0.25 - (1 - p) ** 2));
  const rawWrong = Math.round(200 * (0.25 - p ** 2));
  const baseIfRight = c === 50 ? 5 : Math.max(5, rawRight);
  const baseIfWrong = c === 50 ? -5 : Math.min(-5, rawWrong);

  const crowdMultiplier = Number(Math.min(2, Math.max(1, 1 + (70 - crowd) / 55)).toFixed(2));
  const receiptBonus = Math.min(10, Math.max(0, receiptUpvotes) * 2);

  return {
    baseIfRight,
    baseIfWrong,
    crowdPct: crowd,
    crowdMultiplier,
    receiptBonus,
    ifRight: Math.round(baseIfRight * crowdMultiplier) + receiptBonus,
    ifWrong: baseIfWrong,
  };
}

export const FLASH_BONUS_MULTIPLIER = 1.25;

/** Points actually earned by one resolved prediction. A missing crowd share
 * (no record of the crowd at vote time) scores as an even 50/50 crowd.
 * Flash rooms earn a separate +25% (1.25×) bonus on correct calls. */
export function resolvedPoints({
  direction,
  confidence,
  resolution,
  crowdPct,
  receiptUpvotes = 0,
  isFlash = false,
}: {
  direction: "YES" | "NO";
  confidence: number;
  resolution: "YES" | "NO";
  crowdPct: number | null;
  receiptUpvotes?: number;
  isFlash?: boolean;
}): { points: number; basePoints: number; flashBonus: number; crowdMultiplier: number; correct: boolean } {
  const b = forecastPoints({ confidence, crowdPct: crowdPct ?? 50, receiptUpvotes });
  const correct = direction === resolution;
  const basePoints = correct ? b.ifRight : b.ifWrong;
  const flashBonus = correct && isFlash ? Math.round(b.ifRight * (FLASH_BONUS_MULTIPLIER - 1)) : 0;
  return {
    points: basePoints + flashBonus,
    basePoints,
    flashBonus,
    crowdMultiplier: correct ? b.crowdMultiplier : 1,
    correct,
  };
}

/** The share of the crowd currently backing `direction`, from the Yes-weighted %. */
export function crowdShareFor(direction: "YES" | "NO", yesWeightedPct: number): number {
  return direction === "YES" ? yesWeightedPct : 100 - yesWeightedPct;
}

const IST_OFFSET_MS = 330 * 60_000;
const WEEK_MS = 7 * 86_400_000;

/** Monday 00:00 IST of the week containing `now`; circle weekly challenges run Monday to Sunday, IST. */
export function istWeekStart(now: Date | number = Date.now()): Date {
  const ist = new Date(new Date(now).getTime() + IST_OFFSET_MS);
  const daysSinceMonday = (ist.getUTCDay() + 6) % 7;
  const mondayIst = Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth(), ist.getUTCDate() - daysSinceMonday);
  return new Date(mondayIst - IST_OFFSET_MS);
}

export const addWeeks = (d: Date, weeks: number) => new Date(d.getTime() + weeks * WEEK_MS);
