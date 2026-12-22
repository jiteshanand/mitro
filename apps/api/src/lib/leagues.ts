import type { Prisma } from "@prisma/client";
import type { LeagueDTO, LeagueState, QuestionLeagueDTO } from "@mitro/shared";
import { prisma } from "./prisma.js";

export const questionLeagueSelect = { select: { id: true, slug: true, shortName: true } } as const;

/** Author, group and league — everything a question summary needs beyond its own columns. */
export const questionSummaryInclude = {
  author: true,
  group: { select: { name: true, inviteCode: true } },
  league: questionLeagueSelect,
} as const;

export function leagueToQuestionDto(league: QuestionLeagueDTO | null): QuestionLeagueDTO | null {
  return league ? { id: league.id, slug: league.slug, shortName: league.shortName } : null;
}

type LeagueRow = Prisma.LeagueGetPayload<object>;

export const openLeagueQuestionWhere = (leagueId: string): Prisma.QuestionWhereInput => ({
  leagueId,
  groupId: null,
  status: "OPEN",
  closesAt: { gt: new Date() },
});

const STATE_ORDER: Record<LeagueState, number> = {
  LIVE: 0,
  UPCOMING: 1,
  OFF_SEASON: 2,
  HIDDEN: 3,
};

export function sortLeaguesByState<T extends { state: LeagueState; sortOrder: number; name: string }>(rows: T[]): T[] {
  return [...rows].sort(
    (a, b) => STATE_ORDER[a.state] - STATE_ORDER[b.state] || a.sortOrder - b.sortOrder || a.name.localeCompare(b.name),
  );
}

export async function leaguesToDtos(leagues: LeagueRow[], viewerId?: string | null): Promise<LeagueDTO[]> {
  if (leagues.length === 0) return [];
  const ids = leagues.map((l) => l.id);
  const now = new Date();

  const [openStats, resolvedCounts, followCounts, viewerFollows] = await Promise.all([
    prisma.question.groupBy({
      by: ["leagueId"],
      where: { leagueId: { in: ids }, groupId: null, status: "OPEN", closesAt: { gt: now } },
      _count: { _all: true },
      _min: { closesAt: true },
    }),
    prisma.question.groupBy({
      by: ["leagueId"],
      where: { leagueId: { in: ids }, groupId: null, status: "RESOLVED", resolution: { not: null } },
      _count: { _all: true },
    }),
    prisma.leagueFollow.groupBy({
      by: ["leagueId"],
      where: { leagueId: { in: ids } },
      _count: { _all: true },
    }),
    viewerId
      ? prisma.leagueFollow.findMany({
          where: { userId: viewerId, leagueId: { in: ids } },
          select: { leagueId: true },
        })
      : Promise.resolve([]),
  ]);

  const openByLeague = new Map(openStats.map((c) => [c.leagueId, { count: c._count._all, nextClose: c._min.closesAt }]));
  const resolvedByLeague = new Map(resolvedCounts.map((c) => [c.leagueId, c._count._all]));
  const followersByLeague = new Map(followCounts.map((c) => [c.leagueId, c._count._all]));
  const followedSet = new Set(viewerFollows.map((f) => f.leagueId));

  return leagues.map((l) => {
    const open = openByLeague.get(l.id);
    return {
      id: l.id,
      slug: l.slug,
      shortName: l.shortName,
      name: l.name,
      category: l.category,
      season: l.season,
      tagline: l.tagline,
      state: l.state,
      seasonStartAt: l.seasonStartAt ? l.seasonStartAt.toISOString() : null,
      seasonEndAt: l.seasonEndAt ? l.seasonEndAt.toISOString() : null,
      isActive: l.isActive,
      sortOrder: l.sortOrder,
      openQuestionCount: open?.count ?? 0,
      resolvedQuestionCount: resolvedByLeague.get(l.id) ?? 0,
      nextCloseAt: open?.nextClose ? open.nextClose.toISOString() : null,
      followerCount: followersByLeague.get(l.id) ?? 0,
      isFollowing: followedSet.has(l.id),
    };
  });
}

/** A question may only be tagged into a league that exists and is not hidden/archived. */
export async function assertActiveLeague(leagueId: string | null | undefined): Promise<boolean> {
  if (!leagueId) return true;
  const league = await prisma.league.findUnique({ where: { id: leagueId }, select: { isActive: true, state: true } });
  return Boolean(league && league.isActive && league.state !== "HIDDEN" && league.state !== "OFF_SEASON");
}
