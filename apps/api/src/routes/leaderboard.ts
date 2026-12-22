import type { FastifyInstance, FastifyRequest } from "fastify";
import type { JwtPayload } from "../lib/auth-plugin.js";
import type {
  CreatorLeaderboardEntryDTO,
  AccuracyLeaderboardEntryDTO,
  ForecasterLeaderboardEntryDTO,
  MyKarmaDTO,
  PointsLeaderboardEntryDTO,
} from "@mitro/shared";
import { prisma } from "../lib/prisma.js";
import { env } from "../lib/env.js";
import { computeResolvedOutcomes } from "../lib/forecastStats.js";

const MIN_QUESTIONS_FOR_CREATOR_BOARD = 3;
// Spec-mandated minimum for the main Accuracy and Forecaster leaderboards —
// below this, a handful of lucky calls would look identical to genuine skill.
const MIN_RESOLVED_VOTES_FOR_MAIN_BOARD = 20;
const MIN_RESOLVED_VOTES_FOR_CATEGORY_BOARD = 5;
// Lower bars for the "this week" view are deliberate: the whole point of a
// weekly board is giving a newcomer who just showed up something they can
// actually qualify for, rather than the same all-time threshold.
const MIN_QUESTIONS_FOR_WEEKLY_CREATOR_BOARD = 1;
const MIN_RESOLVED_VOTES_FOR_WEEKLY_ACCURACY = 2;
const NEUTRAL_RATING = 3;
const WEEK_MS = 7 * 24 * 60 * 60 * 1000;

export type LeaderboardRange = "all" | "week";

function parseRange(query: unknown): LeaderboardRange {
  return (query as { range?: string })?.range === "week" ? "week" : "all";
}

interface CreatorAccumulator {
  displayName: string;
  score: number;
  questionCount: number;
  ratingSum: number;
}

/** Shared by the public creator leaderboard and the "my karma" endpoint, so the
 * two never compute the score differently. Returns every author, unfiltered —
 * callers apply the qualification threshold themselves. `since` scopes it to
 * only questions created on/after that date, for the weekly view. `groupId`
 * scopes it to one private group's questions instead of the public feed —
 * omitting it (the default) means public questions only, since a group's
 * creator score must never leak into the public leaderboard. */
export async function computeCreatorScores(opts?: { since?: Date; groupId?: string }): Promise<Map<string, CreatorAccumulator>> {
  const questions = await prisma.question.findMany({
    where: {
      status: { in: ["OPEN", "CLOSED", "RESOLVED"] },
      groupId: opts?.groupId ?? null,
      ...(opts?.since ? { createdAt: { gte: opts.since } } : {}),
    },
    select: {
      id: true,
      authorId: true,
      author: { select: { displayName: true } },
      _count: { select: { votes: true } },
    },
  });

  // An author's own rating of their question never counts toward their score.
  const authorByQuestion = new Map(questions.map((q) => [q.id, q.authorId]));
  const ratings = await prisma.questionRating.findMany({
    where: { questionId: { in: questions.map((q) => q.id) } },
    select: { questionId: true, userId: true, rating: true },
  });
  const ratingTotals = new Map<string, { sum: number; count: number }>();
  for (const r of ratings) {
    if (r.userId === authorByQuestion.get(r.questionId)) continue;
    const t = ratingTotals.get(r.questionId) ?? { sum: 0, count: 0 };
    t.sum += r.rating;
    t.count += 1;
    ratingTotals.set(r.questionId, t);
  }
  const avgRatingByQuestion = new Map(Array.from(ratingTotals, ([id, t]) => [id, t.sum / t.count]));

  const byAuthor = new Map<string, CreatorAccumulator>();

  for (const q of questions) {
    const avgRating = avgRatingByQuestion.get(q.id) ?? NEUTRAL_RATING;
    const contribution = avgRating * Math.log(2 + q._count.votes);

    const existing = byAuthor.get(q.authorId);
    if (existing) {
      existing.score += contribution;
      existing.questionCount += 1;
      existing.ratingSum += avgRating;
    } else {
      byAuthor.set(q.authorId, {
        displayName: q.author.displayName,
        score: contribution,
        questionCount: 1,
        ratingSum: avgRating,
      });
    }
  }

  return byAuthor;
}

/** Counts users who signed up on/before this one — i.e. this user's signup
 * rank — and checks it against the configurable launch-window cutoff. */
export async function isFoundingMember(user: { createdAt: Date }): Promise<boolean> {
  const rank = await prisma.user.count({ where: { createdAt: { lte: user.createdAt } } });
  return rank <= env.foundingMemberLimit;
}

/** Shared by `GET /leaderboard/me` and the public profile endpoint, so a
 * stranger's public page and your own private page compute karma identically. */
