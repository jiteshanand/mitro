import type { FastifyInstance } from "fastify";
import type { Prisma } from "@prisma/client";
import {
  createQuestionSchema,
  updateQuestionSchema,
  castVoteSchema,
  rateQuestionSchema,
  listQuestionsQuerySchema,
  historyQuerySchema,
  createDisputeSchema,
  resolveQuestionSchema,
  type QuestionSummaryDTO,
  type QuestionDetailDTO,
  type MyQuestionDTO,
  type PublicUser,
  type MyVote,
  type QuestionActivityDTO,
  type CircleCallDTO,
  crowdShareFor,
  outcomeLabel,
  HIDDEN_SPLIT_MIN_VOTES,
  votesHiddenNow,
  type VoteVisibility,
} from "@mitro/shared";
import { prisma } from "../lib/prisma.js";
import { checkSuspendedError, getBlockedUserIds, getHiddenAuthorIds } from "../lib/safety.js";
import { recordAnalyticsEvent } from "./events.js";
import { computeAggregate, getCachedAggregate, maybeRecordSnapshot, visibleAggregate, weighTally } from "../lib/aggregate.js";
import { computeQualityRating, getCachedQualityRating } from "../lib/rating.js";
import {
  notifyQuestionFollowers,
  notifyAdmins,
  notifyUser,
  notifyResolution,
  notifyCircleWeeklyWinner,
  notifyCircleNewQuestion,
} from "../lib/notify.js";
import { emitQuestionUpdate, emitQuestionResolved } from "../ws/socket.js";
import { recomputeForecastStatsForQuestion, isScoredStatus } from "../lib/forecastStats.js";
import { logQuestionEvent } from "../lib/questionEvents.js";
import { optionalViewer, optionalViewerId, canAccessQuestion, isGroupOwnerOf } from "../lib/questionAccess.js";
import { lockFinalPredictions } from "../lib/finalPrediction.js";
import { lockQuestionForUpdate, QuestionStateError } from "../lib/concurrency.js";
import { questionImageUrl } from "../lib/questionImages.js";
import { loadSocial, KEY_TO_KIND, REACTION_KEYS } from "../lib/social.js";
import type { QuestionLeagueDTO, ReactionKey } from "@mitro/shared";
import { assertActiveLeague, leagueToQuestionDto, questionSummaryInclude } from "../lib/leagues.js";

const DISPUTE_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;
const MAX_PENDING_QUESTIONS_PER_DAY = 5;
const TRUSTED_ASKER_MIN_QUESTIONS = 5;
const TRUSTED_ASKER_MIN_AVG_RATING = 4.0;

// A track record of good, never-rejected questions earns a new question an
// instant skip of the moderation queue — the karma number should actually do
// something, and a manual-review-forever queue doesn't scale with the author
// base. Deliberately narrow: this only affects the pre-publish queue, never
// anything with trust & safety stakes (reports, disputes stay admin-only).
async function isTrustedAsker(authorId: string): Promise<boolean> {
  // Public questions only — group questions skip moderation and are rated by
  // the author's own friends, so they say nothing about public-feed quality.
  const approvedQuestions = await prisma.question.findMany({
    where: { authorId, groupId: null, status: { in: ["OPEN", "CLOSED", "RESOLVED"] } },
    select: { id: true },
  });
  if (approvedQuestions.length < TRUSTED_ASKER_MIN_QUESTIONS) return false;

  const everRejected = await prisma.question.count({ where: { authorId, status: "REJECTED" } });
  if (everRejected > 0) return false;

  const { _avg } = await prisma.questionRating.aggregate({
    where: { questionId: { in: approvedQuestions.map((q) => q.id) }, userId: { not: authorId } },
    _avg: { rating: true },
  });
  return (_avg.rating ?? 0) >= TRUSTED_ASKER_MIN_AVG_RATING;
}

type QuestionWithAuthor = {
  id: string;
  authorId: string;
  groupId: string | null;
  title: string;
  type: "YES_NO" | "AB";
  optionA: string | null;
  optionB: string | null;
  description: string;
  resolutionCriteria: string;
  category: string;
  status: "PENDING" | "OPEN" | "REJECTED" | "CLOSED" | "RESOLVED" | "DISPUTED" | "WITHDRAWN" | "VOID";
  resolution: "YES" | "NO" | null;
  resolvedAt: Date | null;
  resolutionNote: string | null;
  resolutionSourceUrl: string | null;
  resolutionSourceDate?: Date | null;
  resolvedById: string | null;
  rejectionReason: string | null;
  closesAt: Date;
  createdAt: Date;
  updatedAt: Date;
  flashMinutes: number | null;
  hiddenAt?: Date | null;
  leagueId: string | null;
  matchFixture: string | null;
  hiddenVotes: boolean;
  revealVotesAtClose: boolean;
  imageStatus: "PENDING" | "READY" | "FAILED" | "REMOVED";
  imageVersion: number;
  author: { id: string; displayName: string; role: "USER" | "ADMIN"; accuracyScore: number | null };
  group: { name: string; inviteCode: string } | null;
  league: QuestionLeagueDTO | null;
};

/** The hidden-votes fields of a question DTO, with `hiddenVotes` meaning "hidden right now". */
export function voteVisibilityFields(q: VoteVisibility) {
  const hidden = votesHiddenNow(q);
  return { hiddenVotes: hidden, revealVotesAtClose: q.revealVotesAtClose, votesRevealed: q.hiddenVotes && !hidden };
}

// referralCode intentionally omitted — see comments.ts' authorToPublic.
function authorToPublic(author: QuestionWithAuthor["author"]): PublicUser {
  return {
    id: author.id,
    displayName: author.displayName,
    role: author.role,
    accuracyScore: author.accuracyScore,
    referralCode: null,
  };
}

