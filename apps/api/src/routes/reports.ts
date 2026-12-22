import type { FastifyInstance } from "fastify";
import { createReportSchema } from "@mitro/shared";
import { prisma } from "../lib/prisma.js";
import { checkAutoHide } from "../lib/safety.js";

const DAY_MS = 24 * 60 * 60 * 1000;
const NEW_ACCOUNT_DAYS = 7;
const NEW_ACCOUNT_DAILY_LIMIT = 3;
const STANDARD_DAILY_LIMIT = 10;

export async function reportRoutes(app: FastifyInstance): Promise<void> {
  app.post("/reports", { preHandler: app.authenticate }, async (request, reply) => {
    const body = createReportSchema.parse(request.body);
    const reporterId = request.authUser!.sub;

    // Rate limit reports per user per 24h (stricter for new accounts < 7 days old).
    const reporter = await prisma.user.findUnique({ where: { id: reporterId }, select: { createdAt: true } });
    const isNewAccount = reporter ? Date.now() - reporter.createdAt.getTime() < NEW_ACCOUNT_DAYS * DAY_MS : true;
    const dailyLimit = isNewAccount ? NEW_ACCOUNT_DAILY_LIMIT : STANDARD_DAILY_LIMIT;
    const recentCount = await prisma.report.count({
      where: { reporterId, createdAt: { gte: new Date(Date.now() - DAY_MS) } },
    });
    if (recentCount >= dailyLimit) {
      return reply.code(429).send({ error: "You have reached your daily report limit. Please try again tomorrow." });
    }

    // Build an immutable server-side snapshot + verify target exists & permissions.
    let targetAuthorId: string | null = null;
    let targetUrl = body.targetUrl ?? null;
    let snapshot: Record<string, unknown> = { capturedAt: new Date().toISOString() };

    if (body.targetType === "QUESTION") {
      const q = await prisma.question.findUnique({
        where: { id: body.targetId },
        select: { id: true, title: true, description: true, category: true, status: true, authorId: true, groupId: true },
      });
      if (!q) return reply.code(404).send({ error: "Question not found" });
      if (q.groupId) {
        const mem = await prisma.groupMember.findUnique({ where: { groupId_userId: { groupId: q.groupId, userId: reporterId } } });
        if (!mem) return reply.code(404).send({ error: "Question not found" });
      }
      targetAuthorId = q.authorId;
      targetUrl = targetUrl ?? `/questions/${q.id}`;
      snapshot = { ...snapshot, title: q.title, description: q.description, category: q.category, status: q.status, isCircle: Boolean(q.groupId) };
    } else if (body.targetType === "COMMENT") {
      const c = await prisma.comment.findUnique({
        where: { id: body.targetId },
        include: { question: { select: { id: true, title: true, groupId: true } } },
      });
      if (!c || c.deletedAt) return reply.code(404).send({ error: "Comment not found" });
      if (c.question.groupId) {
        const mem = await prisma.groupMember.findUnique({
          where: { groupId_userId: { groupId: c.question.groupId, userId: reporterId } },
        });
        if (!mem) return reply.code(404).send({ error: "Comment not found" });
      }
      targetAuthorId = c.userId;
      targetUrl = targetUrl ?? `/questions/${c.questionId}#discussion`;
      snapshot = { ...snapshot, body: c.body, questionId: c.questionId, questionTitle: c.question.title };
    } else if (body.targetType === "USER") {
      if (body.targetId === reporterId) return reply.code(400).send({ error: "You cannot report yourself" });
      const u = await prisma.user.findUnique({
        where: { id: body.targetId },
        select: { id: true, displayName: true, username: true, profileVisibility: true },
      });
      if (!u) return reply.code(404).send({ error: "User not found" });
      targetAuthorId = u.id;
      targetUrl = targetUrl ?? `/u/${u.username ?? u.id}`;
      snapshot = { ...snapshot, displayName: u.displayName, username: u.username, visibility: u.profileVisibility };
    } else if (body.targetType === "GROUP") {
      const g = await prisma.group.findUnique({
        where: { id: body.targetId },
        select: { id: true, name: true, members: { where: { role: "OWNER" }, select: { userId: true }, take: 1 } },
      });
      if (!g) return reply.code(404).send({ error: "Circle not found" });
      const mem = await prisma.groupMember.findUnique({ where: { groupId_userId: { groupId: g.id, userId: reporterId } } });
      if (!mem) return reply.code(404).send({ error: "Circle not found" });
      targetAuthorId = g.members[0]?.userId ?? null;
      targetUrl = targetUrl ?? `/groups/${g.id}`;
      snapshot = { ...snapshot, name: g.name };
    }

    // Dedupe: same reporter + same target = one open report (allow updating note).
    const existing = await prisma.report.findFirst({
      where: { reporterId, targetType: body.targetType, targetId: body.targetId, status: "PENDING" },
    });

    if (existing) {
      const updated = await prisma.report.update({
        where: { id: existing.id },
        data: {
          reason: body.reason,
          ...(body.note ? { note: body.note } : {}),
        },
      });
      return reply.code(200).send({
        id: updated.id,
        status: updated.status,
        deduped: true,
        message: "Thanks — our moderator will review. You won't be named.",
      });
    }

    const report = await prisma.report.create({
      data: {
        targetType: body.targetType,
        targetId: body.targetId,
        targetAuthorId,
        reporterId,
        reason: body.reason,
        note: body.note ?? null,
        snapshot: snapshot as object,
        targetUrl,
      },
    });

    // Analytics without reporter identity.
    await prisma.analyticsEvent
      .create({
        data: {
          name: "report_submitted",
          questionId: body.targetType === "QUESTION" ? body.targetId : null,
          meta: { targetType: body.targetType, reason: body.reason },
        },
      })
      .catch(() => {});

    const autoHidden = await checkAutoHide(body.targetType, body.targetId);

    return reply.code(201).send({
      id: report.id,
      status: report.status,
      deduped: false,
      autoHidden,
      message: "Thanks — our moderator will review. You won't be named.",
    });
  });
}
