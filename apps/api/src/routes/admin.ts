import type { FastifyInstance } from "fastify";
import {
  resolveQuestionSchema,
  rejectQuestionSchema,
  upholdDisputeSchema,
  dismissDisputeSchema,
  reviewReportSchema,
  type AdminAnalyticsDTO,
  type PublicUser,
  type QuestionSummaryDTO,
  type DisputeDTO,
  type ReportDTO,
} from "@predictor/shared";
import { prisma } from "../lib/prisma.js";
import { emitQuestionResolved } from "../ws/socket.js";
import { getCachedAggregate } from "../lib/aggregate.js";
import { getCachedQualityRating } from "../lib/rating.js";
import { notifyQuestionFollowers } from "../lib/notify.js";
import { closeExpiredQuestions } from "./questions.js";
import { recomputeForecastStatsForQuestion } from "../lib/forecastStats.js";
import { logQuestionEvent } from "../lib/questionEvents.js";
import { lockQuestionForUpdate, QuestionStateError } from "../lib/concurrency.js";

// referralCode intentionally omitted — see comments.ts' authorToPublic.
function authorToPublic(author: { id: string; displayName: string; role: "USER" | "ADMIN"; accuracyScore: number | null }): PublicUser {
  return { id: author.id, displayName: author.displayName, role: author.role, accuracyScore: author.accuracyScore, referralCode: null };
}

