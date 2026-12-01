import type { FastifyInstance } from "fastify";
import { Prisma } from "@prisma/client";
import { leagueSchema, updateLeagueSchema, type LeagueDetailDTO, type LeagueStandingDTO } from "@predictor/shared";
import { prisma } from "../lib/prisma.js";
import { optionalViewerId } from "../lib/questionAccess.js";
import { computeResolvedOutcomes } from "../lib/forecastStats.js";
import { leaguesToDtos, openLeagueQuestionWhere } from "../lib/leagues.js";
import { closeExpiredQuestions } from "./questions.js";

const STANDINGS_LIMIT = 50;

const isUniqueViolation = (err: unknown) => err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002";

export async function leagueRoutes(app: FastifyInstance): Promise<void> {
  const adminGuards = { preHandler: [app.authenticate, app.requireAdmin] };

  app.get("/leagues", async () => {
    await closeExpiredQuestions();
    const leagues = await prisma.league.findMany({ where: { isActive: true }, orderBy: [{ sortOrder: "asc" }, { name: "asc" }] });
    return leaguesToDtos(leagues);
  });

  app.get("/leagues/:slug", async (request, reply) => {
    const { slug } = request.params as { slug: string };
    const league = await prisma.league.findUnique({ where: { slug } });
    if (!league || !league.isActive) return reply.code(404).send({ error: "League not found" });
    await closeExpiredQuestions();

    const viewerId = await optionalViewerId(request);
    const openWhere = openLeagueQuestionWhere(league.id);
    const [[dto], activeCalls, totalVotes, myPicks] = await Promise.all([
      leaguesToDtos([league]),
      prisma.question.count({ where: openWhere }),
      prisma.vote.count({ where: { question: { leagueId: league.id, groupId: null } } }),
      viewerId ? prisma.vote.count({ where: { userId: viewerId, question: openWhere } }) : Promise.resolve(0),
    ]);
    const detail: LeagueDetailDTO = { ...dto, stats: { activeCalls, totalVotes, myPicks } };
    return detail;
  });

  app.get("/leagues/:slug/standings", async (request, reply) => {
    const { slug } = request.params as { slug: string };
    const league = await prisma.league.findUnique({ where: { slug }, select: { id: true, isActive: true } });
    if (!league || !league.isActive) return reply.code(404).send({ error: "League not found" });

    const byUser = await computeResolvedOutcomes({ leagueId: league.id });
    const userIds = [...byUser.keys()];
    // Last tie-breaker: whoever made their first call in this league earliest.
    const firstCalls = await prisma.vote.groupBy({
      by: ["userId"],
      where: { userId: { in: userIds }, question: { leagueId: league.id, groupId: null } },
      _min: { createdAt: true },
    });
    const firstCallAt = new Map(firstCalls.map((f) => [f.userId, f._min.createdAt?.getTime() ?? Infinity]));

    const rows = [...byUser.entries()].map(([userId, acc]) => ({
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
      (a, b) =>
        b.points - a.points ||
        b.hitRatePct - a.hitRatePct ||
        b.avgConfidence - a.avgConfidence ||
        a.firstCallAt - b.firstCallAt,
    );
    const standings: LeagueStandingDTO[] = rows.slice(0, STANDINGS_LIMIT).map(({ firstCallAt: _first, ...row }, i) => ({
      rank: i + 1,
      ...row,
    }));
    return standings;
  });

  app.get("/admin/leagues", adminGuards, async () => {
    const leagues = await prisma.league.findMany({ orderBy: [{ sortOrder: "asc" }, { name: "asc" }] });
    return leaguesToDtos(leagues);
  });

  app.post("/admin/leagues", adminGuards, async (request, reply) => {
    const body = leagueSchema.parse(request.body);
    try {
      const league = await prisma.league.create({ data: body });
      const [dto] = await leaguesToDtos([league]);
      return reply.code(201).send(dto);
    } catch (err) {
      if (isUniqueViolation(err)) return reply.code(409).send({ error: "A league with that URL already exists" });
      throw err;
    }
  });

  app.patch("/admin/leagues/:id", adminGuards, async (request, reply) => {
    const { id } = request.params as { id: string };
    const body = updateLeagueSchema.parse(request.body);
    const existing = await prisma.league.findUnique({ where: { id }, select: { id: true } });
    if (!existing) return reply.code(404).send({ error: "League not found" });
    try {
      const league = await prisma.league.update({ where: { id }, data: body });
      const [dto] = await leaguesToDtos([league]);
      return dto;
    } catch (err) {
      if (isUniqueViolation(err)) return reply.code(409).send({ error: "A league with that URL already exists" });
      throw err;
    }
  });
}