async function buildDetailDto(question: QuestionWithAuthor, authUserId: string | undefined): Promise<QuestionDetailDTO> {
  const [rawAggregate, quality, commentCount] = await Promise.all([
    getCachedAggregate(question.id),
    getCachedQualityRating(question.id),
    prisma.comment.count({ where: { questionId: question.id, deletedAt: null } }),
  ]);
  const hidden = votesHiddenNow(question);
  const aggregate = visibleAggregate(rawAggregate, hidden);
  const snapshotFloor = hidden ? { totalVotes: { gte: HIDDEN_SPLIT_MIN_VOTES } } : {};

  let myVote: QuestionDetailDTO["myVote"] = null;
  let myRating: number | null = null;
  let isFollowing = false;
  const viewerIsGroupOwner = await isGroupOwnerOf(question.groupId, authUserId);
  let outcome: QuestionDetailDTO["outcome"] = null;
  if (isScoredStatus(question.status) && question.resolution) {
    const byDirection = await prisma.finalPrediction.groupBy({
      by: ["direction"],
      where: { questionId: question.id },
      _count: { _all: true },
    });
    const totalCount = byDirection.reduce((sum, row) => sum + row._count._all, 0);
    const correctCount = byDirection.find((row) => row.direction === question.resolution)?._count._all ?? 0;
    if (!hidden || totalCount >= HIDDEN_SPLIT_MIN_VOTES) outcome = { correctCount, totalCount };
  }
  const latestScore =
    outcome && authUserId
      ? await prisma.predictionScore.findFirst({
          where: { questionId: question.id, userId: authUserId },
          orderBy: { version: "desc" },
          select: { score: true, points: true },
        })
      : null;
  const myScore = latestScore?.score ?? null;
  const myPoints = latestScore?.points ?? null;
  let myCrowdPct: number | null = null;
  const weekAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
  const weekAgoSnapshot =
    (await prisma.aggregateSnapshot.findFirst({
      where: { questionId: question.id, timestamp: { lte: weekAgo }, ...snapshotFloor },
      orderBy: { timestamp: "desc" },
      select: { yesWeightedPct: true },
    })) ??
    (await prisma.aggregateSnapshot.findFirst({
      where: { questionId: question.id, ...snapshotFloor },
      orderBy: { timestamp: "asc" },
      select: { yesWeightedPct: true },
    }));
  if (authUserId) {
    const [vote, rating, follow] = await Promise.all([
      prisma.vote.findUnique({ where: { questionId_userId: { questionId: question.id, userId: authUserId } } }),
      prisma.questionRating.findUnique({
        where: { questionId_userId: { questionId: question.id, userId: authUserId } },
      }),
      prisma.questionFollow.findUnique({
        where: { questionId_userId: { questionId: question.id, userId: authUserId } },
      }),
    ]);
    if (vote) {
      myVote = { direction: vote.direction, confidence: vote.confidence, hotTake: vote.hotTake };
      // The crowd at your vote time may have been one or two people — it would name their side.
      myCrowdPct = hidden ? null : vote.crowdPctAtVote;
    }
    if (rating) myRating = rating.rating;
    isFollowing = Boolean(follow);
  }

  return {
    id: question.id,
    title: question.title,
    description: question.description,
    resolutionCriteria: question.resolutionCriteria,
    category: question.category,
    status: question.status,
    resolution: question.resolution,
    resolvedAt: question.resolvedAt?.toISOString() ?? null,
    resolutionNote: question.resolutionNote,
    resolutionSourceUrl: question.resolutionSourceUrl,
    resolutionSourceDate: question.resolutionSourceDate?.toISOString() ?? null,
    resolvedByAdmin: Boolean(question.resolvedById),
    rejectionReason: question.rejectionReason,
    closesAt: question.closesAt.toISOString(),
    createdAt: question.createdAt.toISOString(),
    updatedAt: question.updatedAt.toISOString(),
    author: authorToPublic(question.author),
    aggregate,
    quality,
    commentCount,
    myVote,
    myRating,
    isFollowing,
    groupId: question.groupId,
    groupName: question.group?.name ?? null,
    groupInviteCode: question.group?.inviteCode ?? null,
    type: question.type,
    optionA: question.optionA,
    optionB: question.optionB,
    viewerIsGroupOwner,
    outcome,
    myScore,
    myPoints,
    myCrowdPct,
    weekAgoYesPct: weekAgoSnapshot ? weekAgoSnapshot.yesWeightedPct : null,
    imageUrl: questionImageUrl(question),
    flashMinutes: question.flashMinutes,
    league: leagueToQuestionDto(question.league),
    matchFixture: question.matchFixture,
    ...voteVisibilityFields(question),
    ...(await loadSocial([question.id], authUserId)).get(question.id)!,
  };
}

const RANGE_TO_MS: Record<string, number | null> = {
  "1h": 60 * 60 * 1000,
  "24h": 24 * 60 * 60 * 1000,
  "7d": 7 * 24 * 60 * 60 * 1000,
  all: null,
};

// There's no cron/worker in this app, so an OPEN question past its closesAt
// would otherwise sit with a stale "OPEN" status forever — still showing up
// in the open feed and on its own page, even though voting is already
// blocked. Sweeping it lazily on every read keeps status honest everywhere
// (feed, detail badge, admin) without needing new infra.
export async function closeExpiredQuestions(): Promise<void> {
  const expired = await prisma.question.findMany({
    where: { status: "OPEN", closesAt: { lte: new Date() } },
    select: { id: true },
  });
  for (const q of expired) await closeQuestionIfExpired(q.id);
}

/** One transaction behind the same row lock a concurrent vote takes —
 * whichever gets there first wins, so a vote can never land after this
 * closes the question and freezes its FinalPrediction snapshot, and this can
 * never freeze a snapshot mid-vote-write either. No-op if the question was
 * already closed/resolved by whoever won the lock first. */
async function closeQuestionIfExpired(questionId: string): Promise<void> {
  await prisma.$transaction(async (tx) => {
    await lockQuestionForUpdate(tx, questionId);
    const current = await tx.question.findUnique({ where: { id: questionId }, select: { status: true, closesAt: true } });
    if (!current || current.status !== "OPEN" || current.closesAt > new Date()) return;

    await lockFinalPredictions(tx, questionId);
    await tx.question.update({ where: { id: questionId }, data: { status: "CLOSED" } });
    await tx.questionEvent.create({
      data: { questionId, type: "AUTO_CLOSED", fromStatus: "OPEN", toStatus: "CLOSED" },
    });
  });
}

/** The confidence-weighted share of everyone else backing `direction` right now. */
async function crowdPctExcluding(
  tx: Prisma.TransactionClient,
  questionId: string,
  userId: string,
  direction: "YES" | "NO",
): Promise<number> {
  const grouped = await tx.vote.groupBy({
    by: ["direction"],
    where: { questionId, userId: { not: userId } },
    _sum: { confidence: true },
    _count: { _all: true },
  });
  const { yesWeightedPct } = weighTally(
    grouped.map((g) => ({ direction: g.direction, confidenceSum: g._sum.confidence ?? 0, voteCount: g._count._all })),
  );
  return Math.round(crowdShareFor(direction, yesWeightedPct));
}

/** Keeps the voter's single hot-take comment in the discussion matching
 * Vote.hotTake: creates it, edits it in place, or removes it. */
async function syncHotTakeComment(
  tx: Prisma.TransactionClient,
  questionId: string,
  userId: string,
  hotTake: string | null,
): Promise<void> {
  const existing = await tx.comment.findFirst({ where: { questionId, userId, isHotTake: true, deletedAt: null } });
  if (!hotTake) {
    if (existing) await tx.comment.update({ where: { id: existing.id }, data: { deletedAt: new Date() } });
    return;
  }
  if (!existing) {
    await tx.comment.create({ data: { questionId, userId, body: hotTake, isHotTake: true } });
  } else if (existing.body !== hotTake) {
    await tx.comment.update({ where: { id: existing.id }, data: { body: hotTake } });
  }
}

const PUBLIC_LIST_STATUSES = ["OPEN", "CLOSED", "RESOLVED", "DISPUTED", "WITHDRAWN", "VOID"] as const;

interface QuestionListFilter {
  groupId: string | null;
  status?: QuestionWithAuthor["status"];
  category?: string;
  search?: string;
  authorId?: string;
  leagueSlug?: string;
}

/** Shared by the public feed (`groupId: null`) and a group's own feed
 * (`groupId: <id>`) — the two must never diverge in how a summary is built,
 * only in which questions they're allowed to see. */
