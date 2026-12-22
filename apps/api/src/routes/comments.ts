import type { FastifyInstance } from "fastify";
import { createCommentSchema, votesHiddenNow, type CommentDTO, type PublicUser } from "@mitro/shared";
import { prisma } from "../lib/prisma.js";
import { canAccessQuestion, isGroupOwnerOf } from "../lib/questionAccess.js";
import { checkSuspendedError, getHiddenAuthorIds } from "../lib/safety.js";

// referralCode is deliberately never looked up here — this builds a PublicUser
// for someone else's comment author, and a referral code is only ever shown
// to its own owner (auth responses), never exposed about another user.
function authorToPublic(author: {
  id: string;
  displayName: string;
  username?: string | null;
  profileVisibility?: "PUBLIC" | "MEMBERS_ONLY" | "PRIVATE";
  role: "USER" | "ADMIN";
  accuracyScore: number | null;
}): PublicUser {
  const visible = author.profileVisibility !== "PRIVATE";
  return {
    id: author.id,
    displayName: author.displayName,
    username: visible ? (author.username ?? null) : null,
    profileVisible: visible,
    role: author.role,
    accuracyScore: author.accuracyScore,
    referralCode: null,
  };
}

export async function commentRoutes(app: FastifyInstance): Promise<void> {
  // Debate & hot takes carry commenter names and individual confidence — keep behind login.
  app.get("/questions/:id/comments", { preHandler: app.authenticate }, async (request, reply) => {
    const { id } = request.params as { id: string };

    const question = await prisma.question.findUnique({ where: { id }, select: { groupId: true, status: true, authorId: true, hiddenVotes: true, revealVotesAtClose: true, closesAt: true } });
    if (!question) return reply.code(404).send({ error: "Question not found" });

    const viewerId = request.authUser!.sub;
    if (!(await canAccessQuestion(question, viewerId))) {
      return reply.code(404).send({ error: "Question not found" });
    }

    const hiddenAuthors = await getHiddenAuthorIds(viewerId);
    const rawComments = await prisma.comment.findMany({
      where: { questionId: id, deletedAt: null },
      include: { user: true, _count: { select: { upvotes: true } } },
      orderBy: { createdAt: "asc" },
      take: 500,
    });
    const comments = rawComments.filter((c) => {
      if (c.hiddenAt && c.userId !== viewerId) return false;
      if (hiddenAuthors.has(c.userId)) return false;
      return true;
    });
    const myUpvoted = new Set(
      viewerId
        ? (
            await prisma.commentUpvote.findMany({
              where: { userId: viewerId, commentId: { in: comments.map((c) => c.id) } },
              select: { commentId: true },
            })
          ).map((u) => u.commentId)
        : [],
    );

    // A hot take is shown with the pick it was cast alongside, unless the question hides picks.
    const hotTakeAuthorIds = votesHiddenNow(question) ? [] : comments.filter((c) => c.isHotTake).map((c) => c.userId);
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
        upvotes: c._count.upvotes,
        myUpvoted: myUpvoted.has(c.id),
      };
    });
    return dtos;
  });

  app.post("/questions/:id/comments/:commentId/upvote", { preHandler: app.authenticate }, async (request, reply) => {
    const { id, commentId } = request.params as { id: string; commentId: string };
    const userId = request.authUser!.sub;
    const comment = await prisma.comment.findUnique({
      where: { id: commentId },
      select: { questionId: true, userId: true, deletedAt: true, question: { select: { groupId: true, status: true, authorId: true } } },
    });
    if (!comment || comment.deletedAt || comment.questionId !== id) return reply.code(404).send({ error: "Comment not found" });
    if (!(await canAccessQuestion(comment.question, userId))) return reply.code(404).send({ error: "Comment not found" });
    // Upvotes are receipt points for the author, so self-upvoting is out.
    if (comment.userId === userId) return reply.code(400).send({ error: "You can't upvote your own take" });
    // Points are settled at resolution, so receipts freeze with them.
    if (comment.question.status !== "OPEN" && comment.question.status !== "CLOSED") {
      return reply.code(400).send({ error: "Upvotes are locked once a question is resolved" });
    }

    const existing = await prisma.commentUpvote.findUnique({ where: { commentId_userId: { commentId, userId } } });
    if (existing) await prisma.commentUpvote.delete({ where: { id: existing.id } });
    else await prisma.commentUpvote.create({ data: { commentId, userId } });
    const upvotes = await prisma.commentUpvote.count({ where: { commentId } });
    return { upvotes, myUpvoted: !existing };
  });

  app.post("/questions/:id/comments", { preHandler: app.authenticate }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const body = createCommentSchema.parse(request.body);
    const userId = request.authUser!.sub;
    const susp = await checkSuspendedError(userId);
    if (susp) return reply.code(403).send({ error: susp });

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
      upvotes: 0,
      myUpvoted: false,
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
