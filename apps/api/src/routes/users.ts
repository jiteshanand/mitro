import type { FastifyInstance, FastifyRequest } from "fastify";
import {
  outcomeLabel,
  updateProfilePrivacySchema,
  type StreakDTO,
  type PublicProfileDTO,
  type ProfilePrivacyDTO,
  type ProfileRecentCallDTO,
  type ProfileOpenCallDTO,
  type PredictionHistoryEntryDTO,
  type PredictionResult,
  type ReferralStatsDTO,
} from "@mitro/shared";
import { prisma } from "../lib/prisma.js";
import { notifyNewFollower } from "../lib/notify.js";
import { isBlockedEitherWay } from "../lib/safety.js";
import type { JwtPayload } from "../lib/auth-plugin.js";
import { computeKarmaFor, isFoundingMember } from "./leaderboard.js";
import { computeForecastDetail, isScoredStatus } from "../lib/forecastStats.js";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function optionalViewer(request: FastifyRequest): Promise<string | null> {
  if (!request.headers.authorization) return null;
  try {
    return (await request.jwtVerify<JwtPayload>()).sub;
  } catch {
    return null;
  }
}

async function resolveUserByIdOrUsername(idOrUsername: string) {
  const key = idOrUsername.trim();
  if (!key) return null;
  const select = {
    id: true,
    displayName: true,
    username: true,
    createdAt: true,
    region: true,
    preferredLanguage: true,
    points: true,
    profileVisibility: true,
    showCity: true,
    showRecentResolved: true,
    showOpenCalls: true,
    showCirclesCount: true,
  } as const;
  if (UUID_RE.test(key)) {
    return prisma.user.findUnique({ where: { id: key }, select });
  }
  return prisma.user.findUnique({ where: { username: key.toLowerCase() }, select });
}

function restrictionFor(visibility: "PUBLIC" | "MEMBERS_ONLY" | "PRIVATE", targetId: string, viewerId: string | null): "PRIVATE" | "MEMBERS_ONLY" | null {
  if (viewerId === targetId) return null;
  if (visibility === "PRIVATE") return "PRIVATE";
  if (visibility === "MEMBERS_ONLY" && !viewerId) return "MEMBERS_ONLY";
  return null;
}

function computeStreakDays(dates: Date[]): number {
  const dayNumbers = Array.from(new Set(dates.map((d) => toIstDayNumber(d)))).sort((a, b) => b - a);
  const todayNum = toIstDayNumber(new Date());
  if (dayNumbers.length === 0 || (dayNumbers[0] !== todayNum && dayNumbers[0] !== todayNum - 1)) return 0;
  let streak = 1;
  for (let i = 1; i < dayNumbers.length; i++) {
    if (dayNumbers[i] === dayNumbers[i - 1] - 1) streak++;
    else break;
  }
  return streak;
}

const DAY_MS = 24 * 60 * 60 * 1000;
const WEEKLY_TARGET = 3;

// Streak days roll over at midnight IST (UTC+5:30, no DST), not midnight UTC
// — otherwise an Indian user's "day" would end at 5:30 AM.
const IST_OFFSET_MS = (5 * 60 + 30) * 60 * 1000;

function toIstDayNumber(d: Date): number {
  return Math.floor((d.getTime() + IST_OFFSET_MS) / DAY_MS);
}

