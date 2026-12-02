import type { Prisma } from "@prisma/client";
import type { StandingDTO } from "@predictor/shared";
import { prisma } from "./prisma.js";
import { computeResolvedOutcomes } from "./forecastStats.js";

export interface StandingsFilter {
  /** Only questions resolved in this window. */
  resolvedAt?: { gte?: Date; lt?: Date };
  flashOnly?: boolean;
}

/**
 * Points standings over one slice of resolved questions (a league, a circle, optionally a week or just flash rounds).
 * Ties go to the better hit rate, then the higher average confidence, then
 * whoever made their first call in that slice earliest.
 */
export async function computeStandings(
  scope: { leagueId: string } | { groupId: string },
  opts: { limit: number; userIds?: Set<string> } & StandingsFilter,
): Promise<StandingDTO[]> {
  const byUser = await computeResolvedOutcomes({ ...scope, resolvedAt: opts.resolvedAt, flashOnly: opts.flashOnly });
  const entries = [...byUser.entries()].filter(([userId]) => !opts.userIds || opts.userIds.has(userId));
  const questionWhere: Prisma.QuestionWhereInput = {
    ...("leagueId" in scope ? { leagueId: scope.leagueId, groupId: null } : { groupId: scope.groupId }),
    ...(opts.resolvedAt ? { resolvedAt: opts.resolvedAt } : {}),
    ...(opts.flashOnly ? { flashMinutes: { not: null } } : {}),
  };
  const firstCalls = await prisma.vote.groupBy({
    by: ["userId"],
    where: { userId: { in: entries.map(([userId]) => userId) }, question: questionWhere },
    _min: { createdAt: true },
  });
  const firstCallAt = new Map(firstCalls.map((f) => [f.userId, f._min.createdAt?.getTime() ?? Infinity]));

  const rows = entries.map(([userId, acc]) => ({
    userId,
    displayName: acc.displayName,
    points: acc.points,
    resolvedCalls: acc.total,
    hits: acc.correct,
    hitRatePct: Math.round((100 * acc.correct) / acc.total),
    avgConfidence: Math.round(acc.confidenceSum / acc.total),
    firstCallAt: firstCallAt.get(userId) ?? Infinity,
  }));
  rows.sort(
    (a, b) => b.points - a.points || b.hitRatePct - a.hitRatePct || b.avgConfidence - a.avgConfidence || a.firstCallAt - b.firstCallAt,
  );
  return rows.slice(0, opts.limit).map(({ firstCallAt: _first, ...row }, i) => ({ rank: i + 1, ...row }));
}
