import type { FastifyInstance } from "fastify";
import { createCommentSchema, type CommentDTO, type PublicUser } from "@predictor/shared";
import { prisma } from "../lib/prisma.js";
import { optionalViewerId, canAccessQuestion, isGroupOwnerOf } from "../lib/questionAccess.js";

// referralCode is deliberately never looked up here — this builds a PublicUser
// for someone else's comment author, and a referral code is only ever shown
// to its own owner (auth responses), never exposed about another user.
function authorToPublic(author: { id: string; displayName: string; role: "USER" | "ADMIN"; accuracyScore: number | null }): PublicUser {
  return { id: author.id, displayName: author.displayName, role: author.role, accuracyScore: author.accuracyScore, referralCode: null };
}

export async function commentRoutes(app: FastifyInstance): Promise<void> {
  app.get("/questions/:id/comments", async (request, reply) => {
    const { id } = request.params as { id: string };

    const question = await prisma.question.findUnique({ where: { id }, select: { groupId: true, status: true, authorId: true } });
    if (!question) return reply.code(404).send({ error: "Question not found" });

    const viewerId = await optionalViewerId(request);
    if (!(await canAccessQuestion(question, viewerId))) {
      return reply.code(404).send({ error: "Question not found" });
    }

    const comments = await prisma.comment.findMany({
      where: { questionId: id, deletedAt: null },
      include: { user: true },
      orderBy: { createdAt: "asc" },
      take: 500,
    });

    // A hot take is shown with the pick it was cast alongside.
    const hotTakeAuthorIds = comments.filter((c) => c.isHotTake).map((c) => c.userId);
    const voteByUser = new Map(
      (
        await prisma.vote.findMany({
          where: { questionId: id, userId: { in: hotTakeAuthorIds } },
          select: { userId: true, direction: true, confidence: true },
        })
      ).map((v) => [v.userId, v]),
    );

    const dtos: CommentDTO[] = comments.map((c) => {
      const vote = c.isHotTake ? voteByUser.get(c.userId) : undefined;
      return {
        id: c.id,
        questionId: c.questionId,
        author: authorToPublic(c.user),
        body: c.body,
        createdAt: c.createdAt.toISOString(),
        hotTake: vote ? { direction: vote.direction, confidence: vote.confidence } : null,
      };
    });
    return dtos;
  });

  app.post("/questions/:id/comments", { preHandler: app.authenticate }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const body = createCommentSchema.parse(request.body);
    const userId = request.authUser!.sub;

    const question = await prisma.question.findUnique({ where: { id }, select: { groupId: true, status: true, authorId: true } });
    if (!question) return reply.code(404).send({ error: "Question not found" });
    if (!(await canAccessQuestion(question, userId))) {
      return reply.code(404).send({ error: "Question not found" });
    }

    const comment = await prisma.comment.create({
      data: { questionId: id, userId, body: body.body },
      include: { user: true },
    });

    const dto: CommentDTO = {
      id: comment.id,
      questionId: comment.questionId,
      author: authorToPublic(comment.user),
      body: comment.body,
      createdAt: comment.createdAt.toISOString(),
      hotTake: null,
    };
    return reply.code(201).send(dto);
  });

  app.delete("/questions/:id/comments/:commentId", { preHandler: app.authenticate }, async (request, reply) => {
    const { commentId } = request.params as { id: string; commentId: string };
    const comment = await prisma.comment.findUnique({
      where: { id: commentId },
      include: { question: { select: { groupId: true } } },
    });
    if (!comment || comment.deletedAt) return reply.code(404).send({ error: "Comment not found" });

    const userId = request.authUser!.sub;
    const isOwner = comment.userId === userId;
    const isAdmin = request.authUser!.role === "ADMIN";
    const isGroupOwner = await isGroupOwnerOf(comment.question.groupId, userId);
    if (!isOwner && !isAdmin && !isGroupOwner) return reply.code(403).send({ error: "Forbidden" });

    await prisma.comment.update({ where: { id: commentId }, data: { deletedAt: new Date() } });
    // Removing a hot take from the discussion removes it everywhere — the
    // voter's tile and their share card read Vote.hotTake.
    if (comment.isHotTake) {
      await prisma.vote.updateMany({ where: { questionId: comment.questionId, userId: comment.userId }, data: { hotTake: null } });
    }
    return reply.code(204).send();
  });
}
