import type { FastifyInstance } from "fastify";
import {
  publicResolveQuestionSchema,
  voidQuestionSchema,
  rejectQuestionSchema,
  upholdDisputeSchema,
  dismissDisputeSchema,
  reviewReportSchema,
  moderationGroupActionSchema,
  type AdminAnalyticsDTO,
  type FounderDashboardDTO,
  type FounderFunnelStepDTO,
  type FounderWindow,
  type GroupedReportDTO,
  type ModerationAuditDTO,
  type PublicUser,
  type QuestionSummaryDTO,
  type ReportDTO,
  type ResolutionAuditLogDTO,
  type ResolutionMetricsBucketDTO,
  type ResolutionMetricsDTO,
  type ResolutionQueueItemDTO,
  type ResolutionQueueResponseDTO,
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
  notifyVoided,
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

const SENSITIVE_CATEGORY_RE = /\b(politics|markets?|economy|finance|law|legal|election|policy)\b/i;

function isSensitiveCategory(category: string): boolean {
  return SENSITIVE_CATEGORY_RE.test(category);
}

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return Math.round(sorted[idx]);
}

function buildMetricsBucket(label: string, values: number[]): ResolutionMetricsBucketDTO {
  const sorted = [...values].sort((a, b) => a - b);
  return {
    label,
    count: sorted.length,
    medianMinutes: percentile(sorted, 50),
    p95Minutes: percentile(sorted, 95),
  };
}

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
    if (isSensitiveCategory(question.category) && !body.criteriaConfirmed) {
      return reply.code(400).send({ error: "Sensitive category (Politics/Markets/Law) requires confirming resolution criteria were checked" });
    }

    const resolvedAt = new Date();
    const sourceDate = new Date(body.sourceDate);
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
            resolutionNote: body.note,
            resolutionSourceUrl: body.sourceUrl,
            resolutionSourceDate: sourceDate,
            resolverNote: body.resolverNote ?? null,
            resolvedById: adminId,
          },
        });
        await recomputeForecastStatsForQuestion(tx, id);
        await tx.resolutionAuditLog.create({
          data: {
            questionId: id,
            resolverId: adminId,
            outcome: body.resolution,
            previousOutcome: current.resolution ?? null,
            evidence: body.note,
            sourceUrl: body.sourceUrl,
            sourceDate,
            resolverNote: body.resolverNote ?? null,
          },
        });
        await logQuestionEvent(tx, {
          questionId: id,
          type: "RESOLVED",
          actorId: adminId,
          fromStatus: current.status,
          toStatus: "RESOLVED",
          detail: `${body.resolution} · source: ${body.sourceUrl} (${body.sourceDate}) · ${body.note}`,
        });
      });
    } catch (err) {
      if (err instanceof QuestionStateError) return reply.code(400).send({ error: err.message });
      throw err;
    }

    const ttrMinutes = Math.max(0, Math.round((resolvedAt.getTime() - question.closesAt.getTime()) / 60_000));
    await prisma.analyticsEvent
      .createMany({
        data: [
          { name: "resolved", questionId: id, userId: adminId, meta: { category: question.category, flash: Boolean(question.flashMinutes) } },
          {
            name: "question_resolved",
            questionId: id,
            userId: adminId,
            meta: {
              category: question.category,
              hoursToResolve: Number((ttrMinutes / 60).toFixed(2)),
              sensitive: isSensitiveCategory(question.category),
            },
          },
          { name: "time_to_resolve", questionId: id, userId: adminId, meta: { minutes: ttrMinutes, category: question.category, flash: Boolean(question.flashMinutes) } },
        ],
      })
      .catch(() => {});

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

  app.post("/admin/questions/:id/void", guards, async (request, reply) => {
    const { id } = request.params as { id: string };
    const body = voidQuestionSchema.parse(request.body);
    const adminId = request.authUser!.sub;

    const question = await prisma.question.findUnique({ where: { id } });
    if (!question || question.groupId) return reply.code(404).send({ error: "Question not found" });
    if (question.status !== "OPEN" && question.status !== "CLOSED") {
      return reply.code(400).send({ error: "Only open or closed questions can be voided" });
    }

    const resolvedAt = new Date();
    const sourceDate = body.sourceDate ? new Date(body.sourceDate) : null;
    try {
      await prisma.$transaction(async (tx) => {
        await lockQuestionForUpdate(tx, id);
        const current = await tx.question.findUniqueOrThrow({ where: { id } });
        if (current.status !== "OPEN" && current.status !== "CLOSED") {
          throw new QuestionStateError("Only open or closed questions can be voided");
        }

        await tx.question.update({
          where: { id },
          data: {
            status: "VOID",
            resolution: null,
            resolvedAt,
            resolutionNote: body.reason,
            resolutionSourceUrl: body.sourceUrl ?? null,
            resolutionSourceDate: sourceDate,
            resolverNote: body.resolverNote ?? null,
            resolvedById: adminId,
          },
        });
        await tx.resolutionAuditLog.create({
          data: {
            questionId: id,
            resolverId: adminId,
            outcome: "VOID",
            previousOutcome: current.resolution ?? null,
            evidence: body.reason,
            sourceUrl: body.sourceUrl ?? null,
            sourceDate,
            resolverNote: body.resolverNote ?? null,
          },
        });
        await logQuestionEvent(tx, {
          questionId: id,
          type: "RESOLVED",
          actorId: adminId,
          fromStatus: current.status,
          toStatus: "VOID",
          detail: `VOID · ${body.reason}${body.sourceUrl ? ` · source: ${body.sourceUrl}` : ""}`,
        });
      });
    } catch (err) {
      if (err instanceof QuestionStateError) return reply.code(400).send({ error: err.message });
      throw err;
    }

    await prisma.analyticsEvent
      .create({ data: { name: "voided", questionId: id, userId: adminId, meta: { category: question.category } } })
      .catch(() => {});

    await notifyVoided(id, question, body.reason);
    return reply.send({ id, status: "VOID" });
  });

  app.get("/admin/resolutions", guards, async (request) => {
    await closeExpiredQuestions();
    const { category, scope = "all", ageBucket = "all", disputed } = request.query as {
      category?: string;
      scope?: "all" | "flash" | "public" | "league";
      ageBucket?: "all" | "lt1h" | "1to24h" | "1to7d" | "gt7d";
      disputed?: string;
    };

    const now = Date.now();
    const startOfToday = new Date();
    startOfToday.setHours(0, 0, 0, 0);

    const [closedRows, resolvedToday, recentResolved] = await Promise.all([
      prisma.question.findMany({
        where: {
          groupId: null,
          status: disputed === "1" ? "DISPUTED" : { in: ["CLOSED", "DISPUTED"] },
          ...(category ? { category } : {}),
          ...(scope === "flash" ? { flashMinutes: { not: null } } : {}),
          ...(scope === "league" ? { leagueId: { not: null } } : {}),
          ...(scope === "public" ? { leagueId: null, flashMinutes: null } : {}),
        },
        include: {
          league: { select: { id: true, slug: true, shortName: true } },
          _count: { select: { votes: true, disputes: true } },
          author: { select: { _count: { select: { votes: true } } } },
        },
        orderBy: { closesAt: "asc" },
      }),
      prisma.question.count({
        where: { groupId: null, status: { in: ["RESOLVED", "VOID"] }, resolvedAt: { gte: startOfToday } },
      }),
      prisma.question.findMany({
        where: { groupId: null, status: "RESOLVED", resolvedAt: { not: null } },
        select: { closesAt: true, resolvedAt: true },
        orderBy: { resolvedAt: "desc" },
        take: 200,
      }),
    ]);

    const allItems: ResolutionQueueItemDTO[] = closedRows.map((q) => {
      const overdueMinutes = Math.max(0, Math.round((now - q.closesAt.getTime()) / 60_000));
      return {
        id: q.id,
        title: q.title,
        type: q.type,
        optionA: q.optionA,
        optionB: q.optionB,
        category: q.category,
        status: q.status,
        resolutionCriteria: q.resolutionCriteria,
        closesAt: q.closesAt.toISOString(),
        overdueMinutes,
        callsCount: q._count.votes,
        flashMinutes: q.flashMinutes,
        league: q.league,
        audience: q.flashMinutes ? "flash" : q.leagueId ? "league" : "public",
        creatorCallCount: q.author._count.votes,
        disputeCount: q._count.disputes,
        sensitiveCategory: isSensitiveCategory(q.category),
      };
    });

    const filtered = allItems.filter((item) => {
      if (ageBucket === "lt1h") return item.overdueMinutes < 60;
      if (ageBucket === "1to24h") return item.overdueMinutes >= 60 && item.overdueMinutes < 24 * 60;
      if (ageBucket === "1to7d") return item.overdueMinutes >= 24 * 60 && item.overdueMinutes < 7 * 24 * 60;
      if (ageBucket === "gt7d") return item.overdueMinutes >= 7 * 24 * 60;
      return true;
    });

    const ttrs = recentResolved
      .filter((r) => r.resolvedAt)
      .map((r) => Math.max(0, Math.round((r.resolvedAt!.getTime() - r.closesAt.getTime()) / 60_000)))
      .sort((a, b) => a - b);

    const overdueOnly = allItems.filter((i) => i.status === "CLOSED");
    const response: ResolutionQueueResponseDTO = {
      counts: {
        totalOverdue: overdueOnly.length,
        oldestOverdueMinutes: overdueOnly.length > 0 ? overdueOnly[0].overdueMinutes : null,
        resolvedToday,
        medianResolutionMinutes: ttrs.length > 0 ? percentile(ttrs, 50) : null,
      },
      items: filtered,
    };
    return response;
  });

  app.get("/admin/resolutions/audit", guards, async (request) => {
    const { questionId } = request.query as { questionId?: string };
    const rows = await prisma.resolutionAuditLog.findMany({
      where: questionId ? { questionId } : undefined,
      orderBy: { createdAt: "desc" },
      take: 60,
      include: {
        question: { select: { title: true } },
        resolver: { select: { displayName: true } },
      },
    });
    const out: ResolutionAuditLogDTO[] = rows.map((r) => ({
      id: r.id,
      questionId: r.questionId,
      questionTitle: r.question.title,
      resolverId: r.resolverId,
      resolverName: r.resolver.displayName,
      outcome: r.outcome as "YES" | "NO" | "VOID",
      previousOutcome: r.previousOutcome,
      evidence: r.evidence,
      sourceUrl: r.sourceUrl,
      sourceDate: r.sourceDate?.toISOString() ?? null,
      resolverNote: r.resolverNote,
      disputeId: r.disputeId,
      createdAt: r.createdAt.toISOString(),
    }));
    return out;
  });

  app.get("/admin/resolutions/metrics", guards, async () => {
    const rows = await prisma.question.findMany({
      where: { groupId: null, status: "RESOLVED", resolvedAt: { not: null } },
      select: { category: true, flashMinutes: true, closesAt: true, resolvedAt: true },
      orderBy: { resolvedAt: "desc" },
      take: 500,
    });
    const all: number[] = [];
    const byCat = new Map<string, number[]>();
    const flash: number[] = [];
    const standard: number[] = [];
    for (const r of rows) {
      if (!r.resolvedAt) continue;
      const mins = Math.max(0, Math.round((r.resolvedAt.getTime() - r.closesAt.getTime()) / 60_000));
      all.push(mins);
      const list = byCat.get(r.category) ?? [];
      list.push(mins);
      byCat.set(r.category, list);
      if (r.flashMinutes) flash.push(mins);
      else standard.push(mins);
    }
    const metrics: ResolutionMetricsDTO = {
      overall: all.length > 0 ? buildMetricsBucket("Overall", all) : null,
      byCategory: [...byCat.entries()]
        .map(([cat, vals]) => buildMetricsBucket(cat, vals))
        .sort((a, b) => b.count - a.count),
      byFormat: [
        ...(flash.length > 0 ? [buildMetricsBucket("Flash", flash)] : []),
        ...(standard.length > 0 ? [buildMetricsBucket("Standard", standard)] : []),
      ],
    };
    return metrics;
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

  app.get("/admin/reports/grouped", guards, async () => {
    const pending = await prisma.report.findMany({
      where: { status: "PENDING" },
      orderBy: { createdAt: "asc" },
    });

    const groups = new Map<string, typeof pending>();
    for (const r of pending) {
      const key = `${r.targetType}:${r.targetId}`;
      const list = groups.get(key) ?? [];
      list.push(r);
      groups.set(key, list);
    }

    const qIds = pending.filter((r) => r.targetType === "QUESTION").map((r) => r.targetId);
    const cIds = pending.filter((r) => r.targetType === "COMMENT").map((r) => r.targetId);
    const uIds = pending.filter((r) => r.targetType === "USER").map((r) => r.targetId);
    const gIds = pending.filter((r) => r.targetType === "GROUP").map((r) => r.targetId);
    const authorIds = Array.from(new Set(pending.map((r) => r.targetAuthorId).filter((x): x is string => Boolean(x))));

    const [questions, comments, users, groupsDb, openDisputes, authors, priorReportCounts, priorActionCounts] = await Promise.all([
      qIds.length > 0 ? prisma.question.findMany({ where: { id: { in: qIds } }, select: { id: true, title: true, hiddenAt: true, status: true } }) : [],
      cIds.length > 0 ? prisma.comment.findMany({ where: { id: { in: cIds } }, select: { id: true, body: true, hiddenAt: true, deletedAt: true } }) : [],
      uIds.length > 0 ? prisma.user.findMany({ where: { id: { in: uIds } }, select: { id: true, displayName: true, username: true, suspendedUntil: true } }) : [],
      gIds.length > 0 ? prisma.group.findMany({ where: { id: { in: gIds } }, select: { id: true, name: true } }) : [],
      qIds.length > 0 ? prisma.dispute.findMany({ where: { questionId: { in: qIds }, status: "OPEN" }, select: { questionId: true } }) : [],
      authorIds.length > 0
        ? prisma.user.findMany({
            where: { id: { in: authorIds } },
            select: { id: true, displayName: true, createdAt: true, points: true, suspendedUntil: true, _count: { select: { votes: true } } },
          })
        : [],
      authorIds.length > 0
        ? prisma.report.groupBy({ by: ["targetAuthorId"], where: { targetAuthorId: { in: authorIds } }, _count: { _all: true } })
        : [],
      authorIds.length > 0
        ? prisma.moderationAuditLog.groupBy({ by: ["targetAuthorId"], where: { targetAuthorId: { in: authorIds }, action: { not: "DISMISS" } }, _count: { _all: true } })
        : [],
    ]);

    const qById = new Map(questions.map((q) => [q.id, q]));
    const cById = new Map(comments.map((c) => [c.id, c]));
    const uById = new Map(users.map((u) => [u.id, u]));
    const gById = new Map(groupsDb.map((g) => [g.id, g]));
    const disputeSet = new Set(openDisputes.map((d) => d.questionId));
    const authorById = new Map(authors.map((a) => [a.id, a]));
    const priorRepMap = new Map(priorReportCounts.map((r) => [r.targetAuthorId ?? "", r._count._all]));
    const priorActMap = new Map(priorActionCounts.map((r) => [r.targetAuthorId ?? "", r._count._all]));

    const HIGH_REASONS = new Set(["ILLEGAL_CONTENT", "SEXUAL_CONTENT", "HARASSMENT_ABUSE"]);
    const MED_REASONS = new Set(["HATE", "IMPERSONATION", "MISINFORMATION"]);
    const now = Date.now();

    const rows: GroupedReportDTO[] = [];
    for (const list of groups.values()) {
      const first = list[0]!;
      const reasonMix: Record<string, number> = {};
      let severity: "HIGH" | "MEDIUM" | "NORMAL" = "NORMAL";
      const notes: string[] = [];
      for (const r of list) {
        reasonMix[r.reason] = (reasonMix[r.reason] ?? 0) + 1;
        if (HIGH_REASONS.has(r.reason)) severity = "HIGH";
        else if (MED_REASONS.has(r.reason) && severity !== "HIGH") severity = "MEDIUM";
        if (r.note) notes.push(r.note);
      }

      let currentContent: string | null = null;
      let isHidden = false;
      if (first.targetType === "QUESTION") {
        const q = qById.get(first.targetId);
        currentContent = q ? q.title : "(deleted)";
        isHidden = Boolean(q?.hiddenAt);
      } else if (first.targetType === "COMMENT") {
        const c = cById.get(first.targetId);
        currentContent = c && !c.deletedAt ? c.body : "(deleted)";
        isHidden = Boolean(c?.hiddenAt);
      } else if (first.targetType === "USER") {
        const u = uById.get(first.targetId);
        currentContent = u ? `${u.displayName}${u.username ? ` (@${u.username})` : ""}` : "(deleted)";
        isHidden = Boolean(u?.suspendedUntil && u.suspendedUntil.getTime() > now);
      } else if (first.targetType === "GROUP") {
        const g = gById.get(first.targetId);
        currentContent = g ? g.name : "(deleted)";
      }

      const authorObj = first.targetAuthorId ? authorById.get(first.targetAuthorId) : null;
      rows.push({
        targetType: first.targetType,
        targetId: first.targetId,
        targetUrl: first.targetUrl,
        reporterCount: new Set(list.map((r) => r.reporterId)).size,
        reasonMix,
        severity,
        oldestCreatedAt: first.createdAt.toISOString(),
        overdue: now - first.createdAt.getTime() > 24 * 3600_000,
        snapshot: (first.snapshot as Record<string, unknown> | null) ?? null,
        currentContent,
        isHidden,
        hasOpenDispute: first.targetType === "QUESTION" && disputeSet.has(first.targetId),
        notes,
        author: authorObj
          ? {
              id: authorObj.id,
              displayName: authorObj.displayName,
              createdAt: authorObj.createdAt.toISOString(),
              totalCalls: authorObj._count.votes,
              points: authorObj.points,
              priorReports: priorRepMap.get(authorObj.id) ?? 0,
              priorActions: priorActMap.get(authorObj.id) ?? 0,
              suspendedUntil: authorObj.suspendedUntil?.toISOString() ?? null,
            }
          : null,
      });
    }

    const sevWeight = { HIGH: 0, MEDIUM: 1, NORMAL: 2 };
    rows.sort(
      (a, b) =>
        sevWeight[a.severity] - sevWeight[b.severity] ||
        new Date(a.oldestCreatedAt).getTime() - new Date(b.oldestCreatedAt).getTime(),
    );
    return { rows };
  });

  app.post("/admin/reports/group-action", guards, async (request, reply) => {
    const body = moderationGroupActionSchema.parse(request.body);
    const adminId = request.authUser!.sub;
    const now = new Date();

    const pending = await prisma.report.findMany({
      where: { targetType: body.targetType, targetId: body.targetId, status: "PENDING" },
      orderBy: { createdAt: "asc" },
    });

    const targetAuthorId = pending[0]?.targetAuthorId ?? (body.targetType === "USER" ? body.targetId : null);
    const oldest = pending[0]?.createdAt ?? now;
    const hoursToReview = Math.round(((now.getTime() - oldest.getTime()) / 3600_000) * 10) / 10;

    await prisma.$transaction(async (tx) => {
      if (body.action === "HIDE") {
        if (body.targetType === "QUESTION") {
          await tx.question.updateMany({ where: { id: body.targetId }, data: { hiddenAt: now, hiddenReason: body.note ?? body.reasonCode } });
        } else if (body.targetType === "COMMENT") {
          await tx.comment.updateMany({ where: { id: body.targetId }, data: { hiddenAt: now, hiddenReason: body.note ?? body.reasonCode } });
        }
      } else if (body.action === "DELETE") {
        if (body.targetType === "QUESTION") {
          await tx.question.updateMany({ where: { id: body.targetId }, data: { status: "WITHDRAWN", hiddenAt: now, hiddenReason: body.note ?? body.reasonCode } });
        } else if (body.targetType === "COMMENT") {
          await tx.comment.updateMany({ where: { id: body.targetId }, data: { deletedAt: now, hiddenAt: now } });
        }
      } else if (body.action === "RESTORE") {
        if (body.targetType === "QUESTION") {
          await tx.question.updateMany({ where: { id: body.targetId }, data: { hiddenAt: null, hiddenReason: null } });
        } else if (body.targetType === "COMMENT") {
          await tx.comment.updateMany({ where: { id: body.targetId }, data: { hiddenAt: null, hiddenReason: null, deletedAt: null } });
        } else if (targetAuthorId) {
          await tx.user.updateMany({ where: { id: targetAuthorId }, data: { suspendedUntil: null, suspendedReason: null } });
        }
      } else if ((body.action === "SUSPEND_7D" || body.action === "SUSPEND_PERMANENT") && targetAuthorId) {
        const until = body.action === "SUSPEND_7D" ? new Date(now.getTime() + 7 * 86_400_000) : new Date("2099-12-31T23:59:59.000Z");
        await tx.user.update({
          where: { id: targetAuthorId },
          data: { suspendedUntil: until, suspendedReason: body.note ?? body.reasonCode },
        });
        // Hide suspended user's open questions (calls frozen, voided only by explicit moderator decision).
        await tx.question.updateMany({
          where: { authorId: targetAuthorId, status: "OPEN", hiddenAt: null },
          data: { hiddenAt: now, hiddenReason: "Author suspended" },
        });
      }

      if (pending.length > 0) {
        await tx.report.updateMany({
          where: { id: { in: pending.map((p) => p.id) } },
          data: {
            status: body.action === "DISMISS" ? "DISMISSED" : "ACTIONED",
            actionTaken: body.action,
            actionNote: body.note ?? null,
            reviewedById: adminId,
            reviewedAt: now,
          },
        });
      }

      await tx.moderationAuditLog.create({
        data: {
          adminId,
          targetType: body.targetType,
          targetId: body.targetId,
          targetAuthorId,
          action: body.action,
          reasonCode: body.reasonCode,
          note: body.note ?? null,
        },
      });
    });

    // Notify author (system notification with appeal path) for enforcement actions.
    if (targetAuthorId && body.action !== "DISMISS") {
      const actionDesc =
        body.action === "RESTORE"
          ? "Content or account access has been restored after moderator review."
          : body.action === "WARN"
            ? `Moderator warning (${body.reasonCode}). Please review Mitro's community rules.`
            : body.action === "SUSPEND_7D"
              ? `Your account has been suspended for 7 days (${body.reasonCode}). You may submit an appeal.`
              : body.action === "SUSPEND_PERMANENT"
                ? `Your account has been suspended (${body.reasonCode}). You may submit an appeal.`
                : `Your content was moderated (${body.action.toLowerCase()} · ${body.reasonCode}). You may submit an appeal.`;
      await prisma.notification
        .create({
          data: {
            userId: targetAuthorId,
            type: "SYSTEM_NOTICE",
            title: body.action === "RESTORE" ? "Moderation review update" : "Moderation notice",
            message: actionDesc,
            deepLink: "/rules#appeal",
          },
        })
        .catch(() => {});
    }

    // Notify reporters with privacy-safe outcome category only (never naming actions against another user).
    const reporterIds = Array.from(new Set(pending.map((p) => p.reporterId)));
    if (reporterIds.length > 0) {
      const outcomeMsg =
        body.action === "DISMISS" || body.action === "RESTORE"
          ? "Your report was reviewed — the reported content was kept."
          : "Your report was reviewed — action was taken under our community rules.";
      await prisma.notification
        .createMany({
          data: reporterIds.map((uid) => ({
            userId: uid,
            type: "SYSTEM_NOTICE",
            title: "Report reviewed",
            message: outcomeMsg,
            deepLink: "/notifications",
          })),
        })
        .catch(() => {});
    }

    await prisma.analyticsEvent
      .create({
        data: {
          name: "report_reviewed",
          questionId: body.targetType === "QUESTION" ? body.targetId : null,
          meta: { action: body.action, hoursToReview, count: pending.length },
        },
      })
      .catch(() => {});

    return reply.send({ ok: true, reviewedCount: pending.length, action: body.action });
  });

  app.get("/admin/moderation/audit", guards, async () => {
    const logs = await prisma.moderationAuditLog.findMany({
      orderBy: { createdAt: "desc" },
      take: 60,
      include: { admin: { select: { displayName: true } } },
    });
    const rows: ModerationAuditDTO[] = logs.map((l) => ({
      id: l.id,
      adminName: l.admin.displayName,
      targetType: l.targetType,
      targetId: l.targetId,
      targetAuthorId: l.targetAuthorId,
      action: l.action,
      reasonCode: l.reasonCode,
      note: l.note,
      createdAt: l.createdAt.toISOString(),
    }));
    return { rows };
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

    const totalsByStatus = { PENDING: 0, OPEN: 0, REJECTED: 0, CLOSED: 0, RESOLVED: 0, DISPUTED: 0, WITHDRAWN: 0, VOID: 0 };
    for (const row of statusCounts) totalsByStatus[row.status] = row._count._all;

    const approvedTotal = totalsByStatus.OPEN + totalsByStatus.CLOSED + totalsByStatus.RESOLVED;
    const decidedTotal = approvedTotal + totalsByStatus.REJECTED;
    const approvalRate = decidedTotal === 0 ? 0 : (approvedTotal / decidedTotal) * 100;

    const categoryBreakdown = categoryCounts.map((c) => ({ category: c.category, count: c._count._all }));

    const [openQuestions, overdueQuestions] = await Promise.all([
      prisma.question.findMany({ where: { status: "OPEN", groupId: null, hiddenAt: null }, include: { author: true, league: questionLeagueSelect }, take: 200 }),
      prisma.question.findMany({
        where: { status: { in: ["OPEN", "CLOSED"] }, closesAt: { lt: new Date() }, groupId: null, hiddenAt: null },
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
      .filter((q) => q.aggregate.totalVotes >= 3 && q.aggregate.yesWeightedPct >= 40 && q.aggregate.yesWeightedPct <= 60)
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

  app.get("/admin/analytics/founder", guards, async (request) => {
    await closeExpiredQuestions();
    const rawWindow = (request.query as { window?: string }).window;
    const window: FounderWindow =
      rawWindow === "today" || rawWindow === "28d" || rawWindow === "90d" || rawWindow === "all" ? rawWindow : "7d";
    const now = new Date();
    const windowDays = window === "today" ? 1 : window === "28d" ? 28 : window === "90d" ? 90 : window === "all" ? null : 7;
    const since =
      window === "today"
        ? new Date(now.getFullYear(), now.getMonth(), now.getDate())
        : window === "all"
          ? new Date(0)
          : new Date(now.getTime() - windowDays! * 86_400_000);
    const prevSince = windowDays ? new Date(since.getTime() - windowDays * 86_400_000) : null;
    const dayAgo = new Date(now.getTime() - 86_400_000);
    const weekAgo = new Date(now.getTime() - 7 * 86_400_000);
    const trendDays = window === "90d" ? 90 : window === "28d" || window === "all" ? 28 : 7;
    const trendSince = new Date(now.getTime() - trendDays * 86_400_000);

    const pct = (num: number, den: number): number | null => (den > 0 ? Math.round((num / den) * 1000) / 10 : null);
    const toDayKey = (d: Date) => d.toISOString().slice(0, 10);

    const [
      signups,
      callsInWindow,
      flashCalls,
      questionsCreated,
      resolvedRows,
      overdueRows,
      dauVotes,
      wauVotes,
      eventCounts,
      categoryVotes,
      reportsSubmitted,
      reportsReviewed,
      disputesOpened,
      recentUsers,
      qualityAgg,
      qualityDistRows,
      landingDistinctAnons,
      prevStats,
      trendSignups,
      trendVotes,
      trendShares,
      trendJoins,
      totalCircles,
      circlesCreatedInWindow,
      totalCircleMembers,
      totalCircleQuestions,
      activeCircleGroups,
    ] = await Promise.all([
      prisma.user.findMany({
        where: { createdAt: { gte: since } },
        select: { id: true, createdAt: true, interests: true },
      }),
      prisma.vote.count({ where: { createdAt: { gte: since } } }),
      prisma.vote.count({ where: { createdAt: { gte: since }, question: { flashMinutes: { not: null } } } }),
      prisma.question.count({ where: { createdAt: { gte: since }, groupId: null } }),
      prisma.question.findMany({
        where: { groupId: null, status: "RESOLVED", resolvedAt: { gte: since } },
        select: { closesAt: true, resolvedAt: true },
      }),
      prisma.question.findMany({
        where: { groupId: null, status: "CLOSED" },
        select: { closesAt: true },
      }),
      prisma.vote.findMany({ where: { createdAt: { gte: dayAgo } }, distinct: ["userId"], select: { userId: true } }),
      prisma.vote.findMany({ where: { createdAt: { gte: weekAgo } }, distinct: ["userId"], select: { userId: true } }),
      prisma.analyticsEvent.groupBy({
        by: ["name"],
        where: { createdAt: { gte: since } },
        _count: { _all: true },
      }),
      prisma.vote.findMany({
        where: { createdAt: { gte: since }, question: { groupId: null } },
        select: { question: { select: { category: true } } },
        take: 5000,
      }),
      prisma.report.count({ where: { createdAt: { gte: since } } }),
      prisma.report.count({ where: { reviewedAt: { gte: since } } }),
      prisma.dispute.count({ where: { createdAt: { gte: since } } }),
      prisma.user.findMany({
        where: { createdAt: { gte: new Date(now.getTime() - 42 * 86_400_000) } },
        select: { id: true, createdAt: true },
      }),
      prisma.questionRating.aggregate({
        where: { question: { groupId: null } },
        _avg: { rating: true },
        _count: { _all: true },
      }),
      prisma.questionRating.groupBy({
        by: ["rating"],
        where: { question: { groupId: null } },
        _count: { _all: true },
      }),
      prisma.analyticsEvent.findMany({
        where: {
          createdAt: { gte: since },
          name: { in: ["landing_view", "share_landing_view", "invite_landing_view", "detail_view"] },
          anonId: { not: null },
        },
        distinct: ["anonId"],
        select: { anonId: true },
      }),
      prevSince
        ? Promise.all([
            prisma.user.count({ where: { createdAt: { gte: prevSince, lt: since } } }),
            prisma.vote.count({ where: { createdAt: { gte: prevSince, lt: since } } }),
            prisma.question.count({ where: { groupId: null, status: "RESOLVED", resolvedAt: { gte: prevSince, lt: since } } }),
            prisma.analyticsEvent.count({
              where: {
                createdAt: { gte: prevSince, lt: since },
                name: { in: ["share_click", "league_share_click", "flash_share_click"] },
              },
            }),
          ])
        : Promise.resolve(null),
      prisma.user.findMany({ where: { createdAt: { gte: trendSince } }, select: { createdAt: true } }),
      prisma.vote.findMany({ where: { createdAt: { gte: trendSince } }, select: { userId: true, createdAt: true }, take: 10000 }),
      prisma.analyticsEvent.findMany({
        where: {
          createdAt: { gte: trendSince },
          name: { in: ["share_click", "league_share_click", "flash_share_click", "invite_sent", "circle_invited"] },
        },
        select: { createdAt: true },
        take: 10000,
      }),
      prisma.groupMember.findMany({ where: { joinedAt: { gte: trendSince } }, select: { joinedAt: true }, take: 10000 }),
      prisma.group.count(),
      prisma.group.count({ where: { createdAt: { gte: since } } }),
      prisma.groupMember.count(),
      prisma.question.count({ where: { groupId: { not: null } } }),
      prisma.question.findMany({
        where: { groupId: { not: null }, createdAt: { gte: new Date(now.getTime() - 28 * 86_400_000) } },
        distinct: ["groupId"],
        select: { groupId: true },
      }),
    ]);

    const overdueBacklog = overdueRows.length;
    const overdueBucketsMap: Record<"<24h" | "1-3d" | "3-7d" | ">7d", number> = {
      "<24h": 0,
      "1-3d": 0,
      "3-7d": 0,
      ">7d": 0,
    };
    for (const r of overdueRows) {
      const hours = Math.max(0, (now.getTime() - r.closesAt.getTime()) / 3_600_000);
      if (hours < 24) overdueBucketsMap["<24h"]++;
      else if (hours < 72) overdueBucketsMap["1-3d"]++;
      else if (hours < 168) overdueBucketsMap["3-7d"]++;
      else overdueBucketsMap[">7d"]++;
    }
    const overdueBuckets = (["<24h", "1-3d", "3-7d", ">7d"] as const).map((bucket) => ({
      bucket,
      count: overdueBucketsMap[bucket],
    }));

    const qualityMap = new Map(qualityDistRows.map((r) => [r.rating, r._count._all]));
    const qualityDistribution = [1, 2, 3, 4, 5].map((stars) => ({ stars, count: qualityMap.get(stars) ?? 0 }));

    // Build daily growth trend across trendDays
    const dailyMap = new Map<string, { signups: number; firstCalls: number; calls: number; shares: number; circleJoins: number }>();
    for (let i = trendDays - 1; i >= 0; i--) {
      const d = new Date(now.getTime() - i * 86_400_000);
      dailyMap.set(toDayKey(d), { signups: 0, firstCalls: 0, calls: 0, shares: 0, circleJoins: 0 });
    }
    for (const u of trendSignups) {
      const slot = dailyMap.get(toDayKey(u.createdAt));
      if (slot) slot.signups++;
    }
    const seenFirstVote = new Set<string>();
    const sortedTrendVotes = [...trendVotes].sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
    for (const v of sortedTrendVotes) {
      const slot = dailyMap.get(toDayKey(v.createdAt));
      if (slot) {
        slot.calls++;
        if (!seenFirstVote.has(v.userId)) {
          seenFirstVote.add(v.userId);
          slot.firstCalls++;
        }
      }
    }
    for (const s of trendShares) {
      const slot = dailyMap.get(toDayKey(s.createdAt));
      if (slot) slot.shares++;
    }
    for (const j of trendJoins) {
      const slot = dailyMap.get(toDayKey(j.joinedAt));
      if (slot) slot.circleJoins++;
    }
    const dailyTrend = [...dailyMap.entries()].map(([date, vals]) => ({ date: date.slice(5), ...vals }));

    const evMap = new Map(eventCounts.map((e) => [e.name, e._count._all]));
    const ev = (name: string) => evMap.get(name) ?? 0;

    // Strictly sequential user-cohort funnel anchored on `signups` in this window.
    const signupIds = signups.map((u) => u.id);
    const [firstVotesByUser, cohortVotesAll, cohortCircles, cohortShareEvents, cohortInterestEvents] =
      signupIds.length > 0
        ? await Promise.all([
            prisma.vote.groupBy({
              by: ["userId"],
              where: { userId: { in: signupIds } },
              _min: { createdAt: true },
            }),
            prisma.vote.findMany({
              where: { userId: { in: signupIds } },
              select: { userId: true, createdAt: true },
            }),
            prisma.groupMember.findMany({
              where: { userId: { in: signupIds } },
              distinct: ["userId"],
              select: { userId: true },
            }),
            prisma.analyticsEvent.findMany({
              where: {
                userId: { in: signupIds },
                name: { in: ["share_click", "league_share_click", "flash_share_click", "circle_invited", "invite_sent"] },
              },
              distinct: ["userId"],
              select: { userId: true },
            }),
            prisma.analyticsEvent.findMany({
              where: { userId: { in: signupIds }, name: "interests_selected" },
              distinct: ["userId"],
              select: { userId: true },
            }),
          ])
        : [[], [], [], [], []];

    const createdById = new Map(signups.map((u) => [u.id, u.createdAt.getTime()]));
    const interestEventIds = new Set(cohortInterestEvents.map((e) => e.userId).filter((x): x is string => Boolean(x)));
    const interestsSet = new Set(
      signups.filter((u) => u.interests.length > 0 || interestEventIds.has(u.id)).map((u) => u.id),
    );
    const firstCallSet = new Set<string>();
    let activatedUnder60s = 0;
    for (const fv of firstVotesByUser) {
      if (!fv._min.createdAt) continue;
      firstCallSet.add(fv.userId);
      const signupMs = createdById.get(fv.userId);
      if (signupMs !== undefined && fv._min.createdAt.getTime() - signupMs <= 60_000) {
        activatedUnder60s++;
      }
    }
    const activatedEver = firstCallSet.size;
    // Sequential subsets so every step is strictly <= previous step (0-100% conversion).
    const seqInterests = interestsSet;
    const seqFirstCall = new Set([...firstCallSet].filter((id) => seqInterests.has(id)));
    const circleRaw = new Set(cohortCircles.map((m) => m.userId));
    const seqCircle = new Set([...seqFirstCall].filter((id) => circleRaw.has(id)));
    const shareRaw = new Set(cohortShareEvents.map((e) => e.userId).filter((x): x is string => Boolean(x)));
    const seqShare = new Set([...seqCircle].filter((id) => shareRaw.has(id)));
    const cohortVotesMap = new Map<string, number[]>();
    for (const v of cohortVotesAll) {
      const arr = cohortVotesMap.get(v.userId) ?? [];
      arr.push(v.createdAt.getTime());
      cohortVotesMap.set(v.userId, arr);
    }
    const seqReturn = new Set(
      [...seqShare].filter((id) => {
        const t0 = createdById.get(id) ?? 0;
        return (cohortVotesMap.get(id) ?? []).some((ts) => ts >= t0 + 86_400_000);
      }),
    );

    // D1 and D7 retention cohorts (with explicit maturity dates & immature user counts).
    const d1Cutoff = now.getTime() - 2 * 86_400_000;
    const d7Cutoff = now.getTime() - 8 * 86_400_000;
    const fmtCohortDate = (ms: number) =>
      new Date(ms).toLocaleDateString("en-IN", { day: "numeric", month: "short" });
    const d1CohortLabel = `Signed up ≤ ${fmtCohortDate(d1Cutoff)} (≥48h old)`;
    const d7CohortLabel = `Signed up ≤ ${fmtCohortDate(d7Cutoff)} (≥8d old)`;
    const d1EligibleUsers = recentUsers.filter((u) => u.createdAt.getTime() <= d1Cutoff);
    const d7EligibleUsers = recentUsers.filter((u) => u.createdAt.getTime() <= d7Cutoff);
    const d1ImmatureCount = recentUsers.length - d1EligibleUsers.length;
    const d7ImmatureCount = recentUsers.length - d7EligibleUsers.length;
    const cohortIds = [...new Set([...d1EligibleUsers.map((u) => u.id), ...d7EligibleUsers.map((u) => u.id)])];
    const cohortVotes =
      cohortIds.length > 0
        ? await prisma.vote.findMany({
            where: { userId: { in: cohortIds } },
            select: { userId: true, createdAt: true },
          })
        : [];
    const votesByUser = new Map<string, number[]>();
    for (const v of cohortVotes) {
      const arr = votesByUser.get(v.userId) ?? [];
      arr.push(v.createdAt.getTime());
      votesByUser.set(v.userId, arr);
    }
    const d1Returned = d1EligibleUsers.filter((u) => {
      const t0 = u.createdAt.getTime();
      return (votesByUser.get(u.id) ?? []).some((ts) => ts >= t0 + 86_400_000 && ts < t0 + 2 * 86_400_000);
    }).length;
    const d7Returned = d7EligibleUsers.filter((u) => {
      const t0 = u.createdAt.getTime();
      return (votesByUser.get(u.id) ?? []).some((ts) => ts >= t0 + 6 * 86_400_000 && ts < t0 + 8 * 86_400_000);
    }).length;

    const ttrMins = resolvedRows
      .filter((r) => r.resolvedAt)
      .map((r) => Math.max(0, Math.round(((r.resolvedAt!.getTime() - r.closesAt.getTime()) / 60_000) * 10) / 10))
      .sort((a, b) => a - b);
    const medianMinutesToResolve =
      ttrMins.length > 0 ? ttrMins[Math.min(ttrMins.length - 1, Math.max(0, Math.ceil(0.5 * ttrMins.length) - 1))] : null;
    const medianHoursToResolve = medianMinutesToResolve !== null ? Math.round((medianMinutesToResolve / 60) * 10) / 10 : null;

    const catCounts = new Map<string, number>();
    for (const v of categoryVotes) {
      const c = v.question.category;
      catCounts.set(c, (catCounts.get(c) ?? 0) + 1);
    }
    const topCategories = [...catCounts.entries()]
      .map(([category, calls]) => ({ category, calls }))
      .sort((a, b) => b.calls - a.calls)
      .slice(0, 8);

    const shareClicks = ev("share_click") + ev("league_share_click") + ev("flash_share_click");
    const shareLandings = ev("share_landing_view");
    const inviteLandings = ev("invite_landing_view");
    const inviteJoins = ev("invite_join_after_login") + ev("circle_joined");
    const signupsFromShareOrInvite = ev("signup_after_league") + ev("invite_join_after_login");
    const viralCoeffEstimate =
      signups.length > 0 ? Math.round((signupsFromShareOrInvite / signups.length) * 100) / 100 : null;

    const flashViews = ev("flash_view");
    const flashCallEvents = ev("flash_call_cast");
    const flashViewToCallPct = pct(flashCallEvents, flashViews);

    const activeUsersWindow = window === "today" ? dauVotes.length : wauVotes.length;
    const callsPerActiveUser =
      activeUsersWindow > 0 ? Math.round((callsInWindow / activeUsersWindow) * 10) / 10 : null;

    // Sequential user-cohort funnel anchored honestly at Signup (DB users) — never clamped to Landing.
    const trackedVisitors = landingDistinctAnons.length;
    const rawFunnel: { step: string; count: number; note: string }[] = [
      { step: "Signup (DB users)", count: signups.length, note: "Accounts created in window (cohort base)" },
      { step: "Interests picked", count: seqInterests.size, note: "Signup cohort with ≥1 interest" },
      { step: "First call", count: seqFirstCall.size, note: "Interests cohort with ≥1 vote" },
      { step: "Circle", count: seqCircle.size, note: "First-call cohort in ≥1 circle" },
      { step: "Share", count: seqShare.size, note: "Circle cohort who shared/invited" },
      { step: "Return (D1+)", count: seqReturn.size, note: "Share cohort returning ≥24h later" },
    ];
    const topCount = rawFunnel[0].count;
    const funnel: FounderFunnelStepDTO[] = rawFunnel.map((row, idx) => ({
      step: row.step,
      count: row.count,
      note: row.note,
      pctOfTop: idx === 0 ? (row.count > 0 ? 100 : null) : pct(row.count, topCount),
      pctOfPrev: idx === 0 ? (row.count > 0 ? 100 : null) : pct(row.count, rawFunnel[idx - 1].count),
    }));

    // Weekly retention heatmap (D1 / D3 / D7 / D14 / D28) — immature cells explicitly marked mature:false, never 0%.
    const HEATMAP_DAYS: { day: "D1" | "D3" | "D7" | "D14" | "D28"; offsetDays: number }[] = [
      { day: "D1", offsetDays: 1 },
      { day: "D3", offsetDays: 3 },
      { day: "D7", offsetDays: 7 },
      { day: "D14", offsetDays: 14 },
      { day: "D28", offsetDays: 28 },
    ];
    const allRecentIds = recentUsers.map((u) => u.id);
    const allRecentVotes =
      allRecentIds.length > 0
        ? await prisma.vote.findMany({ where: { userId: { in: allRecentIds } }, select: { userId: true, createdAt: true } })
        : [];
    const allVotesByUser = new Map<string, number[]>();
    for (const v of allRecentVotes) {
      const arr = allVotesByUser.get(v.userId) ?? [];
      arr.push(v.createdAt.getTime());
      allVotesByUser.set(v.userId, arr);
    }
    const weekBuckets = new Map<string, { startMs: number; users: { id: string; createdAt: Date }[] }>();
    for (const u of recentUsers) {
      const d = new Date(u.createdAt);
      const dayOfWeek = (d.getUTCDay() + 6) % 7; // Monday = 0
      const monday = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - dayOfWeek));
      const key = monday.toISOString().slice(0, 10);
      const bucket = weekBuckets.get(key) ?? { startMs: monday.getTime(), users: [] };
      bucket.users.push(u);
      weekBuckets.set(key, bucket);
    }
    const retentionHeatmap = [...weekBuckets.entries()]
      .sort((a, b) => b[1].startMs - a[1].startMs)
      .slice(0, 6)
      .map(([, bucket]) => ({
        cohortLabel: `Wk of ${fmtCohortDate(bucket.startMs)}`,
        cohortSize: bucket.users.length,
        cells: HEATMAP_DAYS.map(({ day, offsetDays }) => {
          const cutoffMs = now.getTime() - (offsetDays + 1) * 86_400_000;
          const eligibleUsers = bucket.users.filter((u) => u.createdAt.getTime() <= cutoffMs);
          if (eligibleUsers.length === 0) {
            return { day, mature: false, returned: 0, eligible: 0, pct: null };
          }
          const returned = eligibleUsers.filter((u) => {
            const t0 = u.createdAt.getTime();
            const winStart = t0 + offsetDays * 86_400_000;
            const winEnd = t0 + (offsetDays + 2) * 86_400_000;
            return (allVotesByUser.get(u.id) ?? []).some((ts) => ts >= winStart && ts < winEnd);
          }).length;
          return { day, mature: true, returned, eligible: eligibleUsers.length, pct: pct(returned, eligibleUsers.length) };
        }),
      }));

    const previousPeriod = prevStats
      ? { signups: prevStats[0], callsMade: prevStats[1], questionsResolved: prevStats[2], shareClicks: prevStats[3] }
      : null;

    const flashFunnel = [
      { step: "Flash views", count: flashViews },
      { step: "Flash calls", count: flashCallEvents },
      { step: "Reveal opens", count: ev("reveal_open") + ev("result_view") },
    ];

    const circlesHealth = {
      totalCircles,
      activeCircles: activeCircleGroups.length,
      activeCirclesPct: pct(activeCircleGroups.length, totalCircles),
      avgMembersPerCircle: totalCircles > 0 ? Math.round((totalCircleMembers / totalCircles) * 10) / 10 : null,
      questionsPerCircle: totalCircles > 0 ? Math.round((totalCircleQuestions / totalCircles) * 10) / 10 : null,
      circlesCreatedInWindow,
    };

    const out: FounderDashboardDTO = {
      window,
      generatedAt: now.toISOString(),
      previousPeriod,
      kpis: {
        signups: signups.length,
        activatedEver,
        activatedUnder60s,
        activationRatePct: pct(activatedEver, signups.length),
        activationUnder60sPct: pct(activatedUnder60s, signups.length),
        starterCallsMade: ev("starter_call_made"),
        dau: dauVotes.length,
        wau: wauVotes.length,
        callsMade: callsInWindow,
        callsPerActiveUser,
        questionsCreated,
        questionsResolved: resolvedRows.length,
        medianMinutesToResolve,
        medianHoursToResolve,
        overdueBacklog,
        flashViews,
        flashCalls,
        flashCallEvents,
        flashViewToCallPct,
        flashSharePct: pct(flashCalls, callsInWindow),
        trackedVisitors,
        avgQuestionQuality: qualityAgg._avg.rating ? Math.round(qualityAgg._avg.rating * 100) / 100 : null,
        ratedQuestionCount: qualityAgg._count._all,
      },
      viral: {
        shareClicks,
        shareLandings,
        inviteLandings,
        inviteJoins,
        signupsFromShareOrInvite,
        viralCoeffEstimate,
      },
      funnel,
      dailyTrend,
      retention: {
        d1Eligible: d1EligibleUsers.length,
        d1Returned,
        d1Pct: pct(d1Returned, d1EligibleUsers.length),
        d1CohortLabel,
        d1ImmatureCount,
        d7Eligible: d7EligibleUsers.length,
        d7Returned,
        d7Pct: pct(d7Returned, d7EligibleUsers.length),
        d7CohortLabel,
        d7ImmatureCount,
      },
      retentionHeatmap,
      overdueBuckets,
      qualityDistribution,
      flashFunnel,
      circlesHealth,
      topCategories,
      trustOps: {
        reportsSubmitted,
        reportsReviewed,
        autoHides: ev("auto_hide_triggered"),
        disputesOpened,
        overdueBacklog,
      },
    };
    return out;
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