export async function listQuestionSummaries(
  filter: QuestionListFilter,
  viewerId: string | undefined,
  sort: "quality" | "active" | "closing" | "newest" = "newest",
): Promise<QuestionSummaryDTO[]> {
  const questions = (await prisma.question.findMany({
    where: {
      groupId: filter.groupId,
      status: filter.status ?? "OPEN",
      ...(filter.category ? { category: filter.category } : {}),
      ...(filter.search ? { title: { contains: filter.search, mode: "insensitive" } } : {}),
      ...(filter.authorId ? { authorId: filter.authorId } : {}),
      ...(filter.leagueSlug ? { league: { slug: filter.leagueSlug } } : {}),
    },
    include: questionSummaryInclude,
    orderBy: { createdAt: "desc" },
    take: 100,
  })) as QuestionWithAuthor[];

  const [hiddenAuthorIds, blockedIds] = await Promise.all([
    getHiddenAuthorIds(viewerId),
    getBlockedUserIds(viewerId),
  ]);
  const visibleQuestions = questions.filter((q) => {
    if (q.hiddenAt && q.authorId !== viewerId) return false;
    // In public feeds, hide questions by blocked/muted authors; in shared private circles, keep aggregates visible.
    if (!q.groupId && hiddenAuthorIds.has(q.authorId)) return false;
    return true;
  });
  const questionIds = visibleQuestions.map((q) => q.id);

  const myVoteByQuestion = viewerId
    ? new Map<string, MyVote>(
        (
          await prisma.vote.findMany({
            where: { userId: viewerId, questionId: { in: questionIds } },
            select: { questionId: true, direction: true, confidence: true, hotTake: true },
          })
        ).map((v) => [v.questionId, { direction: v.direction, confidence: v.confidence, hotTake: v.hotTake }]),
      )
    : new Map<string, MyVote>();

  const commentCountByQuestion = new Map(
    (
      await prisma.comment.groupBy({
        by: ["questionId"],
        where: { questionId: { in: questionIds }, deletedAt: null },
        _count: { _all: true },
      })
    ).map((row) => [row.questionId, row._count._all]),
  );

  const followedQuestionIds = viewerId
    ? new Set(
        (
          await prisma.questionFollow.findMany({
            where: { userId: viewerId, questionId: { in: questionIds } },
            select: { questionId: true },
          })
        ).map((f) => f.questionId),
      )
    : new Set<string>();

  const social = await loadSocial(questionIds, viewerId);

  // Real server-backed social proof for live flash rooms: calls in last 5 min + crowd swing since opening snapshot.
  const now = new Date();
  const liveFlashIds = questions
    .filter((q) => q.flashMinutes !== null && q.status === "OPEN" && q.closesAt > now)
    .map((q) => q.id);
  const fiveMinAgo = new Date(now.getTime() - 5 * 60_000);
  const [recentFlashVotes, openingSnapshots] =
    liveFlashIds.length > 0
      ? await Promise.all([
          prisma.vote.groupBy({
            by: ["questionId"],
            where: { questionId: { in: liveFlashIds }, createdAt: { gte: fiveMinAgo } },
            _count: { _all: true },
          }),
          prisma.aggregateSnapshot.findMany({
            where: { questionId: { in: liveFlashIds }, totalVotes: { gt: 0 } },
            orderBy: { timestamp: "asc" },
            select: { questionId: true, yesWeightedPct: true },
          }),
        ])
      : [[], []];
  const calls5mByQ = new Map(recentFlashVotes.map((r) => [r.questionId, r._count._all]));
  const openPctByQ = new Map<string, number>();
  for (const s of openingSnapshots) {
    if (!openPctByQ.has(s.questionId)) openPctByQ.set(s.questionId, s.yesWeightedPct);
  }

  const summaries: QuestionSummaryDTO[] = await Promise.all(
    visibleQuestions.map(async (q) => {
      const [aggregate, quality] = await Promise.all([getCachedAggregate(q.id), getCachedQualityRating(q.id)]);
      const hiddenNow = votesHiddenNow(q);
      const isLiveFlash = q.flashMinutes !== null && q.status === "OPEN" && q.closesAt > now;
      const openPct = openPctByQ.get(q.id);
      const flashPulse = isLiveFlash
        ? {
            callsLast5m: calls5mByQ.get(q.id) ?? 0,
            swingSinceOpen: hiddenNow || openPct === undefined ? 0 : Math.round(aggregate.yesWeightedPct - openPct),
          }
        : null;
      return {
        id: q.id,
        title: q.title,
        category: q.category,
        status: q.status,
        closesAt: q.closesAt.toISOString(),
        createdAt: q.createdAt.toISOString(),
        updatedAt: q.updatedAt.toISOString(),
        author:
          q.groupId && blockedIds.has(q.authorId)
            ? { ...authorToPublic(q.author), displayName: "Circle member", username: null, profileVisible: false }
            : authorToPublic(q.author),
        aggregate: visibleAggregate(aggregate, hiddenNow),
        quality,
        commentCount: commentCountByQuestion.get(q.id) ?? 0,
        myVote: myVoteByQuestion.get(q.id) ?? null,
        isFollowing: followedQuestionIds.has(q.id),
        groupId: q.groupId,
        groupName: q.group?.name ?? null,
        groupInviteCode: q.group?.inviteCode ?? null,
        type: q.type,
        optionA: q.optionA,
        optionB: q.optionB,
        resolution: q.resolution,
        resolvedAt: q.resolvedAt ? q.resolvedAt.toISOString() : null,
        resolutionNote: q.resolutionNote,
        resolutionSourceUrl: q.resolutionSourceUrl,
        resolvedByAdmin: Boolean(q.resolvedById),
        imageUrl: questionImageUrl(q),
        flashMinutes: q.flashMinutes,
        flashPulse,
        league: leagueToQuestionDto(q.league),
        matchFixture: q.matchFixture,
        ...voteVisibilityFields(q),
        ...social.get(q.id)!,
      };
    }),
  );

  switch (sort) {
    case "active":
      summaries.sort((a, b) => b.aggregate.totalVotes - a.aggregate.totalVotes);
      break;
    case "closing":
      summaries.sort((a, b) => new Date(a.closesAt).getTime() - new Date(b.closesAt).getTime());
      break;
    case "newest":
      summaries.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
      break;
    case "quality":
    default:
      // Unvoted-by-viewer questions first (so fresh, unanswered ones surface), then
      // already-voted ones — each group ranked by quality rating desc, ties by recency.
      summaries.sort((a, b) => {
        const aVoted = myVoteByQuestion.has(a.id) ? 1 : 0;
        const bVoted = myVoteByQuestion.has(b.id) ? 1 : 0;
        if (aVoted !== bVoted) return aVoted - bVoted;
        if (b.quality.avgRating !== a.quality.avgRating) return b.quality.avgRating - a.quality.avgRating;
        return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
      });
  }

  // Personalise the default public Home feed gently by the viewer's saved interests
  // (empty interests automatically fall back to trending/active order).
  if (viewerId && filter.groupId === null && !filter.category && (!sort || sort === "active")) {
    const viewerRow = await prisma.user.findUnique({ where: { id: viewerId }, select: { interests: true } });
    const interestSet = new Set((viewerRow?.interests ?? []).map((i) => i.toLowerCase()));
    if (interestSet.size > 0) {
      summaries.sort((a, b) => {
        const aMatch = interestSet.has(a.category.toLowerCase()) ? 1 : 0;
        const bMatch = interestSet.has(b.category.toLowerCase()) ? 1 : 0;
        if (bMatch !== aMatch) return bMatch - aMatch;
        return 0;
      });
    }
  }

  return summaries;
}

