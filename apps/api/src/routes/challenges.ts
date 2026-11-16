import crypto from "node:crypto";
import type { FastifyInstance, FastifyRequest } from "fastify";
import type {
  ChallengeDTO,
  ChallengePreviewDTO,
  ChallengeComparisonDTO,
  ChallengeParticipantEntryDTO,
  MyChallengeDTO,
} from "@predictor/shared";
import { prisma } from "../lib/prisma.js";
import { notifyUser } from "../lib/notify.js";
import { isStaleParticipant } from "../lib/challengeExpiry.js";

function generateInviteCode(): string {
  return crypto.randomBytes(5).toString("hex");
}

async function optionalViewerId(request: FastifyRequest): Promise<string | undefined> {
  try {
    const payload = await request.jwtVerify<{ sub: string }>();
    return payload.sub;
  } catch {
    return undefined;
  }
}

/** A participant who never acted before the question closed can't accept or
 * decline anymore — flip them to EXPIRED lazily on read, same pattern as
 * closeExpiredQuestions for questions themselves. */
async function expireStaleParticipant(participant: { id: string; status: string }, questionClosesAt: Date): Promise<void> {
  if (isStaleParticipant(participant.status, questionClosesAt)) {
    await prisma.challengeParticipant.update({ where: { id: participant.id }, data: { status: "EXPIRED" } });
  }
}