export async function computeKarmaFor(userId: string): Promise<MyKarmaDTO> {
  const byAuthor = await computeCreatorScores();
  const mine = byAuthor.get(userId);
  const creatorScore = mine?.score ?? 0;
  const creatorQualifies = (mine?.questionCount ?? 0) >= MIN_QUESTIONS_FOR_CREATOR_BOARD;
  const creatorRank = creatorQualifies
    ? 1 +
      Array.from(byAuthor.values()).filter(
        (acc) => acc.questionCount >= MIN_QUESTIONS_FOR_CREATOR_BOARD && acc.score > creatorScore,
      ).length
    : null;

  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { accuracyScore: true, resolvedVoteCount: true, correctPredictionCount: true },
  });
  const forecastScore = user?.accuracyScore ?? 75; // 75 = the "always guess 50/50" Brier baseline
  const resolvedVoteCount = user?.resolvedVoteCount ?? 0;
  const accuracyScore = resolvedVoteCount > 0 ? (100 * (user?.correctPredictionCount ?? 0)) / resolvedVoteCount : 0;
  const qualifies = resolvedVoteCount >= MIN_RESOLVED_VOTES_FOR_MAIN_BOARD;

  const forecastRank = qualifies
    ? 1 +
      (await prisma.user.count({
        where: { resolvedVoteCount: { gte: MIN_RESOLVED_VOTES_FOR_MAIN_BOARD }, accuracyScore: { gt: forecastScore } },
      }))
    : null;

  // %-correct has no DB column to order by, so ranking it means pulling every
  // qualifying user's counts and comparing in memory — fine at this scale,
  // and the same pattern the main accuracy leaderboard route below uses.
  let accuracyRank: number | null = null;
  if (qualifies) {
    const qualifyingUsers = await prisma.user.findMany({
      where: { resolvedVoteCount: { gte: MIN_RESOLVED_VOTES_FOR_MAIN_BOARD } },
      select: { resolvedVoteCount: true, correctPredictionCount: true },
    });
    const betterCount = qualifyingUsers.filter(
      (u) => (100 * u.correctPredictionCount) / u.resolvedVoteCount > accuracyScore,
    ).length;
    accuracyRank = 1 + betterCount;
  }

  return {
    creator: {
      score: creatorScore,
      questionCount: mine?.questionCount ?? 0,
      avgRating: mine ? mine.ratingSum / mine.questionCount : 0,
      qualifies: creatorQualifies,
      rank: creatorRank,
    },
    accuracy: {
      accuracyScore,
      forecastScore,
      resolvedVoteCount,
      qualifies,
      rank: accuracyRank,
      forecastRank,
    },
    isFoundingMember: false, // caller fills this in — needs the user's createdAt, which this function doesn't fetch
  };
}

async function applyProfileVisibility<T extends { userId: string; displayName: string; username?: string | null; profileVisible?: boolean }>(
  entries: T[],
  request: FastifyRequest,
): Promise<T[]> {
  if (entries.length === 0) return entries;
  let viewerId: string | null = null;
  if (request.headers.authorization) {
    try {
      viewerId = (await request.jwtVerify<JwtPayload>()).sub;
    } catch {
      viewerId = null;
    }
  }
  const ids = Array.from(new Set(entries.map((e) => e.userId)));
  const rows = await prisma.user.findMany({
    where: { id: { in: ids } },
    select: { id: true, profileVisibility: true, username: true },
  });
  const byId = new Map(rows.map((r) => [r.id, r]));
  return entries.map((e) => {
    const u = byId.get(e.userId);
    const vis = u?.profileVisibility ?? "MEMBERS_ONLY";
    const isSelf = viewerId === e.userId;
    if (vis === "PRIVATE" && !isSelf) {
      return { ...e, displayName: "Anonymous member", username: null, profileVisible: false };
    }
    const visible = isSelf || vis === "PUBLIC" || (vis === "MEMBERS_ONLY" && Boolean(viewerId));
    return { ...e, username: visible ? (u?.username ?? null) : null, profileVisible: visible };
  });
}

