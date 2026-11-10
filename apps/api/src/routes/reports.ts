import type { FastifyInstance } from "fastify";
import { createReportSchema } from "@predictor/shared";
import { prisma } from "../lib/prisma.js";

export async function reportRoutes(app: FastifyInstance): Promise<void> {
  app.post("/reports", { preHandler: app.authenticate }, async (request, reply) => {
    const body = createReportSchema.parse(request.body);
    const reporterId = request.authUser!.sub;

    if (body.targetType === "QUESTION") {
      const question = await prisma.question.findUnique({ where: { id: body.targetId } });
      if (!question) return reply.code(404).send({ error: "Question not found" });
    } else {
      const comment = await prisma.comment.findUnique({ where: { id: body.targetId } });
      if (!comment || comment.deletedAt) return reply.code(404).send({ error: "Comment not found" });
    }

    const report = await prisma.report.create({
      data: { targetType: body.targetType, targetId: body.targetId, reporterId, reason: body.reason },
    });
    return reply.code(201).send({ id: report.id, status: report.status });
  });
}
