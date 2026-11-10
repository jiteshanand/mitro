import type { FastifyInstance } from "fastify";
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
} from "@predictor/shared";
import { prisma } from "../lib/prisma.js";
import { computeAggregate, getCachedAggregate, maybeRecordSnapshot } from "../lib/aggregate.js";
import { computeQualityRating, getCachedQualityRating } from "../lib/rating.js";
import { notifyQuestionFollowers, notifyAdmins } from "../lib/notify.js";
import { emitQuestionUpdate, emitQuestionResolved } from "../ws/socket.js";
import { recomputeForecastStatsForQuestion } from "../lib/forecastStats.js";
import { logQuestionEvent } from "../lib/questionEvents.js";
import { optionalViewerId, canAccessQuestion } from "../lib/questionAccess.js";
import { lockFinalPredictions } from "../lib/finalPrediction.js";
import { lockQuestionForUpdate, QuestionStateError } from "../lib/concurrency.js";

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
  const approvedQuestions = await prisma.question.findMany({
    where: { authorId, status: { in: ["OPEN", "CLOSED", "RESOLVED"] } },
    select: { id: true },
  });
  if (approvedQuestions.length < TRUSTED_ASKER_MIN_QUESTIONS) return false;

  const everRejected = await prisma.question.count({ where: { authorId, status: "REJECTED" } });
  if (everRejected > 0) return false;

  const { _avg } = await prisma.questionRating.aggregate({
    where: { questionId: { in: approvedQuestions.map((q) => q.id) } },
    _avg: { rating: true },
  });
  return (_avg.rating ?? 0) >= TRUSTED_ASKER_MIN_AVG_RATING;
}

type QuestionWithAuthor = {
  id: string;
  authorId: string;
  groupId: string | null;
  title: string;
  description: string;
  resolutionCriteria: string;
  category: string;
  status: "PENDING" | "OPEN" | "REJECTED" | "CLOSED" | "RESOLVED" | "DISPUTED" | "WITHDRAWN";
  resolution: "YES" | "NO" | null;
  resolvedAt: Date | null;
  resolutionNote: string | null;
  resolutionSourceUrl: string | null;
  rejectionReason: string | null;
  closesAt: Date;
  createdAt: Date;
  updatedAt: Date;
  author: { id: string; displayName: string; role: "USER" | "ADMIN"; accuracyScore: number | null };
  group: { name: string } | null;
};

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
  const [aggregate, quality, commentCount] = await Promise.all([
    getCachedAggregate(question.id),
    getCachedQualityRating(question.id),
    prisma.comment.count({ where: { questionId: question.id, deletedAt: null } }),
  ]);

  let myVote: QuestionDetailDTO["myVote"] = null;
  let myRating: number | null = null;
  let isFollowing = false;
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
    if (vote) myVote = { direction: vote.direction, confidence: vote.confidence };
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
  if (expired.length === 0) return;

  // One transaction per question, behind the same row lock a concurrent
  // vote takes — whichever gets there first wins, so a vote can never land
  // after this closes the question and freezes its FinalPrediction
  // snapshot, and this can never freeze a snapshot mid-vote-write either.
  for (const q of expired) {
    await prisma.$transaction(async (tx) => {
      await lockQuestionForUpdate(tx, q.id);
      const current = await tx.question.findUnique({ where: { id: q.id }, select: { status: true, closesAt: true } });
      // Already closed/resolved by a concurrent sweep or an admin resolve
      // that ran first and won the lock — nothing left to do here.
      if (!current || current.status !== "OPEN" || current.closesAt > new Date()) return;

      await lockFinalPredictions(tx, q.id);
      await tx.question.update({ where: { id: q.id }, data: { status: "CLOSED" } });
      await tx.questionEvent.create({
        data: { questionId: q.id, type: "AUTO_CLOSED", fromStatus: "OPEN", toStatus: "CLOSED" },
      });
    });
  }
}

