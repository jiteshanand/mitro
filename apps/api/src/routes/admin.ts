import type { FastifyInstance } from "fastify";
import {
  publicResolveQuestionSchema,
  rejectQuestionSchema,
  upholdDisputeSchema,
  dismissDisputeSchema,
  reviewReportSchema,
  type AdminAnalyticsDTO,
  type PublicUser,
  type QuestionSummaryDTO,
  type ReportDTO,
  type SuspiciousSignupDTO,
} from "@mitro/shared";
import { prisma } from "../lib/prisma.js";
import { emitQuestionResolved } from "../ws/socket.js";
import { getCachedAggregate } from "../lib/aggregate.js";
import { getCachedQualityRating } from "../lib/rating.js";
import {
  defaultDeepLink,
  notifyFollowersOnPublicResolution,
  notifyMilestonesForVoters,
  notifyQuestionFollowers,
  notifyResolution,
  runClosingSoonSweep,
} from "../lib/notify.js";
import { closeExpiredQuestions, voteVisibilityFields } from "./questions.js";
import { recomputeForecastStatsForQuestion } from "../lib/forecastStats.js";
import { logQuestionEvent } from "../lib/questionEvents.js";
import { lockQuestionForUpdate, QuestionStateError } from "../lib/concurrency.js";
import { listOpenDisputes, upholdDispute, dismissDispute } from "../lib/disputes.js";
import { questionImageUrl } from "../lib/questionImages.js";
import { emptySocial } from "../lib/social.js";
import { questionLeagueSelect } from "../lib/leagues.js";

// referralCode intentionally omitted — see comments.ts' authorToPublic.
function authorToPublic(author: { id: string; displayName: string; role: "USER" | "ADMIN"; accuracyScore: number | null }): PublicUser {
  return { id: author.id, displayName: author.displayName, role: author.role, accuracyScore: author.accuracyScore, referralCode: null };
}

