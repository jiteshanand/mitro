import type { Prisma } from "@prisma/client";
import type { LeagueDTO, QuestionLeagueDTO } from "@predictor/shared";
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

export async function leaguesToDtos(leagues: LeagueRow[]): Promise<LeagueDTO[]> {
  const counts = await prisma.question.groupBy({
    by: ["leagueId"],
    where: { leagueId: { in: leagues.map((l) => l.id) }, groupId: null, status: "OPEN", closesAt: { gt: new Date() } },
    _count: { _all: true },
  });
  const countByLeague = new Map(counts.map((c) => [c.leagueId, c._count._all]));
  return leagues.map((l) => ({
    id: l.id,
    slug: l.slug,
    shortName: l.shortName,
    name: l.name,
    category: l.category,
    season: l.season,
    tagline: l.tagline,
    isActive: l.isActive,
    sortOrder: l.sortOrder,
    openQuestionCount: countByLeague.get(l.id) ?? 0,
  }));
}

/** A question may only be tagged into a league that exists and is still active. */
export async function assertActiveLeague(leagueId: string | null | undefined): Promise<boolean> {
  if (!leagueId) return true;
  const league = await prisma.league.findUnique({ where: { id: leagueId }, select: { isActive: true } });
  return Boolean(league?.isActive);
}