export async function adminRoutes(app: FastifyInstance): Promise<void> {
  const guards = { preHandler: [app.authenticate, app.requireAdmin] };

  app.post("/admin/questions/:id/approve", guards, async (request, reply) => {
    const { id } = request.params as { id: string };
    const question = await prisma.question.findUnique({ where: { id } });
    if (!question) return reply.code(404).send({ error: "Question not found" });
    if (question.status !== "PENDING") {
      return reply.code(400).send({ error: "Only pending questions can be approved" });
    }

    const adminId = request.authUser!.sub;
    const updated = await prisma.question.update({ where: { id }, data: { status: "OPEN" } });
    await logQuestionEvent(prisma, {
      questionId: id,
      type: "APPROVED",
      actorId: adminId,
      fromStatus: "PENDING",
      toStatus: "OPEN",
    });
    await notifyQuestionFollowers(id, "QUESTION_APPROVED", `Your question "${updated.title}" was approved and is now open for voting.`);
    return reply.send({ id: updated.id, status: updated.status });
  });

  app.post("/admin/questions/:id/reject", guards, async (request, reply) => {
    const { id } = request.params as { id: string };
    const body = rejectQuestionSchema.parse(request.body);
    const adminId = request.authUser!.sub;
    const question = await prisma.question.findUnique({ where: { id } });
    if (!question) return reply.code(404).send({ error: "Question not found" });
    if (question.status !== "PENDING") {
      return reply.code(400).send({ error: "Only pending questions can be rejected" });
    }

    const updated = await prisma.question.update({
      where: { id },
      data: { status: "REJECTED", rejectionReason: body.reason },
    });
    await logQuestionEvent(prisma, {
      questionId: id,
      type: "REJECTED",
      actorId: adminId,
      fromStatus: "PENDING",
      toStatus: "REJECTED",
      detail: body.reason,
    });
    return reply.send({ id: updated.id, status: updated.status });
  });

  app.post("/admin/questions/:id/resolve", guards, async (request, reply) => {
    const { id } = request.params as { id: string };
    const body = resolveQuestionSchema.parse(request.body);
    const adminId = request.authUser!.sub;

    const question = await prisma.question.findUnique({ where: { id } });
    if (!question) return reply.code(404).send({ error: "Question not found" });
    if (question.status !== "OPEN" && question.status !== "CLOSED") {
      return reply.code(400).send({ error: "Only open or closed questions can be resolved" });
    }

    const resolvedAt = new Date();
    try {
      await prisma.$transaction(async (tx) => {
        // Same row lock a vote/close takes — guarantees no vote can land after
        // this resolves the question and freezes its FinalPrediction snapshot.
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
            resolvedById: adminId,
          },
        });
        await recomputeForecastStatsForQuestion(tx, id);
        await logQuestionEvent(tx, {
          questionId: id,
          type: "RESOLVED",
          actorId: adminId,
          fromStatus: current.status,
          toStatus: "RESOLVED",
          detail: `${body.resolution}${body.sourceUrl ? ` · source: ${body.sourceUrl}` : ""}${body.note ? ` · ${body.note}` : ""}`,
        });
      });
    } catch (err) {
      if (err instanceof QuestionStateError) return reply.code(400).send({ error: err.message });
      throw err;
    }

    emitQuestionResolved(app.io, {
      questionId: id,
      resolution: body.resolution,
      resolvedAt: resolvedAt.toISOString(),
    });

    await notifyQuestionFollowers(
      id,
      "QUESTION_RESOLVED",
      `"${question.title}" resolved ${body.resolution}.`,
    );

    return reply.send({ id, status: "RESOLVED", resolution: body.resolution });
  });

  app.get("/admin/disputes", guards, async () => {
    const disputes = await prisma.dispute.findMany({
      where: { status: "OPEN" },
      include: { raisedBy: true, question: { select: { title: true, resolution: true } } },
      orderBy: { createdAt: "asc" },
    });

    const dtos: DisputeDTO[] = disputes.map((d) => ({
      id: d.id,
      questionId: d.questionId,
      questionTitle: d.question.title,
      raisedBy: authorToPublic(d.raisedBy),
      reason: d.reason,
      status: d.status,
      adminNote: d.adminNote,
      currentResolution: d.question.resolution,
      createdAt: d.createdAt.toISOString(),
      resolvedAt: d.resolvedAt?.toISOString() ?? null,
    }));
    return dtos;
  });

  app.post("/admin/disputes/:id/uphold", guards, async (request, reply) => {
    const { id } = request.params as { id: string };
    const body = upholdDisputeSchema.parse(request.body);
    const adminId = request.authUser!.sub;

    const dispute = await prisma.dispute.findUnique({ where: { id }, include: { question: true } });
    if (!dispute) return reply.code(404).send({ error: "Dispute not found" });
    if (dispute.status !== "OPEN") return reply.code(400).send({ error: "This dispute has already been decided" });

    const resolvedAt = new Date();
    try {
      await prisma.$transaction(async (tx) => {
        await lockQuestionForUpdate(tx, dispute.questionId);
        const currentDispute = await tx.dispute.findUniqueOrThrow({ where: { id } });
        if (currentDispute.status !== "OPEN") throw new QuestionStateError("This dispute has already been decided");

        await tx.question.update({
          where: { id: dispute.questionId },
          data: {
            status: "RESOLVED",
            resolution: body.resolution,
            resolvedAt,
            resolutionNote: body.note ?? null,
            resolutionSourceUrl: body.sourceUrl ?? null,
            resolvedById: adminId,
          },
        });
        await recomputeForecastStatsForQuestion(tx, dispute.questionId, "DISPUTE_CORRECTION");
        await tx.dispute.update({
          where: { id },
          data: { status: "UPHELD", resolvedAt, resolvedById: adminId },
        });
        // The correction itself is the auditable event here — record what the
        // resolution *was* before this overwrites it, not just what it becomes.
        const prior = dispute.question;
        await logQuestionEvent(tx, {
          questionId: dispute.questionId,
          type: "DISPUTE_UPHELD",
          actorId: adminId,
          fromStatus: "DISPUTED",
          toStatus: "RESOLVED",
          detail: `Corrected from ${prior.resolution ?? "unset"}${prior.resolutionSourceUrl ? ` (source: ${prior.resolutionSourceUrl})` : ""} to ${body.resolution}${body.sourceUrl ? ` · source: ${body.sourceUrl}` : ""}${body.note ? ` · ${body.note}` : ""}`,
        });
      });
    } catch (err) {
      if (err instanceof QuestionStateError) return reply.code(400).send({ error: err.message });
      throw err;
    }

    emitQuestionResolved(app.io, {
      questionId: dispute.questionId,
      resolution: body.resolution,
      resolvedAt: resolvedAt.toISOString(),
    });
    await notifyQuestionFollowers(
      dispute.questionId,
      "DISPUTE_RESOLVED",
      `"${dispute.question.title}" was re-resolved ${body.resolution} after a dispute.`,
    );

    return reply.send({ id, status: "UPHELD" });
  });

  app.post("/admin/disputes/:id/dismiss", guards, async (request, reply) => {
    const { id } = request.params as { id: string };
    const body = dismissDisputeSchema.parse(request.body);
    const adminId = request.authUser!.sub;

    const dispute = await prisma.dispute.findUnique({ where: { id }, include: { question: true } });
    if (!dispute) return reply.code(404).send({ error: "Dispute not found" });
    if (dispute.status !== "OPEN") return reply.code(400).send({ error: "This dispute has already been decided" });

    const resolvedAt = new Date();
    try {
      await prisma.$transaction(async (tx) => {
        await lockQuestionForUpdate(tx, dispute.questionId);
        const currentDispute = await tx.dispute.findUniqueOrThrow({ where: { id } });
        if (currentDispute.status !== "OPEN") throw new QuestionStateError("This dispute has already been decided");

        await tx.question.update({ where: { id: dispute.questionId }, data: { status: "RESOLVED" } });
        await tx.dispute.update({
          where: { id },
          data: { status: "DISMISSED", adminNote: body.adminNote ?? null, resolvedAt, resolvedById: adminId },
        });
        await logQuestionEvent(tx, {
          questionId: dispute.questionId,
          type: "DISPUTE_DISMISSED",
          actorId: adminId,
          fromStatus: "DISPUTED",
          toStatus: "RESOLVED",
          detail: body.adminNote ?? "Original resolution upheld as-is",
        });
      });
    } catch (err) {
      if (err instanceof QuestionStateError) return reply.code(400).send({ error: err.message });
      throw err;
    }

    await notifyQuestionFollowers(
      dispute.questionId,
      "DISPUTE_RESOLVED",
      `The dispute on "${dispute.question.title}" was reviewed; the original resolution stands.`,
    );

    return reply.send({ id, status: "DISMISSED" });
  });

  app.get("/admin/reports", guards, async (request) => {
    const { status } = request.query as { status?: string };
    const reports = await prisma.report.findMany({
      where: { status: (status as "PENDING" | "DISMISSED" | "ACTIONED") ?? "PENDING" },
      include: { reporter: true },
      orderBy: { createdAt: "asc" },
    });

    const questionIds = reports.filter((r) => r.targetType === "QUESTION").map((r) => r.targetId);
    const commentIds = reports.filter((r) => r.targetType === "COMMENT").map((r) => r.targetId);
    const [questions, comments] = await Promise.all([
      prisma.question.findMany({ where: { id: { in: questionIds } }, select: { id: true, title: true } }),
      prisma.comment.findMany({ where: { id: { in: commentIds } }, select: { id: true, body: true } }),
    ]);
    const questionTitleById = new Map(questions.map((q) => [q.id, q.title]));
    const commentBodyById = new Map(comments.map((c) => [c.id, c.body]));

    const dtos: ReportDTO[] = reports.map((r) => ({
      id: r.id,
      targetType: r.targetType,
      targetId: r.targetId,
      targetPreview:
        r.targetType === "QUESTION"
          ? (questionTitleById.get(r.targetId) ?? "(question removed)")
          : (commentBodyById.get(r.targetId) ?? "(comment removed)"),
      reporter: authorToPublic(r.reporter),
      reason: r.reason,
      status: r.status,
      createdAt: r.createdAt.toISOString(),
      reviewedAt: r.reviewedAt?.toISOString() ?? null,
    }));
    return dtos;
  });

  app.post("/admin/reports/:id/dismiss", guards, async (request, reply) => {
    const { id } = request.params as { id: string };
    reviewReportSchema.parse(request.body ?? {});
    const adminId = request.authUser!.sub;

    const report = await prisma.report.findUnique({ where: { id } });
    if (!report) return reply.code(404).send({ error: "Report not found" });

    await prisma.report.update({
      where: { id },
      data: { status: "DISMISSED", reviewedAt: new Date(), reviewedById: adminId },
    });
    return reply.send({ id, status: "DISMISSED" });
  });

  app.post("/admin/reports/:id/action", guards, async (request, reply) => {
    const { id } = request.params as { id: string };
    reviewReportSchema.parse(request.body ?? {});
    const adminId = request.authUser!.sub;

    const report = await prisma.report.findUnique({ where: { id } });
    if (!report) return reply.code(404).send({ error: "Report not found" });

    await prisma.report.update({
      where: { id },
      data: { status: "ACTIONED", reviewedAt: new Date(), reviewedById: adminId },
    });
    return reply.send({ id, status: "ACTIONED" });
  });

  app.get("/admin/analytics", guards, async () => {
    await closeExpiredQuestions();
    const [statusCounts, totalUsers, totalVotes, categoryCounts] = await Promise.all([
      prisma.question.groupBy({ by: ["status"], _count: { _all: true } }),
      prisma.user.count(),
      prisma.vote.count(),
      prisma.question.groupBy({
        by: ["category"],
        where: { status: { in: ["OPEN", "CLOSED", "RESOLVED"] } },
        _count: { _all: true },
      }),
    ]);

    const totalsByStatus = { PENDING: 0, OPEN: 0, REJECTED: 0, CLOSED: 0, RESOLVED: 0, DISPUTED: 0, WITHDRAWN: 0 };
    for (const row of statusCounts) totalsByStatus[row.status] = row._count._all;

    const approvedTotal = totalsByStatus.OPEN + totalsByStatus.CLOSED + totalsByStatus.RESOLVED;
    const decidedTotal = approvedTotal + totalsByStatus.REJECTED;
    const approvalRate = decidedTotal === 0 ? 0 : (approvedTotal / decidedTotal) * 100;

    const categoryBreakdown = categoryCounts.map((c) => ({ category: c.category, count: c._count._all }));

    const [openQuestions, overdueQuestions] = await Promise.all([
      prisma.question.findMany({ where: { status: "OPEN" }, include: { author: true }, take: 200 }),
      prisma.question.findMany({
        where: { status: { in: ["OPEN", "CLOSED"] }, closesAt: { lt: new Date() } },
        include: { author: true },
        take: 50,
      }),
    ]);

    async function toSummary(q: (typeof openQuestions)[number]): Promise<QuestionSummaryDTO> {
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
        // Admin analytics isn't a per-viewer view, so there's no "viewer's vote"/"follow" concept here.
        commentCount: 0,
        myVote: null,
        isFollowing: false,
        groupId: q.groupId,
        groupName: null,
      };
    }

    const openSummaries = await Promise.all(openQuestions.map(toSummary));
    const mostContested = openSummaries
      .filter((q) => q.aggregate.totalVotes >= 3)
      .sort((a, b) => Math.abs(50 - a.aggregate.yesWeightedPct) - Math.abs(50 - b.aggregate.yesWeightedPct))
      .slice(0, 10);

    const overdue = await Promise.all(overdueQuestions.map(toSummary));

    const analytics: AdminAnalyticsDTO = {
      totalsByStatus,
      totalUsers,
      totalVotes,
      approvalRate,
      categoryBreakdown,
      mostContested,
      overdue,
    };
    return analytics;
  });
}