interface QuestionListFilter {
  groupId: string | null;
  status?: QuestionWithAuthor["status"];
  category?: string;
  search?: string;
  authorId?: string;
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
    },
    include: { author: true, group: { select: { name: true } } },
    orderBy: { createdAt: "desc" },
    take: 100,
  })) as QuestionWithAuthor[];

  const questionIds = questions.map((q) => q.id);

  const myVoteByQuestion = viewerId
    ? new Map<string, MyVote>(
        (
          await prisma.vote.findMany({
            where: { userId: viewerId, questionId: { in: questionIds } },
            select: { questionId: true, direction: true, confidence: true },
          })
        ).map((v) => [v.questionId, { direction: v.direction, confidence: v.confidence }]),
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

  const summaries: QuestionSummaryDTO[] = await Promise.all(
    questions.map(async (q) => {
      const [aggregate, quality] = await Promise.all([getCachedAggregate(q.id), getCachedQualityRating(q.id)]);
      return {
        id: q.id,
        title: q.title,
        category: q.category,
        status: q.status,
        closesAt: q.closesAt.toISOString(),
        createdAt: q.createdAt.toISOString(),
        updatedAt: q.updatedAt.toISOString(),
        author: authorToPublic(q.author),
        aggregate,
        quality,
        commentCount: commentCountByQuestion.get(q.id) ?? 0,
        myVote: myVoteByQuestion.get(q.id) ?? null,
        isFollowing: followedQuestionIds.has(q.id),
        groupId: q.groupId,
        groupName: q.group?.name ?? null,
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

  return summaries;
}

export async function questionRoutes(app: FastifyInstance): Promise<void> {
  app.get("/questions", async (request) => {
    const query = listQuestionsQuerySchema.parse(request.query);
    const viewerId = await optionalViewerId(request);
    await closeExpiredQuestions();

    return listQuestionSummaries(
      {
        groupId: null,
        status: query.status,
        category: query.category,
        search: query.search,
        authorId: query.authorId,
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
      include: { author: true, group: { select: { name: true } } },
      orderBy: { createdAt: "desc" },
      take: 200,
    })) as QuestionWithAuthor[];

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
          aggregate,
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
      include: { author: true, group: { select: { name: true } } },
    })) as QuestionWithAuthor | null;

    if (!question) return reply.code(404).send({ error: "Question not found" });

    const authUserId = await optionalViewerId(request);
    if (!(await canAccessQuestion(question, authUserId))) {
      return reply.code(404).send({ error: "Question not found" });
    }

    if (question.status === "OPEN" && question.closesAt <= new Date()) {
      question = (await prisma.question.update({
        where: { id },
        data: { status: "CLOSED" },
        include: { author: true, group: { select: { name: true } } },
      })) as QuestionWithAuthor;
      await logQuestionEvent(prisma, { questionId: id, type: "AUTO_CLOSED", fromStatus: "OPEN", toStatus: "CLOSED" });
    }

    return buildDetailDto(question, authUserId);
  });

  app.get("/questions/:id/history", async (request, reply) => {
    const { id } = request.params as { id: string };
    const { range } = historyQuerySchema.parse(request.query);

    const question = await prisma.question.findUnique({ where: { id }, select: { id: true, groupId: true } });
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

    if (body.groupId) {
      const member = await prisma.groupMember.findUnique({
        where: { groupId_userId: { groupId: body.groupId, userId: authorId } },
      });
      if (!member) return reply.code(403).send({ error: "You're not a member of that group" });
    }

    const recentCount = await prisma.question.count({
      where: {
        authorId,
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
    const trusted = body.groupId ? true : await isTrustedAsker(authorId);

    const question = await prisma.question.create({
      data: {
        title: body.title,
        description: body.description,
        resolutionCriteria: body.resolutionCriteria,
        category: body.category,
        closesAt: new Date(body.closesAt),
        authorId,
        groupId: body.groupId,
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

  app.patch("/questions/:id", { preHandler: app.authenticate }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const { sub: userId, role } = request.authUser!;

    const question = (await prisma.question.findUnique({
      where: { id },
      include: { author: true, group: { select: { name: true } } },
    })) as QuestionWithAuthor | null;
    if (!question) return reply.code(404).send({ error: "Question not found" });

    const isOwner = question.authorId === userId;
    if (!isOwner && role !== "ADMIN") return reply.code(403).send({ error: "Forbidden" });

    const body = updateQuestionSchema.parse(request.body);

    if (question.status === "RESOLVED" || question.status === "REJECTED" || question.status === "WITHDRAWN") {
      return reply.code(400).send({ error: "This question can no longer be edited" });
    }

    const { totalVotes } = await getCachedAggregate(id);
    if (totalVotes > 0 && (body.resolutionCriteria !== undefined || body.closesAt !== undefined)) {
      return reply
        .code(400)
        .send({ error: "Resolution criteria and close date are locked once a question has votes" });
    }

    const updated = (await prisma.question.update({
      where: { id },
      data: {
        ...(body.title !== undefined ? { title: body.title } : {}),
        ...(body.description !== undefined ? { description: body.description } : {}),
        ...(body.category !== undefined ? { category: body.category } : {}),
        ...(body.resolutionCriteria !== undefined ? { resolutionCriteria: body.resolutionCriteria } : {}),
        ...(body.closesAt !== undefined ? { closesAt: new Date(body.closesAt) } : {}),
      },
      include: { author: true, group: { select: { name: true } } },
    })) as QuestionWithAuthor;

    return buildDetailDto(updated, userId);
  });

  app.post("/questions/:id/withdraw", { preHandler: app.authenticate }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const { sub: userId, role } = request.authUser!;

    const question = await prisma.question.findUnique({ where: { id } });
    if (!question) return reply.code(404).send({ error: "Question not found" });

    const isOwner = question.authorId === userId;
    if (!isOwner && role !== "ADMIN") return reply.code(403).send({ error: "Forbidden" });

    if (!["PENDING", "OPEN", "CLOSED"].includes(question.status)) {
      return reply.code(400).send({ error: "This question can no longer be withdrawn" });
    }

    await prisma.question.update({ where: { id }, data: { status: "WITHDRAWN" } });
    await logQuestionEvent(prisma, {
      questionId: id,
      type: "WITHDRAWN",
      actorId: userId,
      fromStatus: question.status,
      toStatus: "WITHDRAWN",
    });
    await notifyQuestionFollowers(id, "QUESTION_WITHDRAWN", `"${question.title}" was withdrawn by its author.`);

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

    await prisma.$transaction(async (tx) => {
      await tx.dispute.create({ data: { questionId: id, raisedById: userId, reason: body.reason } });
      await tx.question.update({ where: { id }, data: { status: "DISPUTED" } });
      await logQuestionEvent(tx, {
        questionId: id,
        type: "DISPUTE_RAISED",
        actorId: userId,
        fromStatus: "RESOLVED",
        toStatus: "DISPUTED",
        detail: body.reason,
      });
    });

    await notifyAdmins(id, "QUESTION_DISPUTED", `"${question.title}" resolution was disputed.`);

    return reply.code(201).send({ id, status: "DISPUTED" });
  });

  app.post("/questions/:id/vote", { preHandler: app.authenticate }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const body = castVoteSchema.parse(request.body);
    const userId = request.authUser!.sub;

    const question = await prisma.question.findUnique({ where: { id } });
    if (!question) return reply.code(404).send({ error: "Question not found" });
    if (!(await canAccessQuestion(question, userId))) return reply.code(404).send({ error: "Question not found" });

    // Everything from here is inside one transaction, behind a row lock on
    // this Question: the deadline re-check, the vote write, and the vote
    // event all serialize against closeExpiredQuestions/resolve taking their
    // own lock on the same row to flip status and freeze FinalPrediction.
    // Whichever side gets the lock first wins outright — there's no window
    // where a vote can commit after the snapshot was already taken.
    try {
      await prisma.$transaction(async (tx) => {
        await lockQuestionForUpdate(tx, id);
        const current = await tx.question.findUniqueOrThrow({ where: { id } });
        if (current.status !== "OPEN") {
          throw new QuestionStateError("Voting is closed for this question");
        }
        if (current.closesAt <= new Date()) {
          throw new QuestionStateError("This question has passed its close date");
        }

        const existingVote = await tx.vote.findUnique({ where: { questionId_userId: { questionId: id, userId } } });

        await tx.vote.upsert({
          where: { questionId_userId: { questionId: id, userId } },
          create: { questionId: id, userId, direction: body.direction, confidence: body.confidence },
          update: { direction: body.direction, confidence: body.confidence },
        });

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
      });
    } catch (err) {
      if (err instanceof QuestionStateError) return reply.code(400).send({ error: err.message });
      throw err;
    }

    const aggregate = await computeAggregate(id);
    const snapshot = await maybeRecordSnapshot(id, aggregate);

    emitQuestionUpdate(app.io, {
      questionId: id,
      yesWeightedPct: aggregate.yesWeightedPct,
      totalVotes: aggregate.totalVotes,
      snapshot,
    });

    return reply.send({ aggregate });
  });

  app.post("/questions/:id/rating", { preHandler: app.authenticate }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const body = rateQuestionSchema.parse(request.body);
    const userId = request.authUser!.sub;

    const question = await prisma.question.findUnique({ where: { id } });
    if (!question) return reply.code(404).send({ error: "Question not found" });
    if (!(await canAccessQuestion(question, userId))) return reply.code(404).send({ error: "Question not found" });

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
    await notifyQuestionFollowers(id, "QUESTION_RESOLVED", `"${question.title}" resolved ${body.resolution}.`);

    return reply.send({ id, status: "RESOLVED", resolution: body.resolution });
  });

  app.get("/questions/:id/events", async (request, reply) => {
    const { id } = request.params as { id: string };
    const question = await prisma.question.findUnique({ where: { id }, select: { id: true, groupId: true } });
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

  // Self-only, like /users/me/predictions — this is "how did MY prediction on
  // this question evolve," never visible for anyone else's vote.
  app.get("/questions/:id/vote-history", { preHandler: app.authenticate }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const userId = request.authUser!.sub;

    const question = await prisma.question.findUnique({ where: { id }, select: { id: true, groupId: true } });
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
