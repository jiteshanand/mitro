import type { FastifyInstance } from "fastify";
import type {
  StreakDTO,
  PublicProfileDTO,
  PredictionHistoryEntryDTO,
  PredictionResult,
  ReferralStatsDTO,
} from "@predictor/shared";
import { prisma } from "../lib/prisma.js";
import { computeKarmaFor, isFoundingMember } from "./leaderboard.js";
import { computeForecastDetail, isScoredStatus } from "../lib/forecastStats.js";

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
  // (category breakdown, calibration, badges) — see computeForecastDetail.
  app.get("/users/:id/forecast-stats", async (request, reply) => {
    const { id } = request.params as { id: string };
    const user = await prisma.user.findUnique({ where: { id }, select: { id: true } });
    if (!user) return reply.code(404).send({ error: "User not found" });
    return computeForecastDetail(id, { excludeGroupQuestions: true });
  });

  app.get("/users/:id/public-profile", async (request, reply) => {
    const { id } = request.params as { id: string };
    const user = await prisma.user.findUnique({ where: { id }, select: { displayName: true, createdAt: true } });
    if (!user) return reply.code(404).send({ error: "User not found" });

    const [karma, foundingMember] = await Promise.all([computeKarmaFor(id), isFoundingMember(user)]);

    const dto: PublicProfileDTO = {
      ...karma,
      id,
      displayName: user.displayName,
      memberSince: user.createdAt.toISOString(),
      isFoundingMember: foundingMember,
    };
    return dto;
  });
}
