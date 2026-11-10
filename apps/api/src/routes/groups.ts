import crypto from "node:crypto";
import type { FastifyInstance } from "fastify";
import {
  createGroupSchema,
  type GroupSummaryDTO,
  type GroupDetailDTO,
  type GroupPreviewDTO,
  type CreatorLeaderboardEntryDTO,
  type AccuracyLeaderboardEntryDTO,
  type ForecasterLeaderboardEntryDTO,
} from "@predictor/shared";
import { prisma } from "../lib/prisma.js";
import { computeCreatorScores } from "./leaderboard.js";
import { computeResolvedOutcomes } from "../lib/forecastStats.js";
import { listQuestionSummaries } from "./questions.js";

const MIN_QUESTIONS_FOR_GROUP_CREATOR_BOARD = 1;
const MIN_RESOLVED_VOTES_FOR_GROUP_ACCURACY = 1;

function generateInviteCode(): string {
  // 10 hex chars — short enough to paste into a chat, long enough that nobody
  // is realistically going to guess their way into someone else's family group.
  return crypto.randomBytes(5).toString("hex");
}

async function requireMembership(
  groupId: string,
  userId: string,
): Promise<{ role: "OWNER" | "MEMBER" } | null> {
  const member = await prisma.groupMember.findUnique({
    where: { groupId_userId: { groupId, userId } },
  });
  return member ? { role: member.role } : null;
}

async function toSummaryDto(group: { id: string; name: string; inviteCode: string; createdAt: Date }, userId: string): Promise<GroupSummaryDTO> {
  const [memberCount, mine] = await Promise.all([
    prisma.groupMember.count({ where: { groupId: group.id } }),
    prisma.groupMember.findUnique({ where: { groupId_userId: { groupId: group.id, userId } } }),
  ]);
  return {
    id: group.id,
    name: group.name,
    memberCount,
    isOwner: mine?.role === "OWNER",
    inviteCode: group.inviteCode,
    createdAt: group.createdAt.toISOString(),
  };
}