export async function adminRoutes(app: FastifyInstance): Promise<void> {
  const guards = { preHandler: [app.authenticate, app.requireAdmin] };

  app.post("/admin/questions/:id/approve", guards, async (request, reply) => {
    const { id } = request.params as { id: string };
    const question = await prisma.question.findUnique({ where: { id } });
    if (!question || question.groupId) return reply.code(404).send({ error: "Question not found" });
    if (question.status !== "PENDING") {
      return reply.code(400).send({ error: "Only pending questions can be approved" });
    }

    const adminId = request.authUser!.sub;
    const updated = await prisma.question.update({
      where: { id },
      data: {
        status: "OPEN",
        ...(question.flashMinutes ? { closesAt: new Date(Date.now() + question.flashMinutes * 60_000) } : {}),
      },
    });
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

  // Both leave the old file on disk; the worker writes the new one under a
  // bumped version, so caches never serve the old picture under the new URL.
  app.post("/admin/questions/:id/image/regenerate", guards, async (request, reply) => {
    const { id } = request.params as { id: string };
    const question = await prisma.question.findUnique({ where: { id }, select: { id: true } });
    if (!question) return reply.code(404).send({ error: "Question not found" });
    await prisma.question.update({ where: { id }, data: { imageStatus: "PENDING", imageAttempts: 0 } });
    return reply.send({ ok: true });
  });

  app.post("/admin/questions/:id/image/remove", guards, async (request, reply) => {
    const { id } = request.params as { id: string };
    const question = await prisma.question.findUnique({ where: { id }, select: { id: true } });
    if (!question) return reply.code(404).send({ error: "Question not found" });
    await prisma.question.update({ where: { id }, data: { imageStatus: "REMOVED" } });
    return reply.send({ ok: true });
  });

  app.post("/admin/questions/:id/reject", guards, async (request, reply) => {
    const { id } = request.params as { id: string };
    const body = rejectQuestionSchema.parse(request.body);
    const adminId = request.authUser!.sub;
    const question = await prisma.question.findUnique({ where: { id } });
    if (!question || question.groupId) return reply.code(404).send({ error: "Question not found" });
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
    const body = publicResolveQuestionSchema.parse(request.body);
    const adminId = request.authUser!.sub;

    const question = await prisma.question.findUnique({ where: { id } });
    if (!question || question.groupId) return reply.code(404).send({ error: "Question not found" });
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

    await notifyResolution(id, "QUESTION_RESOLVED", question, body.resolution);
    void notifyMilestonesForVoters(id).catch(() => {});
    void notifyFollowersOnPublicResolution(id, question.title, body.resolution).catch(() => {});

    return reply.send({ id, status: "RESOLVED", resolution: body.resolution });
  });

  app.get("/admin/disputes", guards, async () => listOpenDisputes({ kind: "public" }));

  app.post("/admin/disputes/:id/uphold", guards, async (request, reply) => {
    const { id } = request.params as { id: string };
    const body = upholdDisputeSchema.parse(request.body);
    try {
      const found = await upholdDispute(app.io, id, { kind: "public" }, request.authUser!.sub, body);
      if (!found) return reply.code(404).send({ error: "Dispute not found" });
    } catch (err) {
      if (err instanceof QuestionStateError) return reply.code(400).send({ error: err.message });
      throw err;
    }
    return reply.send({ id, status: "UPHELD" });
  });

  app.post("/admin/disputes/:id/dismiss", guards, async (request, reply) => {
    const { id } = request.params as { id: string };
    const body = dismissDisputeSchema.parse(request.body);
    try {
      const found = await dismissDispute(id, { kind: "public" }, request.authUser!.sub, body);
      if (!found) return reply.code(404).send({ error: "Dispute not found" });
    } catch (err) {
      if (err instanceof QuestionStateError) return reply.code(400).send({ error: err.message });
      throw err;
    }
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

  app.get("/admin/signups/suspicious", guards, async (): Promise<SuspiciousSignupDTO[]> => {
    const users = await prisma.user.findMany({
      where: { riskFlags: { isEmpty: false } },
      orderBy: { createdAt: "desc" },
      take: 100,
      select: {
        id: true,
        email: true,
        displayName: true,
        createdAt: true,
        emailVerifiedAt: true,
        signupIp: true,
        riskFlags: true,
        _count: { select: { votes: true, questions: true } },
      },
    });
    return users.map((u) => ({
      id: u.id,
      email: u.email,
      displayName: u.displayName,
      createdAt: u.createdAt.toISOString(),
      emailVerified: Boolean(u.emailVerifiedAt),
      signupIp: u.signupIp,
      riskFlags: u.riskFlags,
      voteCount: u._count.votes,
      questionCount: u._count.questions,
    }));
  });

  app.get("/admin/analytics", guards, async () => {
    await closeExpiredQuestions();
    const [statusCounts, totalUsers, totalVotes, categoryCounts] = await Promise.all([
      // Public questions only — private group questions never go through
      // platform moderation, so they don't belong in its stats or queues.
      prisma.question.groupBy({ by: ["status"], where: { groupId: null }, _count: { _all: true } }),
      prisma.user.count(),
      prisma.vote.count(),
      prisma.question.groupBy({
        by: ["category"],
        where: { status: { in: ["OPEN", "CLOSED", "RESOLVED"] }, groupId: null },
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
      prisma.question.findMany({ where: { status: "OPEN", groupId: null }, include: { author: true, league: questionLeagueSelect }, take: 200 }),
      prisma.question.findMany({
        where: { status: { in: ["OPEN", "CLOSED"] }, closesAt: { lt: new Date() }, groupId: null },
        include: { author: true, league: questionLeagueSelect },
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
        groupInviteCode: null,
        type: q.type,
        optionA: q.optionA,
        optionB: q.optionB,
        imageUrl: questionImageUrl(q),
        flashMinutes: q.flashMinutes,
        league: q.league,
        matchFixture: q.matchFixture,
        ...voteVisibilityFields(q),
        ...emptySocial(),
      };
    }

    const openSummaries = await Promise.all(openQuestions.map(toSummary));
    const mostContested = openSummaries
      .filter((q) => q.aggregate.totalVotes >= 3)
      .sort((a, b) => Math.abs(50 - a.aggregate.yesWeightedPct) - Math.abs(50 - b.aggregate.yesWeightedPct))
      .slice(0, 10);

    const overdue = await Promise.all(overdueQuestions.map(toSummary));

    const weekAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
    const [funnelTotalRows, funnel7dRows] = await Promise.all([
      prisma.analyticsEvent.groupBy({ by: ["name"], _count: { _all: true } }),
      prisma.analyticsEvent.groupBy({ by: ["name"], where: { createdAt: { gte: weekAgo } }, _count: { _all: true } }),
    ]);
    const toMap = (rows: { name: string; _count: { _all: number } }[]) => {
      const out: Record<string, number> = {
        detail_view: 0,
        result_view: 0,
        resolved_filter_click: 0,
        share_click: 0,
        login_prompt: 0,
        login_success: 0,
        login_success_return: 0,
        first_call: 0,
        first_call_after_login: 0,
        invite_sent: 0,
        invite_join_after_login: 0,
      };
      for (const r of rows) out[r.name] = r._count._all;
      return out;
    };

    const analytics: AdminAnalyticsDTO = {
      totalsByStatus,
      totalUsers,
      totalVotes,
      approvalRate,
      categoryBreakdown,
      mostContested,
      overdue,
      funnel: { last7d: toMap(funnel7dRows), total: toMap(funnelTotalRows) },
    };
    return analytics;
  });

  app.get("/admin/notifications/audit", guards, async () => {
    const rows = await prisma.notification.findMany({
      orderBy: { createdAt: "desc" },
      take: 60,
      include: { user: { select: { displayName: true } } },
    });
    return {
      rows: rows.map((r) => ({
        id: r.id,
        type: r.type,
        userId: r.userId,
        recipientName: r.user.displayName,
        createdAt: r.createdAt.toISOString(),
        readAt: r.readAt?.toISOString() ?? null,
        deepLink: defaultDeepLink(r),
      })),
    };
  });

  app.post("/admin/notifications/sweep-closing-soon", guards, async () => {
    const created = await runClosingSoonSweep();
    return { ok: true, created };
  });
}
