import type { FastifyInstance } from "fastify";
import { createReportSchema } from "@predictor/shared";
import { prisma } from "../lib/prisma.js";

export async function reportRoutes(app: FastifyInstance): Promise<void> {
  app.post("/reports", { preHandler: app.authenticate }, async (request, reply) => {
    const body = createReportSchema.parse(request.body);
    const reporterId = request.authUser!.sub;

    // Private groups police themselves (the owner can remove members or
    // delete the group) — their content never goes to platform moderation.
    const groupContentError = { error: "Private group content is handled within the group, not by platform moderators" };
    if (body.targetType === "QUESTION") {
      const question = await prisma.question.findUnique({ where: { id: body.targetId } });
      if (!question) return reply.code(404).send({ error: "Question not found" });
      if (question.groupId) return reply.code(400).send(groupContentError);
    } else {
      const comment = await prisma.comment.findUnique({
        where: { id: body.targetId },
        include: { question: { select: { groupId: true } } },
      });
      if (!comment || comment.deletedAt) return reply.code(404).send({ error: "Comment not found" });
      if (comment.question.groupId) return reply.code(400).send(groupContentError);
    }

    const report = await prisma.report.create({
      data: { targetType: body.targetType, targetId: body.targetId, reporterId, reason: body.reason },
    });
    return reply.code(201).send({ id: report.id, status: report.status });
  });
}