export async function leaderboardRoutes(app: FastifyInstance): Promise<void> {
  app.get("/leaderboard/creators", async (request) => {
    const range = parseRange(request.query);
    const byAuthor = await computeCreatorScores(range === "week" ? { since: new Date(Date.now() - WEEK_MS) } : undefined);
    const minQuestions = range === "week" ? MIN_QUESTIONS_FOR_WEEKLY_CREATOR_BOARD : MIN_QUESTIONS_FOR_CREATOR_BOARD;

    const entries: CreatorLeaderboardEntryDTO[] = Array.from(byAuthor.entries())
      .filter(([, acc]) => acc.questionCount >= minQuestions)
      .map(([userId, acc]) => ({
        userId,
        displayName: acc.displayName,
        score: acc.score,
        questionCount: acc.questionCount,
        avgRating: acc.ratingSum / acc.questionCount,
      }))
      .sort((a, b) => b.score - a.score)
      .slice(0, 50);

    return applyProfileVisibility(entries, request);
  });

  // A. Accuracy leaderboard — % of resolved predictions called correctly.
  app.get("/leaderboard/accuracy", async (request) => {
    const range = parseRange(request.query);

    if (range === "week") {
      const byUser = await computeResolvedOutcomes({ resolvedAt: { gte: new Date(Date.now() - WEEK_MS) } });
      const entries: AccuracyLeaderboardEntryDTO[] = Array.from(byUser.entries())
        .filter(([, acc]) => acc.total >= MIN_RESOLVED_VOTES_FOR_WEEKLY_ACCURACY)
        .map(([userId, acc]) => ({
          userId,
          displayName: acc.displayName,
          accuracyScore: (100 * acc.correct) / acc.total,
          resolvedVoteCount: acc.total,
        }))
        .sort((a, b) => b.accuracyScore - a.accuracyScore)
        .slice(0, 50);
      return applyProfileVisibility(entries, request);
    }

    const users = await prisma.user.findMany({
      where: { resolvedVoteCount: { gte: MIN_RESOLVED_VOTES_FOR_MAIN_BOARD } },
      select: { id: true, displayName: true, resolvedVoteCount: true, correctPredictionCount: true },
    });

    const entries: AccuracyLeaderboardEntryDTO[] = users
      .map((u) => ({
        userId: u.id,
        displayName: u.displayName,
        accuracyScore: (100 * u.correctPredictionCount) / u.resolvedVoteCount,
        resolvedVoteCount: u.resolvedVoteCount,
      }))
      .sort((a, b) => b.accuracyScore - a.accuracyScore)
      .slice(0, 50);

    return applyProfileVisibility(entries, request);
  });

  // Points — the headline board. No minimum: points are already a sum, so a
  // newcomer with one great call legitimately sits above someone with none.
  app.get("/leaderboard/points", async (request) => {
    const range = parseRange(request.query);
    if (range === "week") {
      const byUser = await computeResolvedOutcomes({ resolvedAt: { gte: new Date(Date.now() - WEEK_MS) } });
      const entries: PointsLeaderboardEntryDTO[] = Array.from(byUser.entries())
        .map(([userId, acc]) => ({
          userId,
          displayName: acc.displayName,
          points: acc.points,
          resolvedVoteCount: acc.total,
          correctCount: acc.correct,
        }))
        .sort((a, b) => b.points - a.points)
        .slice(0, 50);
      return applyProfileVisibility(entries, request);
    }

    const users = await prisma.user.findMany({
      where: { resolvedVoteCount: { gt: 0 } },
      orderBy: [{ points: "desc" }, { resolvedVoteCount: "desc" }],
      select: { id: true, displayName: true, points: true, resolvedVoteCount: true, correctPredictionCount: true },
      take: 50,
    });
    const entries: PointsLeaderboardEntryDTO[] = users.map((u) => ({
      userId: u.id,
      displayName: u.displayName,
      points: u.points,
      resolvedVoteCount: u.resolvedVoteCount,
      correctCount: u.correctPredictionCount,
    }));
    return applyProfileVisibility(entries, request);
  });

  // B. Forecaster leaderboard — Brier-based, rewards calibration not just direction.
  app.get("/leaderboard/forecaster", async (request) => {
    const users = await prisma.user.findMany({
      where: { resolvedVoteCount: { gte: MIN_RESOLVED_VOTES_FOR_MAIN_BOARD } },
      orderBy: { accuracyScore: "desc" },
      select: { id: true, displayName: true, accuracyScore: true, resolvedVoteCount: true },
      take: 50,
    });

    const entries: ForecasterLeaderboardEntryDTO[] = users.map((u) => ({
      userId: u.id,
      displayName: u.displayName,
      forecastScore: u.accuracyScore ?? 75,
      resolvedVoteCount: u.resolvedVoteCount,
    }));

    return applyProfileVisibility(entries, request);
  });

  // C. Category leaderboard — accuracy within one category (Business, Politics, Sports, …).
  app.get("/leaderboard/category/:category", async (request) => {
    const { category } = request.params as { category: string };
    const byUser = await computeResolvedOutcomes({ category });

    const entries: AccuracyLeaderboardEntryDTO[] = Array.from(byUser.entries())
      .filter(([, acc]) => acc.total >= MIN_RESOLVED_VOTES_FOR_CATEGORY_BOARD)
      .map(([userId, acc]) => ({
        userId,
        displayName: acc.displayName,
        accuracyScore: (100 * acc.correct) / acc.total,
        resolvedVoteCount: acc.total,
      }))
      .sort((a, b) => b.accuracyScore - a.accuracyScore)
      .slice(0, 50);

    return applyProfileVisibility(entries, request);
  });

  app.get("/leaderboard/me", { preHandler: app.authenticate }, async (request) => {
    const userId = request.authUser!.sub;
    const [karma, user] = await Promise.all([
      computeKarmaFor(userId),
      prisma.user.findUnique({ where: { id: userId }, select: { createdAt: true } }),
    ]);
    karma.isFoundingMember = user ? await isFoundingMember(user) : false;
    return karma;
  });
}