export async function userRoutes(app: FastifyInstance): Promise<void> {
  app.get("/users/me/streak", { preHandler: app.authenticate }, async (request) => {
    const userId = request.authUser!.sub;

    const votes = await prisma.vote.findMany({
      where: { userId },
      select: { createdAt: true },
      orderBy: { createdAt: "desc" },
    });

    // Distinct calendar days (IST) the user voted on, newest first.
    const dayNumbers = Array.from(new Set(votes.map((v) => toIstDayNumber(v.createdAt)))).sort((a, b) => b - a);

    const todayNum = toIstDayNumber(new Date());
    const votedToday = dayNumbers.length > 0 && dayNumbers[0] === todayNum;

    // A streak isn't broken until a full day passes with no vote, so it's still
    // "alive" if the most recent vote was yesterday, not just today.
    let currentStreak = 0;
    if (dayNumbers.length > 0 && (dayNumbers[0] === todayNum || dayNumbers[0] === todayNum - 1)) {
      currentStreak = 1;
      for (let i = 1; i < dayNumbers.length; i++) {
        if (dayNumbers[i - 1] - dayNumbers[i] === 1) currentStreak++;
        else break;
      }
    }

    let longestStreak = 0;
    let run = 0;
    for (let i = 0; i < dayNumbers.length; i++) {
      run = i === 0 || dayNumbers[i - 1] - dayNumbers[i] === 1 ? run + 1 : 1;
      longestStreak = Math.max(longestStreak, run);
    }

    // Weeks start Monday 00:00 IST; IST day 0 (1 Jan 1970) was a Thursday.
    const weekStartDay = todayNum - ((todayNum + 3) % 7);
    const weeklyCalls = votes.filter((v) => toIstDayNumber(v.createdAt) >= weekStartDay).length;

    const dto: StreakDTO = { currentStreak, longestStreak, votedToday, weeklyCalls, weeklyTarget: WEEKLY_TARGET };
    return dto;
  });

  // Strictly self-view — there is deliberately no equivalent route taking a
  // :userId param. Per-vote history (what someone predicted, and when they
  // changed their mind) is private; only the aggregate karma numbers on
  // /users/:id/public-profile are ever shown about another user.
  app.get("/users/me/predictions", { preHandler: app.authenticate }, async (request) => {
    const userId = request.authUser!.sub;

    const votes = await prisma.vote.findMany({
      where: { userId },
      include: { question: { include: { group: { select: { name: true } } } } },
      orderBy: { createdAt: "desc" },
    });

    const changeCounts = new Map(
      (
        await prisma.voteEvent.groupBy({
          by: ["questionId"],
          where: { userId },
          _count: { _all: true },
        })
      ).map((row) => [row.questionId, row._count._all]),
    );

    // Latest score version per question (a dispute correction supersedes the original).
    const scoreByQuestion = new Map<string, number>();
    for (const row of await prisma.predictionScore.findMany({
      where: { userId },
      orderBy: { version: "asc" },
      select: { questionId: true, score: true },
    })) {
      scoreByQuestion.set(row.questionId, row.score);
    }

    const entries: PredictionHistoryEntryDTO[] = votes.map((v) => {
      const q = v.question;
      let result: PredictionResult;
      if (isScoredStatus(q.status) && q.resolution) {
        result = v.direction === q.resolution ? "CORRECT" : "INCORRECT";
      } else if (q.status === "REJECTED" || q.status === "WITHDRAWN") {
        result = "CANCELLED";
      } else {
        result = "PENDING";
      }

      return {
        questionId: q.id,
        title: q.title,
        outcomes: { type: q.type, optionA: q.optionA, optionB: q.optionB },
        category: q.category,
        groupId: q.groupId,
        groupName: q.group?.name ?? null,
        questionStatus: q.status,
        direction: v.direction,
        confidence: v.confidence,
        firstCastAt: v.createdAt.toISOString(),
        lastUpdatedAt: v.updatedAt.toISOString(),
        changeCount: Math.max(0, (changeCounts.get(q.id) ?? 1) - 1),
        hotTake: v.hotTake,
        score: result === "CORRECT" || result === "INCORRECT" ? (scoreByQuestion.get(q.id) ?? null) : null,
        resolution: q.resolution,
        resolutionNote: q.resolutionNote,
        resolutionSourceUrl: q.resolutionSourceUrl,
        result,
      };
    });

    return entries;
  });

  // Lightweight by design: click counts are a raw hit counter (not
  // unique-visitor deduped), and signup/first-prediction counts are derived
  // live from `referredByUserId` rather than maintained separately, so they
  // can never drift out of sync with who actually signed up or voted.
  app.get("/users/me/referrals", { preHandler: app.authenticate }, async (request, reply) => {
    const userId = request.authUser!.sub;
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: { referralCode: true, referralClickCount: true },
    });
    if (!user?.referralCode) return reply.code(404).send({ error: "No referral code yet" });

    const [signupCount, firstPredictionCount] = await Promise.all([
      prisma.user.count({ where: { referredByUserId: userId } }),
      prisma.user.count({ where: { referredByUserId: userId, votes: { some: {} } } }),
    ]);

    const dto: ReferralStatsDTO = {
      referralCode: user.referralCode,
      clickCount: user.referralClickCount,
      signupCount,
      firstPredictionCount,
    };
    return dto;
  });

  app.get("/users/me/forecast-stats", { preHandler: app.authenticate }, async (request) => {
    return computeForecastDetail(request.authUser!.sub);
  });

  // Public-safe: excludes private-group predictions from every aggregate
  // (category breakdown, calibration, badges) and respects profile visibility.
  app.get("/users/:id/forecast-stats", async (request, reply) => {
    const { id } = request.params as { id: string };
    const viewerId = await optionalViewer(request);
    const user = await resolveUserByIdOrUsername(id);
    if (!user) return reply.code(404).send({ error: "User not found" });
    const restricted = restrictionFor(user.profileVisibility, user.id, viewerId);
    if (restricted) return reply.code(403).send({ error: restricted === "PRIVATE" ? "This profile is private" : "Log in to view this profile" });
    return computeForecastDetail(user.id, { excludeGroupQuestions: true });
  });

  app.get("/users/me/privacy", { preHandler: app.authenticate }, async (request) => {
    const userId = request.authUser!.sub;
    const u = await prisma.user.findUnique({
      where: { id: userId },
      select: {
        username: true,
        profileVisibility: true,
        showCity: true,
        showRecentResolved: true,
        showOpenCalls: true,
        showCirclesCount: true,
      },
    });
    return {
      username: u?.username ?? null,
      profileVisibility: u?.profileVisibility ?? "MEMBERS_ONLY",
      showCity: u?.showCity ?? false,
      showRecentResolved: u?.showRecentResolved ?? true,
      showOpenCalls: u?.showOpenCalls ?? false,
      showCirclesCount: u?.showCirclesCount ?? false,
    } satisfies ProfilePrivacyDTO;
  });

  app.patch("/users/me/privacy", { preHandler: app.authenticate }, async (request, reply) => {
    const userId = request.authUser!.sub;
    const raw = request.body as Record<string, unknown>;
    // Treat empty string username as clearing it (null).
    if (typeof raw?.username === "string" && raw.username.trim() === "") raw.username = null;
    const body = updateProfilePrivacySchema.parse(raw);

    if (body.username) {
      const taken = await prisma.user.findUnique({ where: { username: body.username }, select: { id: true } });
      if (taken && taken.id !== userId) {
        return reply.code(409).send({ error: "That username is already taken" });
      }
    }

    const updated = await prisma.user.update({
      where: { id: userId },
      data: {
        ...(body.username !== undefined ? { username: body.username } : {}),
        ...(body.profileVisibility !== undefined ? { profileVisibility: body.profileVisibility } : {}),
        ...(body.showCity !== undefined ? { showCity: body.showCity } : {}),
        ...(body.showRecentResolved !== undefined ? { showRecentResolved: body.showRecentResolved } : {}),
        ...(body.showOpenCalls !== undefined ? { showOpenCalls: body.showOpenCalls } : {}),
        ...(body.showCirclesCount !== undefined ? { showCirclesCount: body.showCirclesCount } : {}),
      },
      select: {
        username: true,
        profileVisibility: true,
        showCity: true,
        showRecentResolved: true,
        showOpenCalls: true,
        showCirclesCount: true,
      },
    });
    return updated satisfies ProfilePrivacyDTO;
  });

  app.post("/users/:id/follow", { preHandler: app.authenticate }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const followerId = request.authUser!.sub;
    const target = await resolveUserByIdOrUsername(id);
    if (!target) return reply.code(404).send({ error: "User not found" });
    if (target.id === followerId) return reply.code(400).send({ error: "You can't follow yourself" });
    if (target.profileVisibility === "PRIVATE") return reply.code(403).send({ error: "This profile is private" });
    if (await isBlockedEitherWay(followerId, target.id)) {
      return reply.code(403).send({ error: "Unable to follow this user" });
    }

    const existingFollow = await prisma.userFollow.findUnique({
      where: { followerId_followeeId: { followerId, followeeId: target.id } },
      select: { id: true },
    });
    if (!existingFollow) {
      await prisma.userFollow.create({ data: { followerId, followeeId: target.id } });
      const follower = await prisma.user.findUnique({
        where: { id: followerId },
        select: { id: true, displayName: true, username: true, profileVisibility: true },
      });
      if (follower) {
        void notifyNewFollower(
          follower.id,
          follower.displayName,
          follower.username ?? follower.id,
          follower.profileVisibility === "PRIVATE",
          target.id,
        ).catch(() => {});
      }
    }
    const followerCount = await prisma.userFollow.count({ where: { followeeId: target.id } });
    return { following: true, followerCount };
  });

  app.delete("/users/:id/follow", { preHandler: app.authenticate }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const followerId = request.authUser!.sub;
    const target = await resolveUserByIdOrUsername(id);
    if (!target) return reply.code(404).send({ error: "User not found" });

    await prisma.userFollow.deleteMany({ where: { followerId, followeeId: target.id } });
    const followerCount = await prisma.userFollow.count({ where: { followeeId: target.id } });
    return { following: false, followerCount };
  });

  app.get("/users/:id/public-profile", async (request, reply) => {
    const { id } = request.params as { id: string };
    const viewerId = await optionalViewer(request);
    const user = await resolveUserByIdOrUsername(id);
    if (!user) return reply.code(404).send({ error: "User not found" });

    const restricted = restrictionFor(user.profileVisibility, user.id, viewerId);
    if (restricted) {
      // Never leak stats, calls, city, or circle counts when profile is private or members-only to a guest.
      const empty: PublicProfileDTO = {
        id: user.id,
        displayName: "",
        username: null,
        memberSince: "",
        restricted,
        isFoundingMember: false,
        creator: { qualifies: false, rank: null, score: 0, questionCount: 0, avgRating: 0 },
        accuracy: { qualifies: false, rank: null, accuracyScore: 0, resolvedVoteCount: 0, forecastScore: 0, forecastRank: null },
      };
      return empty;
    }

    const isSelf = viewerId === user.id;
    const [
      karma,
      foundingMember,
      forecastDetail,
      publicVotes,
      resolvedPublicVotes,
      openVoteRows,
      circlesCount,
      followerCount,
      followingCount,
      followRow,
      circleWinNotif,
    ] = await Promise.all([
      computeKarmaFor(user.id),
      isFoundingMember(user),
      computeForecastDetail(user.id, { excludeGroupQuestions: true }),
      prisma.vote.findMany({
        where: { userId: user.id, question: { groupId: null } },
        select: { confidence: true, createdAt: true },
      }),
      // Single source of truth for resolvedCalls, correctCalls, hitRate, AND recentResolvedCalls
      // so every number on the profile page is guaranteed 100% consistent.
      prisma.vote.findMany({
        where: { userId: user.id, question: { groupId: null, status: "RESOLVED", resolution: { not: null } } },
        include: {
          question: {
            select: { id: true, title: true, category: true, type: true, optionA: true, optionB: true, resolution: true, resolvedAt: true },
          },
        },
        orderBy: { question: { resolvedAt: "desc" } },
      }),
      // Respect showOpenCalls strictly (even for owner preview) so toggles reflect immediately.
      user.showOpenCalls
        ? prisma.vote.findMany({
            where: { userId: user.id, question: { groupId: null, status: "OPEN", closesAt: { gt: new Date() } } },
            include: {
              question: { select: { id: true, title: true, category: true, type: true, optionA: true, optionB: true, closesAt: true } },
            },
            orderBy: { createdAt: "desc" },
            take: 6,
          })
        : Promise.resolve([]),
      user.showCirclesCount ? prisma.groupMember.count({ where: { userId: user.id } }) : Promise.resolve(null),
      prisma.userFollow.count({ where: { followeeId: user.id } }),
      prisma.userFollow.count({ where: { followerId: user.id } }),
      viewerId && !isSelf
        ? prisma.userFollow.findUnique({ where: { followerId_followeeId: { followerId: viewerId, followeeId: user.id } } })
        : Promise.resolve(null),
      prisma.notification.findFirst({
        where: { userId: user.id, type: "CIRCLE_WEEKLY_WINNER", message: { startsWith: "👑 You won" } },
        select: { id: true },
      }),
    ]);

    const recentResolvedRows = user.showRecentResolved ? resolvedPublicVotes.slice(0, 10) : [];

    // Fetch exact PredictionScore.points for recent resolved public calls.
    const recentIds = recentResolvedRows.map((r) => r.question.id);
    const scoreRows =
      recentIds.length > 0
        ? await prisma.predictionScore.findMany({
            where: { userId: user.id, questionId: { in: recentIds } },
            orderBy: { version: "desc" },
            select: { questionId: true, points: true },
          })
        : [];
    const pointsByQ = new Map<string, number | null>();
    for (const s of scoreRows) {
      if (!pointsByQ.has(s.questionId)) pointsByQ.set(s.questionId, s.points);
    }

    const recentResolvedCalls: ProfileRecentCallDTO[] = recentResolvedRows.map((r) => ({
      questionId: r.question.id,
      title: r.question.title,
      category: r.question.category,
      outcome: r.question.resolution!,
      outcomeLabel: outcomeLabel(r.question, r.question.resolution!),
      userDirection: r.direction,
      userPickLabel: outcomeLabel(r.question, r.direction),
      correct: r.direction === r.question.resolution,
      points: pointsByQ.get(r.question.id) ?? null,
      resolvedAt: (r.question.resolvedAt ?? new Date()).toISOString(),
    }));

    const openCalls: ProfileOpenCallDTO[] = openVoteRows.map((v) => ({
      questionId: v.question.id,
      title: v.question.title,
      category: v.question.category,
      direction: v.direction,
      pickLabel: outcomeLabel(v.question, v.direction),
      closesAt: v.question.closesAt.toISOString(),
    }));

    const totalCalls = publicVotes.length;
    const resolvedCalls = resolvedPublicVotes.length;
    const correctCalls = resolvedPublicVotes.filter((r) => r.direction === r.question.resolution).length;
    const hitRate = resolvedCalls > 0 ? Math.round((100 * correctCalls) / resolvedCalls) : null;
    const avgConfidence =
      totalCalls > 0 ? Math.round(publicVotes.reduce((sum, v) => sum + v.confidence, 0) / totalCalls) : null;
    const currentStreak = computeStreakDays(publicVotes.map((v) => v.createdAt));

    const bestCatRow = [...forecastDetail.categoryBreakdown]
      .filter((c) => c.resolvedVoteCount >= 1)
      .sort((a, b) => b.accuracyPct - a.accuracyPct || b.resolvedVoteCount - a.resolvedVoteCount)[0];
    const bestCategory = bestCatRow ? bestCatRow.category : null;

    let calibrationNote: string | null = null;
    if (resolvedCalls >= 10 && avgConfidence !== null && hitRate !== null) {
      const gap = Math.abs(avgConfidence - hitRate);
      calibrationNote =
        gap <= 8
          ? "Well-calibrated: confidence closely matches real hit rate."
          : avgConfidence > hitRate
            ? "Slightly overconfident: average confidence runs above hit rate."
            : "Underconfident: calls hit more often than stated confidence.";
    }

    const badges: string[] = [];
    if (totalCalls >= 1) badges.push("🎯 First call");
    if (currentStreak >= 7) badges.push("🔥 7-day streak");
    if (circleWinNotif) badges.push("👑 Circle winner");
    if (karma.accuracy.rank !== null && karma.accuracy.rank <= 10) badges.push("🏆 Top 10");
    if (resolvedCalls >= 10 && hitRate !== null && hitRate >= 65) badges.push("⚡ Sharp caller");

    const dto: PublicProfileDTO = {
      ...karma,
      id: user.id,
      displayName: user.displayName,
      username: user.username,
      memberSince: user.createdAt.toISOString(),
      isFoundingMember: foundingMember,
      profileVisibility: user.profileVisibility,
      city: user.showCity ? user.region : null,
      language: user.showCity ? user.preferredLanguage : null,
      circlesCount,
      followerCount,
      followingCount,
      isFollowing: Boolean(followRow),
      trackRecord: {
        totalCalls,
        resolvedCalls,
        correctCalls,
        hitRate,
        points: user.points,
        currentStreak,
        bestCategory,
        avgConfidence,
        calibrationNote,
        badges,
      },
      recentResolvedCalls,
      openCalls,
    };
    return dto;
  });
}