export async function groupRoutes(app: FastifyInstance): Promise<void> {
  app.post("/groups", { preHandler: app.authenticate }, async (request, reply) => {
    const body = createGroupSchema.parse(request.body);
    const userId = request.authUser!.sub;

    const group = await prisma.group.create({
      data: { name: body.name, inviteCode: generateInviteCode() },
    });
    await prisma.groupMember.create({ data: { groupId: group.id, userId, role: "OWNER" } });

    return reply.code(201).send(await toSummaryDto(group, userId));
  });

  app.get("/groups/mine", { preHandler: app.authenticate }, async (request) => {
    const userId = request.authUser!.sub;
    const memberships = await prisma.groupMember.findMany({
      where: { userId },
      include: { group: true },
      orderBy: { joinedAt: "desc" },
    });
    return Promise.all(memberships.map((m) => toSummaryDto(m.group, userId)));
  });

  app.get("/groups/join/:code", async (request, reply) => {
    const { code } = request.params as { code: string };
    const group = await prisma.group.findUnique({ where: { inviteCode: code } });
    if (!group) return reply.code(404).send({ error: "Invite link is invalid or has expired" });

    const memberCount = await prisma.groupMember.count({ where: { groupId: group.id } });
    const preview: GroupPreviewDTO = { name: group.name, memberCount };
    return preview;
  });

  app.post("/groups/join/:code", { preHandler: app.authenticate }, async (request, reply) => {
    const { code } = request.params as { code: string };
    const userId = request.authUser!.sub;

    const group = await prisma.group.findUnique({ where: { inviteCode: code } });
    if (!group) return reply.code(404).send({ error: "Invite link is invalid or has expired" });

    await prisma.groupMember.upsert({
      where: { groupId_userId: { groupId: group.id, userId } },
      create: { groupId: group.id, userId, role: "MEMBER" },
      update: {},
    });

    return reply.send(await toSummaryDto(group, userId));
  });

  app.get("/groups/:id", { preHandler: app.authenticate }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const userId = request.authUser!.sub;

    const membership = await requireMembership(id, userId);
    if (!membership) return reply.code(404).send({ error: "Group not found" });

    const group = await prisma.group.findUnique({ where: { id } });
    if (!group) return reply.code(404).send({ error: "Group not found" });

    const members = await prisma.groupMember.findMany({
      where: { groupId: id },
      include: { user: { select: { id: true, displayName: true } } },
      orderBy: { joinedAt: "asc" },
    });

    const summary = await toSummaryDto(group, userId);
    const detail: GroupDetailDTO = {
      ...summary,
      members: members.map((m) => ({
        userId: m.user.id,
        displayName: m.user.displayName,
        role: m.role,
        joinedAt: m.joinedAt.toISOString(),
      })),
    };
    return detail;
  });

  app.post("/groups/:id/invite/regenerate", { preHandler: app.authenticate }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const userId = request.authUser!.sub;

    const membership = await requireMembership(id, userId);
    if (!membership) return reply.code(404).send({ error: "Group not found" });
    if (membership.role !== "OWNER") return reply.code(403).send({ error: "Only the group owner can do this" });

    const group = await prisma.group.update({ where: { id }, data: { inviteCode: generateInviteCode() } });
    return reply.send({ inviteCode: group.inviteCode });
  });

  app.delete("/groups/:id/members/me", { preHandler: app.authenticate }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const userId = request.authUser!.sub;

    const membership = await requireMembership(id, userId);
    if (!membership) return reply.code(404).send({ error: "Group not found" });
    if (membership.role === "OWNER") {
      return reply
        .code(400)
        .send({ error: "The owner can't leave a group — delete the group instead if you want to shut it down" });
    }

    await prisma.groupMember.deleteMany({ where: { groupId: id, userId } });
    return reply.send({ left: true });
  });

  app.post("/groups/:id/members/:userId/remove", { preHandler: app.authenticate }, async (request, reply) => {
    const { id, userId: targetUserId } = request.params as { id: string; userId: string };
    const userId = request.authUser!.sub;

    const membership = await requireMembership(id, userId);
    if (!membership) return reply.code(404).send({ error: "Group not found" });
    if (membership.role !== "OWNER") return reply.code(403).send({ error: "Only the group owner can do this" });
    if (targetUserId === userId) return reply.code(400).send({ error: "You can't remove yourself this way" });

    await prisma.groupMember.deleteMany({ where: { groupId: id, userId: targetUserId } });
    return reply.send({ removed: true });
  });

  app.delete("/groups/:id", { preHandler: app.authenticate }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const userId = request.authUser!.sub;

    const membership = await requireMembership(id, userId);
    if (!membership) return reply.code(404).send({ error: "Group not found" });
    if (membership.role !== "OWNER") return reply.code(403).send({ error: "Only the group owner can do this" });

    // Cascades to GroupMember rows and to this group's Question rows (and from
    // there to their votes/comments/etc) — deleting a group wipes its content,
    // same as deleting any other owned resource.
    await prisma.group.delete({ where: { id } });
    return reply.send({ deleted: true });
  });

  app.get("/groups/:id/questions", { preHandler: app.authenticate }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const userId = request.authUser!.sub;

    const membership = await requireMembership(id, userId);
    if (!membership) return reply.code(404).send({ error: "Group not found" });

    // Delegate to the same question-listing machinery as the public feed, just
    // scoped to this group instead of the public (groupId: null) set.
    return listQuestionSummaries({ groupId: id }, userId);
  });

  app.get("/groups/:id/leaderboard", { preHandler: app.authenticate }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const userId = request.authUser!.sub;
    const rawType = (request.query as { type?: string })?.type;
    const type = rawType === "accuracy" ? "accuracy" : rawType === "forecast" ? "forecast" : "creator";

    const membership = await requireMembership(id, userId);
    if (!membership) return reply.code(404).send({ error: "Group not found" });

    if (type === "accuracy") {
      const byUser = await computeResolvedOutcomes({ groupId: id });
      const entries: AccuracyLeaderboardEntryDTO[] = Array.from(byUser.entries())
        .filter(([, acc]) => acc.total >= MIN_RESOLVED_VOTES_FOR_GROUP_ACCURACY)
        .map(([voterId, acc]) => ({
          userId: voterId,
          displayName: acc.displayName,
          accuracyScore: (100 * acc.correct) / acc.total,
          resolvedVoteCount: acc.total,
        }))
        .sort((a, b) => b.accuracyScore - a.accuracyScore);
      return entries;
    }

    // Confidence-weighted (Brier-based) rating, scoped to this group's own
    // resolved questions only — computeResolvedOutcomes({ groupId }) already
    // excludes everything else, so a member's private group performance here
    // can never leak into their public forecastScore or any other group's
    // board, and vice versa.
    if (type === "forecast") {
      const byUser = await computeResolvedOutcomes({ groupId: id });
      const entries: ForecasterLeaderboardEntryDTO[] = Array.from(byUser.entries())
        .filter(([, acc]) => acc.total >= MIN_RESOLVED_VOTES_FOR_GROUP_ACCURACY)
        .map(([voterId, acc]) => ({
          userId: voterId,
          displayName: acc.displayName,
          forecastScore: 100 * (1 - acc.brierSum / acc.total),
          resolvedVoteCount: acc.total,
        }))
        .sort((a, b) => b.forecastScore - a.forecastScore);
      return entries;
    }

    const byAuthor = await computeCreatorScores({ groupId: id });
    const entries: CreatorLeaderboardEntryDTO[] = Array.from(byAuthor.entries())
      .filter(([, acc]) => acc.questionCount >= MIN_QUESTIONS_FOR_GROUP_CREATOR_BOARD)
      .map(([authorId, acc]) => ({
        userId: authorId,
        displayName: acc.displayName,
        score: acc.score,
        questionCount: acc.questionCount,
        avgRating: acc.ratingSum / acc.questionCount,
      }))
      .sort((a, b) => b.score - a.score);
    return entries;
  });
}

