import type { FastifyInstance } from "fastify";
import { Prisma } from "@prisma/client";
import { leagueSchema, updateLeagueSchema, type LeagueDetailDTO, type LeagueStandingDTO } from "@mitro/shared";
import { prisma } from "../lib/prisma.js";
import { optionalViewerId } from "../lib/questionAccess.js";
import { computeStandings } from "../lib/standings.js";
import { leaguesToDtos, openLeagueQuestionWhere, sortLeaguesByState } from "../lib/leagues.js";
import { closeExpiredQuestions } from "./questions.js";

const STANDINGS_LIMIT = 50;
const MIN_RESOLVED_FOR_FULL_LEAGUE_RANK = 5;

const isUniqueViolation = (err: unknown) => err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002";

export async function leagueRoutes(app: FastifyInstance): Promise<void> {
  const adminGuards = { preHandler: [app.authenticate, app.requireAdmin] };

  app.get("/leagues", async (request) => {
    await closeExpiredQuestions();
    const viewerId = await optionalViewerId(request);
    const leagues = await prisma.league.findMany({
      where: { state: { not: "HIDDEN" }, isActive: true },
      orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
    });
    const dtos = await leaguesToDtos(leagues, viewerId);
    // Off-season leagues with 0 real resolved results are treated as hidden (never show an empty archive).
    const visible = dtos.filter((l) => !(l.state === "OFF_SEASON" && l.resolvedQuestionCount === 0));
    return sortLeaguesByState(visible);
  });

  app.get("/leagues/:slug", async (request, reply) => {
    const { slug } = request.params as { slug: string };
    const league = await prisma.league.findUnique({ where: { slug } });
    if (!league || !league.isActive || league.state === "HIDDEN") {
      return reply.code(404).send({ error: "League not found" });
    }
    await closeExpiredQuestions();

    const viewerId = await optionalViewerId(request);
    const openWhere = openLeagueQuestionWhere(league.id);
    const [[dto], activeCalls, totalVotes, myPicks] = await Promise.all([
      leaguesToDtos([league], viewerId),
      prisma.question.count({ where: openWhere }),
      prisma.vote.count({ where: { question: { leagueId: league.id, groupId: null } } }),
      viewerId ? prisma.vote.count({ where: { userId: viewerId, question: openWhere } }) : Promise.resolve(0),
    ]);
    if (dto.state === "OFF_SEASON" && dto.resolvedQuestionCount === 0) {
      return reply.code(404).send({ error: "League not found" });
    }
    const detail: LeagueDetailDTO = { ...dto, stats: { activeCalls, totalVotes, myPicks } };
    return detail;
  });

  app.get("/leagues/:slug/standings", async (request, reply) => {
    const { slug } = request.params as { slug: string };
    const league = await prisma.league.findUnique({ where: { slug }, select: { id: true, isActive: true, state: true } });
    if (!league || !league.isActive || league.state === "HIDDEN") {
      return reply.code(404).send({ error: "League not found" });
    }
    // Upcoming leagues never display a standings table.
    if (league.state === "UPCOMING") return [];

    const viewerId = await optionalViewerId(request);
    const raw = await computeStandings({ leagueId: league.id }, { limit: STANDINGS_LIMIT });
    if (raw.length === 0) return [];

    const users = await prisma.user.findMany({
      where: { id: { in: raw.map((r) => r.userId) } },
      select: { id: true, username: true, profileVisibility: true },
    });
    const userById = new Map(users.map((u) => [u.id, u]));

    const standings: LeagueStandingDTO[] = raw.map((r) => {
      const u = userById.get(r.userId);
      const isSelf = viewerId === r.userId;
      const isPrivate = u?.profileVisibility === "PRIVATE" && !isSelf;
      const canLink = isSelf || u?.profileVisibility === "PUBLIC" || (u?.profileVisibility === "MEMBERS_ONLY" && Boolean(viewerId));
      return {
        ...r,
        displayName: isPrivate ? "Anonymous member" : r.displayName,
        username: canLink ? (u?.username ?? null) : null,
        profileVisible: canLink,
        earlySample: r.resolvedCalls < MIN_RESOLVED_FOR_FULL_LEAGUE_RANK,
      };
    });
    return standings;
  });

  app.post("/leagues/:slug/follow", { preHandler: app.authenticate }, async (request, reply) => {
    const { slug } = request.params as { slug: string };
    const userId = request.authUser!.sub;
    const league = await prisma.league.findUnique({ where: { slug }, select: { id: true, state: true, isActive: true } });
    if (!league || !league.isActive || league.state === "HIDDEN") {
      return reply.code(404).send({ error: "League not found" });
    }
    await prisma.leagueFollow.upsert({
      where: { leagueId_userId: { leagueId: league.id, userId } },
      create: { leagueId: league.id, userId },
      update: {},
    });
    const followerCount = await prisma.leagueFollow.count({ where: { leagueId: league.id } });
    return { following: true, followerCount };
  });

  app.delete("/leagues/:slug/follow", { preHandler: app.authenticate }, async (request, reply) => {
    const { slug } = request.params as { slug: string };
    const userId = request.authUser!.sub;
    const league = await prisma.league.findUnique({ where: { slug }, select: { id: true } });
    if (!league) return reply.code(404).send({ error: "League not found" });
    await prisma.leagueFollow.deleteMany({ where: { leagueId: league.id, userId } });
    const followerCount = await prisma.leagueFollow.count({ where: { leagueId: league.id } });
    return { following: false, followerCount };
  });

  app.get("/admin/leagues", adminGuards, async () => {
    const leagues = await prisma.league.findMany({ orderBy: [{ sortOrder: "asc" }, { name: "asc" }] });
    return sortLeaguesByState(await leaguesToDtos(leagues));
  });

  app.post("/admin/leagues", adminGuards, async (request, reply) => {
    const body = leagueSchema.parse(request.body);
    try {
      const league = await prisma.league.create({
        data: {
          ...body,
          isActive: body.state !== "HIDDEN" && body.isActive,
          seasonStartAt: body.seasonStartAt ? new Date(body.seasonStartAt) : null,
          seasonEndAt: body.seasonEndAt ? new Date(body.seasonEndAt) : null,
        },
      });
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
    const existing = await prisma.league.findUnique({ where: { id }, select: { id: true, state: true, isActive: true } });
    if (!existing) return reply.code(404).send({ error: "League not found" });
    const nextState = body.state ?? existing.state;
    try {
      const league = await prisma.league.update({
        where: { id },
        data: {
          ...(body.slug !== undefined ? { slug: body.slug } : {}),
          ...(body.shortName !== undefined ? { shortName: body.shortName } : {}),
          ...(body.name !== undefined ? { name: body.name } : {}),
          ...(body.category !== undefined ? { category: body.category } : {}),
          ...(body.season !== undefined ? { season: body.season } : {}),
          ...(body.tagline !== undefined ? { tagline: body.tagline } : {}),
          ...(body.sortOrder !== undefined ? { sortOrder: body.sortOrder } : {}),
          ...(body.state !== undefined ? { state: body.state, isActive: body.state !== "HIDDEN" } : {}),
          ...(body.isActive !== undefined && body.state === undefined
            ? { isActive: body.isActive, state: body.isActive ? (existing.state === "HIDDEN" ? "UPCOMING" : existing.state) : "HIDDEN" }
            : {}),
          ...(body.seasonStartAt !== undefined ? { seasonStartAt: body.seasonStartAt ? new Date(body.seasonStartAt) : null } : {}),
          ...(body.seasonEndAt !== undefined ? { seasonEndAt: body.seasonEndAt ? new Date(body.seasonEndAt) : null } : {}),
          ...(nextState === "HIDDEN" ? { isActive: false } : {}),
        },
      });
      const [dto] = await leaguesToDtos([league]);
      return dto;
    } catch (err) {
      if (isUniqueViolation(err)) return reply.code(409).send({ error: "A league with that URL already exists" });
      throw err;
    }
  });
}
