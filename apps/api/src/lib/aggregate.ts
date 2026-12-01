import { prisma } from "./prisma.js";
import { redis, aggregateCacheKey } from "./redis.js";
import { env } from "./env.js";
import { HIDDEN_SPLIT_MIN_VOTES } from "@predictor/shared";

export interface AggregateResult {
  yesWeightedPct: number;
  totalVotes: number;
}

export interface DirectionTally {
  direction: "YES" | "NO";
  confidenceSum: number;
  voteCount: number;
}

const lastSnapshotKey = (questionId: string) => `question:${questionId}:lastSnapshotAt`;

/** Pure aggregation formula: confidence-weighted share of YES votes, 0-100. Undefined (no votes) defaults to 50 (neutral). */
export function weighTally(tallies: DirectionTally[]): AggregateResult {
  let yesConfidence = 0;
  let totalConfidence = 0;
  let totalVotes = 0;

  for (const row of tallies) {
    totalConfidence += row.confidenceSum;
    totalVotes += row.voteCount;
    if (row.direction === "YES") yesConfidence += row.confidenceSum;
  }

  const yesWeightedPct = totalConfidence === 0 ? 50 : (yesConfidence / totalConfidence) * 100;
  return { yesWeightedPct, totalVotes };
}

/** What a viewer may see of the split: hidden-votes questions show a neutral 50 until enough people have called. */
export function visibleAggregate(aggregate: AggregateResult, hiddenVotes: boolean): AggregateResult & { splitHidden?: true } {
  if (!hiddenVotes || aggregate.totalVotes >= HIDDEN_SPLIT_MIN_VOTES) return aggregate;
  return { yesWeightedPct: 50, totalVotes: aggregate.totalVotes, splitHidden: true };
}

export async function computeAggregate(questionId: string): Promise<AggregateResult> {
  const grouped = await prisma.vote.groupBy({
    by: ["direction"],
    where: { questionId },
    _sum: { confidence: true },
    _count: { _all: true },
  });

  const tallies: DirectionTally[] = grouped.map((row) => ({
    direction: row.direction,
    confidenceSum: row._sum.confidence ?? 0,
    voteCount: row._count._all,
  }));

  const result = weighTally(tallies);
  await redis.set(aggregateCacheKey(questionId), JSON.stringify(result));
  return result;
}

export async function getCachedAggregate(questionId: string): Promise<AggregateResult> {
  const cached = await redis.get(aggregateCacheKey(questionId));
  if (cached) return JSON.parse(cached) as AggregateResult;
  return computeAggregate(questionId);
}

export async function maybeRecordSnapshot(
  questionId: string,
  aggregate: AggregateResult,
): Promise<{ timestamp: string; yesWeightedPct: number; totalVotes: number }> {
  const key = lastSnapshotKey(questionId);
  const lastAt = await redis.get(key);
  const now = Date.now();
  const due = !lastAt || now - Number(lastAt) >= env.snapshotThrottleMs;

  if (due) {
    const snapshot = await prisma.aggregateSnapshot.create({
      data: {
        questionId,
        yesWeightedPct: aggregate.yesWeightedPct,
        totalVotes: aggregate.totalVotes,
      },
    });
    await redis.set(key, String(now));
    return {
      timestamp: snapshot.timestamp.toISOString(),
      yesWeightedPct: snapshot.yesWeightedPct,
      totalVotes: snapshot.totalVotes,
    };
  }

  return { timestamp: new Date(now).toISOString(), ...aggregate };
}
