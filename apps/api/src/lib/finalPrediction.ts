import type { Prisma, PrismaClient } from "@prisma/client";

type Db = PrismaClient | Prisma.TransactionClient;

/** Freezes every current voter's direction/confidence into FinalPrediction,
 * the moment a question leaves OPEN. A no-op for any voter who already has
 * one — the unique (questionId, userId) constraint means this is always safe
 * to call more than once (e.g. the lazy-close sweep today, an admin resolve
 * tomorrow) without ever overwriting an existing snapshot. */
export async function lockFinalPredictions(db: Db, questionId: string): Promise<void> {
  const [votes, existing] = await Promise.all([
    db.vote.findMany({ where: { questionId }, select: { userId: true, direction: true, confidence: true, crowdPctAtVote: true } }),
    db.finalPrediction.findMany({ where: { questionId }, select: { userId: true } }),
  ]);
  if (votes.length === 0) return;

  const alreadyLocked = new Set(existing.map((e) => e.userId));
  const toLock = votes.filter((v) => !alreadyLocked.has(v.userId));
  if (toLock.length === 0) return;

  await db.finalPrediction.createMany({
    data: toLock.map((v) => ({
      questionId,
      userId: v.userId,
      direction: v.direction,
      confidence: v.confidence,
      crowdPctAtVote: v.crowdPctAtVote,
    })),
    skipDuplicates: true,
  });
}

export interface LockedPrediction {
  userId: string;
  direction: "YES" | "NO";
  confidence: number;
  crowdPctAtVote: number | null;
}

/** The scoring source of truth for a resolved question — locks any
 * not-yet-snapshotted voters first (covers a question resolved directly from
 * OPEN, bypassing the lazy-close sweep), then reads only from the frozen
 * table, never from the live Vote rows. */
export async function getLockedPredictions(db: Db, questionId: string): Promise<LockedPrediction[]> {
  await lockFinalPredictions(db, questionId);
  return db.finalPrediction.findMany({
    where: { questionId },
    select: { userId: true, direction: true, confidence: true, crowdPctAtVote: true },
  });
}