export async function questionRoutes(app: FastifyInstance): Promise<void> {
  app.get("/questions/starter", async (request) => {
    const { interests: rawInterests } = request.query as { interests?: string };
    const viewer = await optionalViewer(request);
    const viewerId = viewer?.sub;
    await closeExpiredQuestions();

    let interestList = (rawInterests ?? "")
      .split(",")
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean);
    if (interestList.length === 0 && viewerId) {
      const u = await prisma.user.findUnique({ where: { id: viewerId }, select: { interests: true } });
      interestList = (u?.interests ?? []).map((s) => s.toLowerCase());
    }
    const interestSet = new Set(interestList);

    const openPublic = await listQuestionSummaries(
      { groupId: null, status: "OPEN" },
      viewerId,
      "active",
    );
    const unvoted = openPublic.filter((q) => !q.myVote);
    const pool = unvoted.length >= 3 ? unvoted : openPublic;
    pool.sort((a, b) => {
      const aMatch = interestSet.has(a.category.toLowerCase()) ? 1 : 0;
      const bMatch = interestSet.has(b.category.toLowerCase()) ? 1 : 0;
      if (bMatch !== aMatch) return bMatch - aMatch;
      return b.aggregate.totalVotes - a.aggregate.totalVotes;
    });
    return pool.slice(0, 3);
  });

  app.get("/questions", async (request) => {
    const query = listQuestionsQuerySchema.parse(request.query);
    const viewer = await optionalViewer(request);
    const viewerId = viewer?.sub;
    await closeExpiredQuestions();

    // PENDING/REJECTED are pre-moderation content — only their author (via
    // /questions/mine) and admins (via the admin queue) may list them.
    const isPublicStatus = !query.status || (PUBLIC_LIST_STATUSES as readonly string[]).includes(query.status);
    if (!isPublicStatus && viewer?.role !== "ADMIN") return [];

    return listQuestionSummaries(
      {
        groupId: null,
        status: query.status,
        category: query.category,
        search: query.search,
        authorId: query.authorId,
        leagueSlug: query.league,
      },
      viewerId,
      query.sort,
    );
  });

  app.get("/questions/mine", { preHandler: app.authenticate }, async (request) => {
    const authorId = request.authUser!.sub;
    await closeExpiredQuestions();

    const questions = (await prisma.question.findMany({
      where: { authorId },
      include: questionSummaryInclude,
      orderBy: { createdAt: "desc" },
      take: 200,
    })) as QuestionWithAuthor[];

    const social = await loadSocial(
      questions.map((q) => q.id),
      authorId,
    );
    const dtos: MyQuestionDTO[] = await Promise.all(
      questions.map(async (q) => {
        const [aggregate, quality, commentCount] = await Promise.all([
          getCachedAggregate(q.id),
          getCachedQualityRating(q.id),
          prisma.comment.count({ where: { questionId: q.id, deletedAt: null } }),
        ]);
        return {
          id: q.id,
          title: q.title,
          category: q.category,
          status: q.status,
          closesAt: q.closesAt.toISOString(),
          createdAt: q.createdAt.toISOString(),
          updatedAt: q.updatedAt.toISOString(),
          author: authorToPublic(q.author),
          aggregate: visibleAggregate(aggregate, votesHiddenNow(q)),
          quality,
          commentCount,
          myVote: null,
          isFollowing: true,
          resolution: q.resolution,
          resolutionNote: q.resolutionNote,
          resolutionSourceUrl: q.resolutionSourceUrl,
          rejectionReason: q.rejectionReason,
          groupId: q.groupId,
          groupName: q.group?.name ?? null,
          groupInviteCode: q.group?.inviteCode ?? null,
          type: q.type,
          optionA: q.optionA,
          optionB: q.optionB,
          imageUrl: questionImageUrl(q),
          flashMinutes: q.flashMinutes,
          league: leagueToQuestionDto(q.league),
          matchFixture: q.matchFixture,
          ...voteVisibilityFields(q),
          ...social.get(q.id)!,
        };
      }),
    );
    return dtos;
  });

  app.get("/categories", async () => {
    const rows = await prisma.question.findMany({
      where: { status: { in: ["OPEN", "CLOSED", "RESOLVED"] } },
      distinct: ["category"],
      select: { category: true },
      orderBy: { category: "asc" },
    });
    return rows.map((r) => r.category);
  });

  app.get("/questions/:id", async (request, reply) => {
    const { id } = request.params as { id: string };
    let question = (await prisma.question.findUnique({
      where: { id },
      include: questionSummaryInclude,
    })) as QuestionWithAuthor | null;

    if (!question) return reply.code(404).send({ error: "Question not found" });

    const authUserId = await optionalViewerId(request);
    if (!(await canAccessQuestion(question, authUserId))) {
      return reply.code(404).send({ error: "Question not found" });
    }

    if (question.status === "OPEN" && question.closesAt <= new Date()) {
      await closeQuestionIfExpired(id);
      question = (await prisma.question.findUniqueOrThrow({
        where: { id },
        include: questionSummaryInclude,
      })) as QuestionWithAuthor;
    }

    return buildDetailDto(question, authUserId);
  });

  app.get("/questions/:id/history", async (request, reply) => {
    const { id } = request.params as { id: string };
    const { range } = historyQuerySchema.parse(request.query);

    const question = await prisma.question.findUnique({
      where: { id },
      select: { id: true, groupId: true, status: true, authorId: true, hiddenVotes: true, revealVotesAtClose: true, closesAt: true },
    });
    if (!question) return reply.code(404).send({ error: "Question not found" });

    const authUserId = await optionalViewerId(request);
    if (!(await canAccessQuestion(question, authUserId))) {
      return reply.code(404).send({ error: "Question not found" });
    }

    const windowMs = RANGE_TO_MS[range];
    const snapshots = await prisma.aggregateSnapshot.findMany({
      where: {
        questionId: id,
        ...(windowMs ? { timestamp: { gte: new Date(Date.now() - windowMs) } } : {}),
        ...(votesHiddenNow(question) ? { totalVotes: { gte: HIDDEN_SPLIT_MIN_VOTES } } : {}),
      },
      orderBy: { timestamp: "asc" },
      take: 1000,
    });

    return snapshots.map((s) => ({
      timestamp: s.timestamp.toISOString(),
      yesWeightedPct: s.yesWeightedPct,
      totalVotes: s.totalVotes,
    }));
  });

  app.post("/questions", { preHandler: app.authenticate }, async (request, reply) => {
    const body = createQuestionSchema.parse(request.body);
    const authorId = request.authUser!.sub;
    const susp = await checkSuspendedError(authorId);
    if (susp) return reply.code(403).send({ error: susp });

    if (body.groupId) {
      const member = await prisma.groupMember.findUnique({
        where: { groupId_userId: { groupId: body.groupId, userId: authorId } },
      });
      if (!member) return reply.code(403).send({ error: "You're not a member of that group" });
    }
    if (!(await assertActiveLeague(body.leagueId))) {
      return reply.code(400).send({ error: "That league isn't open for new questions" });
    }

    // The daily cap protects the public moderation queue, so group questions
    // (which never enter it) neither count toward it nor are limited by it.
    const recentCount = body.groupId ? 0 : await prisma.question.count({
      where: {
        authorId,
        groupId: null,
        status: { in: ["PENDING", "OPEN"] },
        createdAt: { gte: new Date(Date.now() - 24 * 60 * 60 * 1000) },
      },
    });
    if (recentCount >= MAX_PENDING_QUESTIONS_PER_DAY) {
      return reply.code(429).send({ error: "You've reached the daily limit for new questions. Try again tomorrow." });
    }

    // Group questions skip the moderation queue entirely — only the group's
    // own members will ever see it, so a platform-wide trust & safety review
    // has nothing to add that the group itself can't police.
    if (body.hiddenVotes && !body.groupId) {
      return reply.code(400).send({ error: "Hidden votes are only available for circle questions" });
    }
    const trusted = body.groupId ? true : await isTrustedAsker(authorId);

    const question = await prisma.question.create({
      data: {
        title: body.title,
        description: body.description,
        resolutionCriteria: body.resolutionCriteria,
        category: body.category,
        closesAt: body.flashMinutes ? new Date(Date.now() + body.flashMinutes * 60_000) : new Date(body.closesAt),
        flashMinutes: body.flashMinutes ?? null,
        leagueId: body.leagueId ?? null,
        matchFixture: body.matchFixture || null,
        hiddenVotes: Boolean(body.groupId && body.hiddenVotes),
        revealVotesAtClose: Boolean(body.groupId && body.hiddenVotes && body.revealVotesAtClose),
        authorId,
        groupId: body.groupId,
        type: body.type,
        optionA: body.type === "AB" ? body.optionA : null,
        optionB: body.type === "AB" ? body.optionB : null,
        status: trusted ? "OPEN" : "PENDING",
      },
    });

    await prisma.questionFollow.create({ data: { questionId: question.id, userId: authorId } });
    // Seed a neutral baseline point so the trend chart has something to draw a
    // line from as soon as a second (real) snapshot lands, rather than needing
    // two votes to accumulate first.
    await prisma.aggregateSnapshot.create({
      data: { questionId: question.id, yesWeightedPct: 50, totalVotes: 0 },
    });
    await logQuestionEvent(prisma, {
      questionId: question.id,
      type: "CREATED",
      actorId: authorId,
      toStatus: question.status,
    });
    void recordAnalyticsEvent({
      name: "question_created",
      userId: authorId,
      questionId: question.groupId ? null : question.id,
      meta: {
        category: question.category,
        scope: question.groupId ? "circle" : question.flashMinutes ? "flash" : "public",
      },
    });

    if (question.groupId) {
      void notifyCircleNewQuestion(question.groupId, question.id, question.title, authorId, Boolean(question.flashMinutes)).catch(() => {});
    }

    return reply.code(201).send({ id: question.id, status: question.status });
  });

  app.post("/questions/:id/follow", { preHandler: app.authenticate }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const userId = request.authUser!.sub;

    const question = await prisma.question.findUnique({ where: { id } });
    if (!question) return reply.code(404).send({ error: "Question not found" });
    if (!(await canAccessQuestion(question, userId))) return reply.code(404).send({ error: "Question not found" });

    await prisma.questionFollow.upsert({
      where: { questionId_userId: { questionId: id, userId } },
      create: { questionId: id, userId },
      update: {},
    });
    return reply.send({ isFollowing: true });
  });

  app.delete("/questions/:id/follow", { preHandler: app.authenticate }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const userId = request.authUser!.sub;

    await prisma.questionFollow.deleteMany({ where: { questionId: id, userId } });
    return reply.send({ isFollowing: false });
  });

  // Toggles one emoji reaction for the viewer and returns the fresh counts.
  app.post("/questions/:id/reactions/:kind", { preHandler: app.authenticate }, async (request, reply) => {
    const { id, kind } = request.params as { id: string; kind: string };
    const userId = request.authUser!.sub;
    if (!REACTION_KEYS.includes(kind as ReactionKey)) return reply.code(400).send({ error: "Unknown reaction" });

    const question = await prisma.question.findUnique({ where: { id } });
    if (!question) return reply.code(404).send({ error: "Question not found" });
    if (!(await canAccessQuestion(question, userId))) return reply.code(404).send({ error: "Question not found" });

    const where = { questionId_userId_kind: { questionId: id, userId, kind: KEY_TO_KIND[kind as ReactionKey] } };
    const existing = await prisma.questionReaction.findUnique({ where });
    if (existing) await prisma.questionReaction.delete({ where });
    else {
      await prisma.questionReaction
        .create({ data: { questionId: id, userId, kind: KEY_TO_KIND[kind as ReactionKey] } })
        .catch(() => {});
    }

    const social = (await loadSocial([id], userId)).get(id)!;
    return reply.send({ reactions: social.reactions, myReactions: social.myReactions });
  });

  app.patch("/questions/:id", { preHandler: app.authenticate }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const { sub: userId, role } = request.authUser!;

    const question = (await prisma.question.findUnique({
      where: { id },
      include: questionSummaryInclude,
    })) as QuestionWithAuthor | null;
    if (!question) return reply.code(404).send({ error: "Question not found" });

    const isOwner = question.authorId === userId;
    if (!isOwner && role !== "ADMIN") return reply.code(403).send({ error: "Forbidden" });

    const body = updateQuestionSchema.parse(request.body);

    if (question.status === "RESOLVED" || question.status === "REJECTED" || question.status === "WITHDRAWN" || question.status === "VOID") {
      return reply.code(400).send({ error: "This question can no longer be edited" });
    }

    const { totalVotes } = await getCachedAggregate(id);
    if (totalVotes > 0 && (body.resolutionCriteria !== undefined || body.closesAt !== undefined)) {
      return reply
        .code(400)
        .send({ error: "Resolution criteria and close date are locked once a question has votes" });
    }
    // Rewording a question people already voted on changes what they voted
    // on, and would let an approved question be swapped for unreviewed
    // content. Admins can still fix typos.
    const changesWording =
      (body.title !== undefined && body.title !== question.title) ||
      (body.description !== undefined && body.description !== question.description) ||
      (body.optionA !== undefined && body.optionA !== question.optionA) ||
      (body.optionB !== undefined && body.optionB !== question.optionB);
    if (question.type !== "AB" && (body.optionA !== undefined || body.optionB !== undefined)) {
      return reply.code(400).send({ error: "Options are only for A/B questions" });
    }
    if (totalVotes > 0 && changesWording && role !== "ADMIN") {
      return reply.code(400).send({ error: "Title, description and options are locked once a question has votes" });
    }

    if (body.leagueId !== undefined && body.leagueId !== question.leagueId && !(await assertActiveLeague(body.leagueId))) {
      return reply.code(400).send({ error: "That league isn't open for new questions" });
    }

    const movesDeadline =
      body.closesAt !== undefined && Math.abs(new Date(body.closesAt).getTime() - question.closesAt.getTime()) >= 60_000;

    if (movesDeadline && question.flashMinutes !== null) {
      const voteCount = await prisma.vote.count({ where: { questionId: id } });
      if (voteCount > 0) {
        return reply.code(400).send({ error: "Flash room close time cannot be extended after calls are placed" });
      }
    }

    const updated = (await prisma.question.update({
      where: { id },
      data: {
        ...(body.title !== undefined ? { title: body.title } : {}),
        ...(body.description !== undefined ? { description: body.description } : {}),
        ...(body.category !== undefined ? { category: body.category } : {}),
        ...(body.optionA !== undefined ? { optionA: body.optionA } : {}),
        ...(body.optionB !== undefined ? { optionB: body.optionB } : {}),
        ...(body.resolutionCriteria !== undefined ? { resolutionCriteria: body.resolutionCriteria } : {}),
        ...(body.leagueId !== undefined ? { leagueId: body.leagueId } : {}),
        ...(body.matchFixture !== undefined ? { matchFixture: body.matchFixture || null } : {}),
        // A hand-picked deadline turns a flash room back into an ordinary question. The edit form
        // resends the deadline at minute precision, so a sub-minute difference isn't a change.
        ...(movesDeadline ? { closesAt: new Date(body.closesAt!), flashMinutes: null } : {}),
        // A new title may need a different picture; an admin-removed one stays removed.
        ...(body.title !== undefined && body.title !== question.title && question.imageStatus !== "REMOVED"
          ? { imageStatus: "PENDING" as const, imageAttempts: 0 }
          : {}),
      },
      include: questionSummaryInclude,
    })) as QuestionWithAuthor;

    return buildDetailDto(updated, userId);
  });

  app.post("/questions/:id/withdraw", { preHandler: app.authenticate }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const { sub: userId, role } = request.authUser!;

    const question = await prisma.question.findUnique({ where: { id } });
    if (!question) return reply.code(404).send({ error: "Question not found" });

    const isOwner = question.authorId === userId;
    // A group owner moderating someone else's question in their group acts
    // like an admin would on a public one.
    const isModerator = role === "ADMIN" || (!isOwner && (await isGroupOwnerOf(question.groupId, userId)));
    if (!isOwner && !isModerator) return reply.code(403).send({ error: "Forbidden" });

    try {
      await prisma.$transaction(async (tx) => {
        await lockQuestionForUpdate(tx, id);
        const current = await tx.question.findUniqueOrThrow({ where: { id } });
        if (!["PENDING", "OPEN", "CLOSED"].includes(current.status)) {
          throw new QuestionStateError("This question can no longer be withdrawn");
        }
        // Withdrawing voids every prediction on it, so once anyone else has
        // voted an author could use it to erase a call that's going badly.
        if (!isModerator) {
          const otherVotes = await tx.vote.count({ where: { questionId: id, userId: { not: userId } } });
          if (otherVotes > 0) throw new QuestionStateError("Questions can't be withdrawn once others have voted");
        }

        await tx.question.update({ where: { id }, data: { status: "WITHDRAWN" } });
        await logQuestionEvent(tx, {
          questionId: id,
          type: "WITHDRAWN",
          actorId: userId,
          fromStatus: current.status,
          toStatus: "WITHDRAWN",
        });
      });
    } catch (err) {
      if (err instanceof QuestionStateError) return reply.code(400).send({ error: err.message });
      throw err;
    }
    const byWhom = isOwner ? "its author" : question.groupId ? "the group owner" : "a moderator";
    await notifyQuestionFollowers(id, "QUESTION_WITHDRAWN", `"${question.title}" was withdrawn by ${byWhom}.`);

    return reply.send({ id, status: "WITHDRAWN" });
  });

  app.post("/questions/:id/dispute", { preHandler: app.authenticate }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const body = createDisputeSchema.parse(request.body);
    const userId = request.authUser!.sub;

    const question = await prisma.question.findUnique({ where: { id } });
    if (!question) return reply.code(404).send({ error: "Question not found" });
    if (!(await canAccessQuestion(question, userId))) return reply.code(404).send({ error: "Question not found" });
    if (question.status !== "RESOLVED") {
      return reply.code(400).send({ error: "Only resolved questions can be disputed" });
    }
    if (!question.resolvedAt || Date.now() - question.resolvedAt.getTime() > DISPUTE_WINDOW_MS) {
      return reply.code(400).send({ error: "The dispute window for this question has passed" });
    }

    const existing = await prisma.dispute.findFirst({ where: { questionId: id, status: "OPEN" } });
    if (existing) return reply.code(400).send({ error: "This question already has an open dispute" });
    const mine = await prisma.dispute.findFirst({ where: { questionId: id, raisedById: userId } });
    if (mine) return reply.code(400).send({ error: "You've already disputed this question's resolution" });

    await prisma.$transaction(async (tx) => {
      await tx.dispute.create({
        data: { questionId: id, raisedById: userId, reason: body.reason, evidenceUrl: body.evidenceUrl ?? null },
      });
      await tx.question.update({ where: { id }, data: { status: "DISPUTED" } });
      await logQuestionEvent(tx, {
        questionId: id,
        type: "DISPUTE_RAISED",
        actorId: userId,
        fromStatus: "RESOLVED",
        toStatus: "DISPUTED",
        detail: `${body.reason}${body.evidenceUrl ? ` · evidence: ${body.evidenceUrl}` : ""}`,
      });
    });

    await prisma.analyticsEvent.create({ data: { name: "disputed", questionId: id, userId } }).catch(() => {});

    if (question.groupId) {
      const owners = await prisma.groupMember.findMany({ where: { groupId: question.groupId, role: "OWNER" }, select: { userId: true } });
      for (const o of owners) {
        await notifyUser(o.userId, id, "QUESTION_DISPUTED", `"${question.title}" resolution was disputed — review it from your group's Disputes tab.`);
      }
    } else {
      await notifyAdmins(id, "QUESTION_DISPUTED", `"${question.title}" resolution was disputed.`);
    }

    return reply.code(201).send({ id, status: "DISPUTED" });
  });

  app.post("/questions/:id/vote", { preHandler: app.authenticate }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const body = castVoteSchema.parse(request.body);
    const userId = request.authUser!.sub;
    const susp = await checkSuspendedError(userId);
    if (susp) return reply.code(403).send({ error: susp });

    const question = await prisma.question.findUnique({ where: { id } });
    if (!question) return reply.code(404).send({ error: "Question not found" });
    if (question.hiddenAt) {
      return reply.code(400).send({ error: "Calls are frozen while this question is under moderator review" });
    }
    if (!(await canAccessQuestion(question, userId))) return reply.code(404).send({ error: "Question not found" });

    // Everything from here is inside one transaction, behind a row lock on
    // this Question: the deadline re-check, the vote write, and the vote
    // event all serialize against closeExpiredQuestions/resolve taking their
    // own lock on the same row to flip status and freeze FinalPrediction.
    // Whichever side gets the lock first wins outright — there's no window
    // where a vote can commit after the snapshot was already taken.
    let myVote: MyVote;
    let isFirstVoteOnQuestion = false;
    try {
      const result = await prisma.$transaction(async (tx) => {
        await lockQuestionForUpdate(tx, id);
        const current = await tx.question.findUniqueOrThrow({ where: { id } });
        if (current.status !== "OPEN") {
          throw new QuestionStateError("Voting is closed for this question");
        }
        if (current.closesAt <= new Date()) {
          throw new QuestionStateError("This question has passed its close date");
        }

        const existingVote = await tx.vote.findUnique({ where: { questionId_userId: { questionId: id, userId } } });

        const hotTake = body.hotTake === undefined ? undefined : body.hotTake || null;
        const keepsSide = existingVote?.direction === body.direction && existingVote.crowdPctAtVote !== null;
        const crowdPctAtVote = keepsSide ? existingVote.crowdPctAtVote! : await crowdPctExcluding(tx, id, userId, body.direction);
        const saved = await tx.vote.upsert({
          where: { questionId_userId: { questionId: id, userId } },
          create: { questionId: id, userId, direction: body.direction, confidence: body.confidence, hotTake: hotTake ?? null, crowdPctAtVote },
          update: {
            direction: body.direction,
            confidence: body.confidence,
            crowdPctAtVote,
            ...(hotTake !== undefined ? { hotTake } : {}),
          },
        });
        if (hotTake !== undefined) await syncHotTakeComment(tx, id, userId, hotTake);

        // Append-only trail of every actual change — resubmitting the same
        // direction/confidence isn't a "mind change," so it doesn't get a new
        // event (avoids spamming duplicates from an accidental double-click).
        const isNoOp = existingVote && existingVote.direction === body.direction && existingVote.confidence === body.confidence;
        if (!isNoOp) {
          const priorEventCount = await tx.voteEvent.count({ where: { questionId: id, userId } });
          await tx.voteEvent.create({
            data: {
              questionId: id,
              userId,
              direction: body.direction,
              confidence: body.confidence,
              type: existingVote ? "UPDATED" : "CREATED",
              version: priorEventCount + 1,
            },
          });
        }
        return {
          vote: { direction: saved.direction, confidence: saved.confidence, hotTake: saved.hotTake },
          isNew: !existingVote,
        };
      });
      myVote = result.vote;
      isFirstVoteOnQuestion = result.isNew;
    } catch (err) {
      if (err instanceof QuestionStateError) return reply.code(400).send({ error: err.message });
      throw err;
    }

    if (isFirstVoteOnQuestion) {
      const confidenceBucket = body.confidence >= 80 ? "80-95" : body.confidence >= 65 ? "65-79" : "50-64";
      void recordAnalyticsEvent({
        name: "call_made",
        userId,
        questionId: question.groupId ? null : id,
        meta: {
          category: question.category,
          scope: question.groupId ? "circle" : question.flashMinutes ? "flash" : "public",
          confidenceBucket,
        },
      });
      const totalUserVotes = await prisma.vote.count({ where: { userId } });
      if (totalUserVotes === 1) {
        void recordAnalyticsEvent({ name: "first_call", userId, questionId: question.groupId ? null : id });
        void recordAnalyticsEvent({ name: "first_call_made", userId, questionId: question.groupId ? null : id });
      }
    }

    const rawAggregate = await computeAggregate(id);
    const snapshot = await maybeRecordSnapshot(id, rawAggregate);
    const aggregate = visibleAggregate(rawAggregate, votesHiddenNow(question));

    emitQuestionUpdate(app.io, {
      questionId: id,
      yesWeightedPct: aggregate.yesWeightedPct,
      totalVotes: aggregate.totalVotes,
      ...(aggregate.splitHidden ? { splitHidden: true, snapshot: null } : { snapshot }),
    });

    const commentCount = await prisma.comment.count({ where: { questionId: id, deletedAt: null } });
    return reply.send({ aggregate, myVote, commentCount });
  });

  app.post("/questions/:id/rating", { preHandler: app.authenticate }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const body = rateQuestionSchema.parse(request.body);
    const userId = request.authUser!.sub;

    const question = await prisma.question.findUnique({ where: { id } });
    if (!question) return reply.code(404).send({ error: "Question not found" });
    if (!(await canAccessQuestion(question, userId))) return reply.code(404).send({ error: "Question not found" });
    // Ratings feed the asker's creator score and trusted-asker status, so
    // self-rating would let an author grade their own way past moderation.
    if (question.authorId === userId) return reply.code(400).send({ error: "You can't rate your own question" });

    await prisma.questionRating.upsert({
      where: { questionId_userId: { questionId: id, userId } },
      create: { questionId: id, userId, rating: body.rating },
      update: { rating: body.rating },
    });

    const quality = await computeQualityRating(id);
    return reply.send({ quality });
  });

  // Group questions are low-stakes and shouldn't wait on the lone platform
  // admin — the group's own owner (or the question's author) resolves it
  // directly. Public questions still go exclusively through /admin/.../resolve.
  app.post("/questions/:id/resolve", { preHandler: app.authenticate }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const body = resolveQuestionSchema.parse(request.body);
    const userId = request.authUser!.sub;

    const question = await prisma.question.findUnique({ where: { id } });
    if (!question) return reply.code(404).send({ error: "Question not found" });
    if (!question.groupId) return reply.code(400).send({ error: "Only group questions can be self-resolved" });

    const membership = await prisma.groupMember.findUnique({
      where: { groupId_userId: { groupId: question.groupId, userId } },
    });
    const canResolve = question.authorId === userId || membership?.role === "OWNER";
    if (!canResolve) return reply.code(403).send({ error: "Only the asker or the group owner can resolve this" });

    if (question.status !== "OPEN" && question.status !== "CLOSED") {
      return reply.code(400).send({ error: "Only open or closed questions can be resolved" });
    }

    const resolvedAt = new Date();
    try {
      await prisma.$transaction(async (tx) => {
        await lockQuestionForUpdate(tx, id);
        const current = await tx.question.findUniqueOrThrow({ where: { id } });
        if (current.status !== "OPEN" && current.status !== "CLOSED") {
          throw new QuestionStateError("Only open or closed questions can be resolved");
        }

        await tx.question.update({
          where: { id },
          data: {
            status: "RESOLVED",
            resolution: body.resolution,
            resolvedAt,
            resolutionNote: body.note ?? null,
            resolutionSourceUrl: body.sourceUrl ?? null,
            resolvedById: userId,
          },
        });
        await recomputeForecastStatsForQuestion(tx, id);
        await logQuestionEvent(tx, {
          questionId: id,
          type: "RESOLVED",
          actorId: userId,
          fromStatus: current.status,
          toStatus: "RESOLVED",
          detail: `${body.resolution}${body.sourceUrl ? ` · source: ${body.sourceUrl}` : ""}${body.note ? ` · ${body.note}` : ""}`,
        });
      });
    } catch (err) {
      if (err instanceof QuestionStateError) return reply.code(400).send({ error: err.message });
      throw err;
    }

    emitQuestionResolved(app.io, { questionId: id, resolution: body.resolution, resolvedAt: resolvedAt.toISOString() });
    await notifyResolution(id, "QUESTION_RESOLVED", question, body.resolution);
    if (question.groupId) void notifyCircleWeeklyWinner(question.groupId).catch(() => {});

    return reply.send({ id, status: "RESOLVED", resolution: body.resolution });
  });

  app.get("/questions/:id/events", async (request, reply) => {
    const { id } = request.params as { id: string };
    const question = await prisma.question.findUnique({ where: { id }, select: { id: true, groupId: true, status: true, authorId: true } });
    if (!question) return reply.code(404).send({ error: "Question not found" });

    const viewerId = await optionalViewerId(request);
    if (!(await canAccessQuestion(question, viewerId))) return reply.code(404).send({ error: "Question not found" });

    const events = await prisma.questionEvent.findMany({
      where: { questionId: id },
      include: { actor: { select: { id: true, displayName: true, role: true, accuracyScore: true } } },
      orderBy: { createdAt: "asc" },
    });

    return events.map((e) => ({
      id: e.id,
      type: e.type,
      actor: e.actor ? authorToPublic(e.actor) : null,
      fromStatus: e.fromStatus,
      toStatus: e.toStatus,
      detail: e.detail,
      createdAt: e.createdAt.toISOString(),
    }));
  });

  // Public timeline for the Activity tab. Individual votes stay anonymous —
  // only a hot take (which already shows its author's side) carries a name.
  // Who called what on a circle question — members only, once voting is over,
  // and never for "keep secret forever" questions.
  app.get("/questions/:id/calls", async (request, reply) => {
    const { id } = request.params as { id: string };
    const question = await prisma.question.findUnique({
      where: { id },
      select: { id: true, groupId: true, status: true, authorId: true, hiddenVotes: true, revealVotesAtClose: true, closesAt: true, resolution: true },
    });
    const viewerId = await optionalViewerId(request);
    if (!question || !question.groupId || !viewerId || !(await canAccessQuestion(question, viewerId))) {
      return reply.code(404).send({ error: "Question not found" });
    }
    const votingOver = !(question.status === "OPEN" || question.status === "PENDING") || question.closesAt.getTime() <= Date.now();
    if (!votingOver || votesHiddenNow(question)) return { calls: [] satisfies CircleCallDTO[] };

    const votes = await prisma.vote.findMany({
      where: { questionId: id },
      select: { userId: true, direction: true, confidence: true, user: { select: { displayName: true } } },
      orderBy: [{ confidence: "desc" }, { createdAt: "asc" }],
    });
    const calls: CircleCallDTO[] = votes.map((v) => ({
      userId: v.userId,
      displayName: v.user.displayName,
      direction: v.direction,
      confidence: v.confidence,
      correct: question.status === "RESOLVED" && question.resolution ? v.direction === question.resolution : null,
    }));
    return { calls };
  });

  app.get("/questions/:id/activity", async (request, reply) => {
    const { id } = request.params as { id: string };
    const question = await prisma.question.findUnique({
      where: { id },
      select: {
        id: true,
        groupId: true,
        status: true,
        authorId: true,
        type: true,
        optionA: true,
        optionB: true,
        hiddenVotes: true,
        revealVotesAtClose: true,
        closesAt: true,
      },
    });
    if (!question) return reply.code(404).send({ error: "Question not found" });
    const viewerId = await optionalViewerId(request);
    if (!(await canAccessQuestion(question, viewerId))) return reply.code(404).send({ error: "Question not found" });

    const [events, votes, takes] = await Promise.all([
      prisma.questionEvent.findMany({
        where: { questionId: id },
        include: { actor: { select: { displayName: true } } },
        orderBy: { createdAt: "desc" },
        take: 40,
      }),
      prisma.voteEvent.findMany({
        where: { questionId: id },
        select: { id: true, userId: true, direction: true, confidence: true, type: true, version: true, createdAt: true },
        orderBy: { createdAt: "desc" },
        take: 80,
      }),
      prisma.comment.findMany({
        where: { questionId: id, isHotTake: true, deletedAt: null },
        select: { id: true, body: true, createdAt: true, userId: true, user: { select: { displayName: true } } },
        orderBy: { createdAt: "desc" },
        take: 40,
      }),
    ]);

    const label = (d: "YES" | "NO") => outcomeLabel(question, d);
    const takeSide = new Map(
      (
        await prisma.vote.findMany({
          where: { questionId: id, userId: { in: votesHiddenNow(question) ? [] : takes.map((t) => t.userId) } },
          select: { userId: true, direction: true },
        })
      ).map((v) => [v.userId, v.direction]),
    );

    // The previous event for the same voter tells a side switch from a confidence tweak.
    const priorByVoter = new Map<string, (typeof votes)[number][]>();
    for (const v of votes) priorByVoter.set(v.userId, [...(priorByVoter.get(v.userId) ?? []), v]);

    const STATUS_TEXT: Record<string, string> = {
      CREATED: "asked this question",
      APPROVED: "Question went live",
      REJECTED: "Question was rejected",
      AUTO_CLOSED: "Voting closed",
      RESOLVED: "Question resolved",
      DISPUTE_RAISED: "Resolution disputed",
      DISPUTE_UPHELD: "Dispute upheld, outcome corrected",
      DISPUTE_DISMISSED: "Dispute dismissed, outcome stands",
      WITHDRAWN: "Question withdrawn",
    };

    const items: QuestionActivityDTO[] = [
      ...events.map((e) => ({
        id: e.id,
        kind: "STATUS" as const,
        actorName: e.type === "CREATED" ? (e.actor?.displayName ?? null) : null,
        text: STATUS_TEXT[e.type] ?? e.type,
        detail: e.detail,
        createdAt: e.createdAt.toISOString(),
      })),
      ...votes.map((v) => {
        const earlier = (priorByVoter.get(v.userId) ?? []).find((p) => p.version === v.version - 1);
        const isFirst = v.type === "CREATED" || !earlier;
        const text = votesHiddenNow(question)
          ? isFirst
            ? "Someone made a call"
            : "Someone changed their call"
          : isFirst
            ? `Someone called ${label(v.direction)} at ${v.confidence}%`
            : earlier.direction !== v.direction
              ? `Someone switched to ${label(v.direction)} at ${v.confidence}%`
              : `Someone moved to ${v.confidence}% on ${label(v.direction)}`;
        return { id: v.id, kind: "VOTE" as const, actorName: null, text, detail: null, createdAt: v.createdAt.toISOString() };
      }),
      ...takes.map((t) => {
        const side = takeSide.get(t.userId);
        return {
          id: t.id,
          kind: "HOT_TAKE" as const,
          actorName: t.user.displayName,
          text: side ? `posted a hot take backing ${label(side)}` : "posted a hot take",
          detail: t.body.length > 140 ? `${t.body.slice(0, 139)}…` : t.body,
          createdAt: t.createdAt.toISOString(),
        };
      }),
    ]
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .slice(0, 60);

    return items;
  });

  // Self-only, like /users/me/predictions — this is "how did MY prediction on
  // this question evolve," never visible for anyone else's vote.
  app.get("/questions/:id/vote-history", { preHandler: app.authenticate }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const userId = request.authUser!.sub;

    const question = await prisma.question.findUnique({ where: { id }, select: { id: true, groupId: true, status: true, authorId: true } });
    if (!question) return reply.code(404).send({ error: "Question not found" });
    if (!(await canAccessQuestion(question, userId))) return reply.code(404).send({ error: "Question not found" });

    const events = await prisma.voteEvent.findMany({
      where: { questionId: id, userId },
      orderBy: { version: "asc" },
    });

    return events.map((e) => ({
      id: e.id,
      direction: e.direction,
      confidence: e.confidence,
      type: e.type,
      version: e.version,
      createdAt: e.createdAt.toISOString(),
    }));
  });
}