export async function challengeRoutes(app: FastifyInstance): Promise<void> {
  // Create-or-get: re-clicking "Challenge a friend" on the same question
  // returns the same link rather than minting a new one every time.
  app.post("/questions/:id/challenges", { preHandler: app.authenticate }, async (request, reply) => {
    const { id: questionId } = request.params as { id: string };
    const challengerId = request.authUser!.sub;

    const question = await prisma.question.findUnique({ where: { id: questionId } });
    if (!question) return reply.code(404).send({ error: "Question not found" });
    if (question.groupId) return reply.code(400).send({ error: "Private group questions can't be challenged publicly" });
    if (["PENDING", "REJECTED", "WITHDRAWN"].includes(question.status)) {
      return reply.code(400).send({ error: "This question can't be challenged" });
    }

    const myVote = await prisma.vote.findUnique({
      where: { questionId_userId: { questionId, userId: challengerId } },
    });
    if (!myVote) {
      return reply
        .code(400)
        .send({ error: "Vote on this question first so your friend has something to agree or disagree with" });
    }

    const existing = await prisma.challenge.findUnique({ where: { questionId_challengerId: { questionId, challengerId } } });
    const challenge =
      existing ??
      (await prisma.challenge.create({ data: { questionId, challengerId, inviteCode: generateInviteCode() } }));

    const participantCount = await prisma.challengeParticipant.count({ where: { challengeId: challenge.id } });

    const dto: ChallengeDTO = {
      id: challenge.id,
      inviteCode: challenge.inviteCode,
      questionId: challenge.questionId,
      createdAt: challenge.createdAt.toISOString(),
      participantCount,
    };
    return reply.code(existing ? 200 : 201).send(dto);
  });

  app.get("/users/me/challenges", { preHandler: app.authenticate }, async (request) => {
    const challengerId = request.authUser!.sub;
    const challenges = await prisma.challenge.findMany({
      where: { challengerId },
      include: { question: { select: { title: true, status: true } }, participants: { select: { status: true } } },
      orderBy: { createdAt: "desc" },
    });

    const dtos: MyChallengeDTO[] = challenges.map((c) => ({
      id: c.id,
      inviteCode: c.inviteCode,
      questionId: c.questionId,
      questionTitle: c.question.title,
      questionStatus: c.question.status,
      createdAt: c.createdAt.toISOString(),
      participantCount: c.participants.length,
      acceptedCount: c.participants.filter((p) => p.status === "ACCEPTED").length,
    }));
    return dtos;
  });

  // Public-safe preview: anyone with the link can see the challenger's framing
  // and vote without logging in (per spec 2.1) — same deliberate single-vote
  // disclosure tradeoff as the personal prediction share card. If the viewer
  // IS logged in, opening this marks them OPENED (unless they already
  // accepted/declined — never downgrade a real decision back to "opened").
  app.get("/challenges/:code", async (request, reply) => {
    const { code } = request.params as { code: string };
    const challenge = await prisma.challenge.findUnique({
      where: { inviteCode: code },
      include: { question: true, challenger: { select: { displayName: true } } },
    });
    if (!challenge) return reply.code(404).send({ error: "Challenge not found" });

    const challengerVote = await prisma.vote.findUnique({
      where: { questionId_userId: { questionId: challenge.questionId, userId: challenge.challengerId } },
    });
    if (!challengerVote) return reply.code(404).send({ error: "Challenge not found" });

    const viewerId = await optionalViewerId(request);
    let myStatus: ChallengePreviewDTO["myStatus"] = null;
    let myVote: ChallengePreviewDTO["myVote"] = null;

    if (viewerId && viewerId !== challenge.challengerId) {
      const participant = await prisma.challengeParticipant.upsert({
        where: { challengeId_userId: { challengeId: challenge.id, userId: viewerId } },
        create: { challengeId: challenge.id, userId: viewerId, status: "OPENED" },
        update: {},
      });
      await expireStaleParticipant(participant, challenge.question.closesAt);
      myStatus = isStaleParticipant(participant.status, challenge.question.closesAt) ? "EXPIRED" : participant.status;

      const vote = await prisma.vote.findUnique({
        where: { questionId_userId: { questionId: challenge.questionId, userId: viewerId } },
      });
      if (vote) myVote = { direction: vote.direction, confidence: vote.confidence, hotTake: vote.hotTake };
    }

    const aggregateRow = await prisma.vote.groupBy({
      by: ["direction"],
      where: { questionId: challenge.questionId },
      _sum: { confidence: true },
      _count: { _all: true },
    });
    let yesConf = 0;
    let totalConf = 0;
    let totalVotes = 0;
    for (const row of aggregateRow) {
      totalConf += row._sum.confidence ?? 0;
      totalVotes += row._count._all;
      if (row.direction === "YES") yesConf += row._sum.confidence ?? 0;
    }

    const dto: ChallengePreviewDTO = {
      questionId: challenge.questionId,
      questionTitle: challenge.question.title,
      outcomes: { type: challenge.question.type, optionA: challenge.question.optionA, optionB: challenge.question.optionB },
      questionCategory: challenge.question.category,
      questionStatus: challenge.question.status,
      closesAt: challenge.question.closesAt.toISOString(),
      resolution: challenge.question.resolution,
      aggregate: { yesWeightedPct: totalConf === 0 ? 50 : (yesConf / totalConf) * 100, totalVotes },
      challengerDisplayName: challenge.challenger.displayName,
      challengerVote: { direction: challengerVote.direction, confidence: challengerVote.confidence },
      myStatus,
      myVote,
    };
    return dto;
  });

  app.post("/challenges/:code/accept", { preHandler: app.authenticate }, async (request, reply) => {
    const { code } = request.params as { code: string };
    const userId = request.authUser!.sub;

    const challenge = await prisma.challenge.findUnique({ where: { inviteCode: code }, include: { question: true } });
    if (!challenge) return reply.code(404).send({ error: "Challenge not found" });
    if (userId === challenge.challengerId) return reply.code(400).send({ error: "You can't accept your own challenge" });

    // Accepting means "I've cast my vote" — the vote endpoint is the only
    // place that enforces the closing deadline, so this never bypasses it.
    const vote = await prisma.vote.findUnique({
      where: { questionId_userId: { questionId: challenge.questionId, userId } },
    });
    if (!vote) return reply.code(400).send({ error: "Vote on the question before accepting the challenge" });

    const existing = await prisma.challengeParticipant.findUnique({
      where: { challengeId_userId: { challengeId: challenge.id, userId } },
    });
    const wasAlreadyAccepted = existing?.status === "ACCEPTED";

    // Having voted earlier doesn't keep the window open forever — once the
    // question has closed, an un-accepted invite is stale (same rule the
    // preview endpoint already applies lazily on read). Re-confirming an
    // already-accepted challenge after the fact is still harmless, though.
    if (!wasAlreadyAccepted && isStaleParticipant(existing?.status ?? "OPENED", challenge.question.closesAt)) {
      return reply.code(400).send({ error: "This challenge has expired" });
    }

    const participant = await prisma.challengeParticipant.upsert({
      where: { challengeId_userId: { challengeId: challenge.id, userId } },
      create: { challengeId: challenge.id, userId, status: "ACCEPTED", acceptedAt: new Date() },
      update: { status: "ACCEPTED", acceptedAt: new Date() },
    });

    // Only the first time this participant actually accepts — re-accepting
    // after changing a vote shouldn't spam the challenger with a second
    // notification for the same acceptance.
    if (!wasAlreadyAccepted) {
      const [recipient, challengerVote] = await Promise.all([
        prisma.user.findUnique({ where: { id: userId }, select: { displayName: true } }),
        prisma.vote.findUnique({
          where: { questionId_userId: { questionId: challenge.questionId, userId: challenge.challengerId } },
        }),
      ]);
      const agrees = vote.direction === challengerVote?.direction;
      await notifyUser(
        challenge.challengerId,
        challenge.questionId,
        "CHALLENGE_ACCEPTED",
        `${recipient?.displayName ?? "Someone"} accepted your challenge on "${challenge.question.title}" — predicted ${vote.direction} at ${vote.confidence}% (${agrees ? "agrees" : "disagrees"} with you).`,
      );
    }

    return reply.send({ status: participant.status });
  });

  app.post("/challenges/:code/decline", { preHandler: app.authenticate }, async (request, reply) => {
    const { code } = request.params as { code: string };
    const userId = request.authUser!.sub;

    const challenge = await prisma.challenge.findUnique({
      where: { inviteCode: code },
      include: { question: { select: { closesAt: true } } },
    });
    if (!challenge) return reply.code(404).send({ error: "Challenge not found" });
    if (userId === challenge.challengerId) return reply.code(400).send({ error: "You can't decline your own challenge" });

    const existing = await prisma.challengeParticipant.findUnique({
      where: { challengeId_userId: { challengeId: challenge.id, userId } },
    });
    if (existing?.status === "ACCEPTED") {
      return reply.code(400).send({ error: "You've already accepted this challenge" });
    }
    if (isStaleParticipant(existing?.status ?? "OPENED", challenge.question.closesAt)) {
      return reply.code(400).send({ error: "This challenge has expired" });
    }

    const participant = await prisma.challengeParticipant.upsert({
      where: { challengeId_userId: { challengeId: challenge.id, userId } },
      create: { challengeId: challenge.id, userId, status: "DECLINED", declinedAt: new Date() },
      update: { status: "DECLINED", declinedAt: new Date() },
    });
    return reply.send({ status: participant.status });
  });

  // Public-safe, same tradeoff as the preview above — once at least one
  // person has accepted, this is the shared "who called it right" view.
  app.get("/challenges/:code/comparison", async (request, reply) => {
    const { code } = request.params as { code: string };
    const challenge = await prisma.challenge.findUnique({
      where: { inviteCode: code },
      include: {
        question: { select: { id: true, title: true, status: true, resolution: true, type: true, optionA: true, optionB: true } },
        challenger: { select: { displayName: true } },
        participants: { include: { user: { select: { displayName: true } } } },
      },
    });
    if (!challenge) return reply.code(404).send({ error: "Challenge not found" });

    const challengerVote = await prisma.vote.findUnique({
      where: { questionId_userId: { questionId: challenge.questionId, userId: challenge.challengerId } },
    });
    if (!challengerVote) return reply.code(404).send({ error: "Challenge not found" });

    const resolved = challenge.question.status === "RESOLVED" && challenge.question.resolution;
    const challengerCorrect = resolved ? challengerVote.direction === challenge.question.resolution : null;

    const accepted = challenge.participants.filter((p) => p.status === "ACCEPTED");
    const votes = await prisma.vote.findMany({
      where: { questionId: challenge.questionId, userId: { in: accepted.map((p) => p.userId) } },
    });
    const voteByUser = new Map(votes.map((v) => [v.userId, v]));

    const participants: ChallengeParticipantEntryDTO[] = accepted.map((p) => {
      const vote = voteByUser.get(p.userId);
      return {
        displayName: p.user.displayName,
        status: p.status,
        direction: vote?.direction ?? null,
        confidence: vote?.confidence ?? null,
        correct: resolved && vote ? vote.direction === challenge.question.resolution : null,
        agreesWithChallenger: vote ? vote.direction === challengerVote.direction : null,
      };
    });

    const dto: ChallengeComparisonDTO = {
      questionId: challenge.question.id,
      questionTitle: challenge.question.title,
      outcomes: { type: challenge.question.type, optionA: challenge.question.optionA, optionB: challenge.question.optionB },
      questionStatus: challenge.question.status,
      resolution: challenge.question.resolution,
      challenger: {
        displayName: challenge.challenger.displayName,
        direction: challengerVote.direction,
        confidence: challengerVote.confidence,
        correct: challengerCorrect,
      },
      participants,
    };
    return dto;
  });
}
