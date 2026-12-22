import crypto from "node:crypto";
import type { FastifyInstance } from "fastify";
import {
  createGroupSchema,
  initialsOf,
  upholdDisputeSchema,
  dismissDisputeSchema,
  type GroupSummaryDTO,
  type GroupDetailDTO,
  type GroupPreviewDTO,
  type CreatorLeaderboardEntryDTO,
  type AccuracyLeaderboardEntryDTO,
  type ForecasterLeaderboardEntryDTO,
  istWeekStart,
  addWeeks,
  type CircleChallengeDTO,
  type PublicCircleStandingsDTO,
} from "@mitro/shared";
import { prisma } from "../lib/prisma.js";
import { notifyCircleMemberJoined, notifyCircleNudge } from "../lib/notify.js";
import { checkSuspendedError, getBlockedUserIds } from "../lib/safety.js";
import type { JwtPayload } from "../lib/auth-plugin.js";
import { isValidStandingsShareSignature, standingsShareSignature } from "../lib/shareSignature.js";
import { notifyCircleWeeklyWinner } from "../lib/notify.js";
import { computeCreatorScores } from "./leaderboard.js";
import { computeResolvedOutcomes } from "../lib/forecastStats.js";
import { computeStandings } from "../lib/standings.js";
import { listQuestionSummaries } from "./questions.js";
import { listOpenDisputes, upholdDispute, dismissDispute } from "../lib/disputes.js";
import { QuestionStateError } from "../lib/concurrency.js";

const MIN_QUESTIONS_FOR_GROUP_CREATOR_BOARD = 1;
const MIN_RESOLVED_VOTES_FOR_GROUP_ACCURACY = 1;
const CIRCLE_STANDINGS_LIMIT = 100;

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
  const [memberCount, mine, openQuestionCount, firstMembers] = await Promise.all([
    prisma.groupMember.count({ where: { groupId: group.id } }),
    prisma.groupMember.findUnique({ where: { groupId_userId: { groupId: group.id, userId } } }),
    prisma.question.count({ where: { groupId: group.id, status: "OPEN" } }),
    prisma.groupMember.findMany({
      where: { groupId: group.id },
      orderBy: { joinedAt: "asc" },
      take: 4,
      select: { user: { select: { displayName: true } } },
    }),
  ]);
  return {
    id: group.id,
    name: group.name,
    memberCount,
    isOwner: mine?.role === "OWNER",
    inviteCode: group.inviteCode,
    createdAt: group.createdAt.toISOString(),
    openQuestionCount,
    memberInitials: firstMembers.map((m) => initialsOf(m.user.displayName)),
  };
}

const INVITABLE_QUESTION_STATUSES = ["OPEN", "CLOSED", "RESOLVED", "DISPUTED"] as const;

/** What someone holding an invite link may see before joining: the group's
 * name and size and — when the link was shared from one of its questions —
 * that question's title. The invite code is the secret here; anyone who has
 * it can join and see the question anyway. */
export async function getGroupInvitePreview(
  code: string,
  questionId?: string,
  ref?: string,
  viewerUserId?: string,
): Promise<GroupPreviewDTO | null> {
  const group = await prisma.group.findUnique({ where: { inviteCode: code } });
  if (!group) return null;

  const [memberCount, firstMembers, inviter, owner, question, viewerMembership] = await Promise.all([
    prisma.groupMember.count({ where: { groupId: group.id } }),
    prisma.groupMember.findMany({
      where: { groupId: group.id },
      orderBy: { joinedAt: "asc" },
      take: 5,
      select: { user: { select: { displayName: true } } },
    }),
    ref
      ? prisma.groupMember.findFirst({ where: { groupId: group.id, user: { referralCode: ref } }, select: { user: { select: { displayName: true } } } })
      : null,
    prisma.groupMember.findFirst({ where: { groupId: group.id, role: "OWNER" }, select: { user: { select: { displayName: true } } } }),
    questionId
      ? prisma.question.findFirst({
          where: { id: questionId, groupId: group.id, status: { in: [...INVITABLE_QUESTION_STATUSES] } },
          select: { id: true, title: true, _count: { select: { votes: true } } },
        })
      : null,
    viewerUserId
      ? prisma.groupMember.findUnique({ where: { groupId_userId: { groupId: group.id, userId: viewerUserId } } })
      : null,
  ]);
  const alreadyMember = Boolean(viewerMembership);
  return {
    name: group.name,
    memberCount,
    memberInitials: firstMembers.map((m) => initialsOf(m.user.displayName)),
    inviterName: (inviter ?? owner)?.user.displayName ?? null,
    question: question ? { id: question.id, title: question.title, totalVotes: question._count.votes } : null,
    alreadyMember,
    ...(alreadyMember ? { groupId: group.id } : {}),
  };
}

/** Public aggregates-only weekly standings summary. Never exposes circle name,
 * member names, individual scores, or invite codes. */
export async function getPublicCircleStandings(groupId: string): Promise<PublicCircleStandingsDTO | null> {
  const group = await prisma.group.findUnique({ where: { id: groupId }, select: { id: true } });
  if (!group) return null;

  const members = await prisma.groupMember.findMany({ where: { groupId }, select: { userId: true } });
  const memberIds = new Set(members.map((m) => m.userId));
  const weekStart = istWeekStart();
  const weekEnd = addWeeks(weekStart, 1);
  const lastWeekStart = addWeeks(weekStart, -1);

  const now = new Date();
  const [standings, lastWeek, closingThisWeek, openQuestions, resolvedThisWeek] = await Promise.all([
    computeStandings({ groupId }, { limit: CIRCLE_STANDINGS_LIMIT, userIds: memberIds, resolvedAt: { gte: weekStart } }),
    computeStandings({ groupId }, { limit: 1, userIds: memberIds, resolvedAt: { gte: lastWeekStart, lt: weekStart } }),
    prisma.question.count({ where: { groupId, status: "OPEN", closesAt: { gt: now, lte: weekEnd } } }),
    prisma.question.count({ where: { groupId, status: "OPEN", closesAt: { gt: now } } }),
    prisma.question.count({ where: { groupId, status: "RESOLVED", resolvedAt: { gte: weekStart } } }),
  ]);

  const leadMargin = standings.length >= 2 ? standings[0].points - standings[1].points : null;
  return {
    weekStartsAt: weekStart.toISOString(),
    weekEndsAt: weekEnd.toISOString(),
    totalMembers: members.length,
    activePlayers: standings.length,
    leadMargin,
    closingThisWeek,
    openQuestions,
    resolvedThisWeek,
    hasLastWeekChampion: Boolean(lastWeek[0] && lastWeek[0].points > 0),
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
    const { q, ref } = request.query as { q?: string; ref?: string };
    let viewerUserId: string | undefined;
    if (request.headers.authorization) {
      try {
        viewerUserId = (await request.jwtVerify<JwtPayload>()).sub;
      } catch {
        // Invalid or expired token on invite preview — fall back to guest preview.
      }
    }
    const preview = await getGroupInvitePreview(code, q, ref, viewerUserId);
    if (!preview) return reply.code(404).send({ error: "Invite link is invalid or has expired" });
    return preview;
  });

  app.get("/public/standings/:groupId", async (request, reply) => {
    const { groupId } = request.params as { groupId: string };
    const { sig } = request.query as { sig?: string };
    if (!isValidStandingsShareSignature(groupId, sig)) {
      return reply.code(404).send({ error: "Standings link is invalid or has expired" });
    }
    const summary = await getPublicCircleStandings(groupId);
    if (!summary) return reply.code(404).send({ error: "Standings link is invalid or has expired" });
    return summary;
  });

  app.post("/groups/join/:code", { preHandler: app.authenticate }, async (request, reply) => {
    const { code } = request.params as { code: string };
    const userId = request.authUser!.sub;

    const group = await prisma.group.findUnique({ where: { inviteCode: code } });
    if (!group) return reply.code(404).send({ error: "Invite link is invalid or has expired" });

    const existingMember = await prisma.groupMember.findUnique({
      where: { groupId_userId: { groupId: group.id, userId } },
      select: { id: true },
    });
    if (!existingMember) {
      await prisma.groupMember.create({ data: { groupId: group.id, userId, role: "MEMBER" } });
      const joiner = await prisma.user.findUnique({ where: { id: userId }, select: { displayName: true } });
      void notifyCircleMemberJoined(group.id, userId, joiner?.displayName ?? "A friend").catch(() => {});
    }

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

    const [summary, outcomes, blockedIds] = await Promise.all([
      toSummaryDto(group, userId),
      computeResolvedOutcomes({ groupId: id }),
      getBlockedUserIds(userId),
    ]);
    const isOwner = membership.role === "OWNER";
    const detail: GroupDetailDTO = {
      ...summary,
      members: members.map((m) => {
        const acc = outcomes.get(m.user.id);
        const hideName = !isOwner && blockedIds.has(m.user.id);
        return {
          userId: m.user.id,
          displayName: hideName ? "Circle member" : m.user.displayName,
          role: m.role,
          joinedAt: m.joinedAt.toISOString(),
          points: acc?.points ?? 0,
          resolvedCalls: acc?.total ?? 0,
          hits: acc?.correct ?? 0,
        };
      }),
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
    // Remove private circle notifications immediately so non-members never retain private circle content.
    await prisma.notification.deleteMany({ where: { groupId: id, userId } });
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
    await prisma.notification.deleteMany({ where: { groupId: id, userId: targetUserId } });
    return reply.send({ removed: true });
  });

  app.post("/groups/:id/nudge", { preHandler: app.authenticate }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const userId = request.authUser!.sub;
    const susp = await checkSuspendedError(userId);
    if (susp) return reply.code(403).send({ error: susp });
    const membership = await requireMembership(id, userId);
    if (!membership) return reply.code(404).send({ error: "Group not found" });

    const sender = await prisma.user.findUnique({ where: { id: userId }, select: { displayName: true } });
    const sentCount = await notifyCircleNudge(id, userId, sender?.displayName ?? "A circle member");
    return reply.send({ ok: true, sentCount });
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

  // Disputes on a group's questions are decided by the group's owner, not
  // the platform admin — the group resolved them itself in the first place.
  app.get("/groups/:id/disputes", { preHandler: app.authenticate }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const membership = await requireMembership(id, request.authUser!.sub);
    if (!membership) return reply.code(404).send({ error: "Group not found" });
    if (membership.role !== "OWNER") return reply.code(403).send({ error: "Only the group owner can do this" });
    return listOpenDisputes({ kind: "group", groupId: id });
  });

  app.post("/groups/:id/disputes/:disputeId/uphold", { preHandler: app.authenticate }, async (request, reply) => {
    const { id, disputeId } = request.params as { id: string; disputeId: string };
    const userId = request.authUser!.sub;
    const membership = await requireMembership(id, userId);
    if (!membership) return reply.code(404).send({ error: "Group not found" });
    if (membership.role !== "OWNER") return reply.code(403).send({ error: "Only the group owner can do this" });

    const body = upholdDisputeSchema.parse(request.body);
    try {
      const found = await upholdDispute(app.io, disputeId, { kind: "group", groupId: id }, userId, body);
      if (!found) return reply.code(404).send({ error: "Dispute not found" });
    } catch (err) {
      if (err instanceof QuestionStateError) return reply.code(400).send({ error: err.message });
      throw err;
    }
    return reply.send({ id: disputeId, status: "UPHELD" });
  });

  app.post("/groups/:id/disputes/:disputeId/dismiss", { preHandler: app.authenticate }, async (request, reply) => {
    const { id, disputeId } = request.params as { id: string; disputeId: string };
    const userId = request.authUser!.sub;
    const membership = await requireMembership(id, userId);
    if (!membership) return reply.code(404).send({ error: "Group not found" });
    if (membership.role !== "OWNER") return reply.code(403).send({ error: "Only the group owner can do this" });

    const body = dismissDisputeSchema.parse(request.body ?? {});
    try {
      const found = await dismissDispute(disputeId, { kind: "group", groupId: id }, userId, body);
      if (!found) return reply.code(404).send({ error: "Dispute not found" });
    } catch (err) {
      if (err instanceof QuestionStateError) return reply.code(400).send({ error: err.message });
      throw err;
    }
    return reply.send({ id: disputeId, status: "DISMISSED" });
  });

  app.get("/groups/:id/challenge", { preHandler: app.authenticate }, async (request, reply) => {
    const { id } = request.params as { id: string };
    if (!(await requireMembership(id, request.authUser!.sub))) return reply.code(404).send({ error: "Group not found" });

    const memberIds = new Set((await prisma.groupMember.findMany({ where: { groupId: id }, select: { userId: true } })).map((m) => m.userId));
    const weekStart = istWeekStart();
    const weekEnd = addWeeks(weekStart, 1);
    const lastWeekStart = addWeeks(weekStart, -1);
    const [standings, lastWeek, closingThisWeek] = await Promise.all([
      computeStandings({ groupId: id }, { limit: CIRCLE_STANDINGS_LIMIT, userIds: memberIds, resolvedAt: { gte: weekStart } }),
      computeStandings({ groupId: id }, { limit: 1, userIds: memberIds, resolvedAt: { gte: lastWeekStart, lt: weekStart } }),
      prisma.question.count({ where: { groupId: id, status: "OPEN", closesAt: { gt: new Date(), lt: weekEnd } } }),
    ]);
    const champion = lastWeek[0] && lastWeek[0].points > 0 ? lastWeek[0] : null;
    if (champion) void notifyCircleWeeklyWinner(id).catch(() => {});
    return {
      weekStartsAt: weekStart.toISOString(),
      weekEndsAt: weekEnd.toISOString(),
      standings,
      closingThisWeek,
      lastWeek: { startsAt: lastWeekStart.toISOString(), champion },
      shareToken: standingsShareSignature(id),
    } satisfies CircleChallengeDTO;
  });

  app.get("/groups/:id/leaderboard", { preHandler: app.authenticate }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const userId = request.authUser!.sub;
    const rawType = (request.query as { type?: string })?.type;
    const type = rawType === "accuracy" || rawType === "forecast" || rawType === "points" ? rawType : "creator";

    const membership = await requireMembership(id, userId);
    if (!membership) return reply.code(404).send({ error: "Group not found" });

    // Someone who left or was removed keeps their past votes/questions on
    // record, but no longer appears on this group's boards.
    const currentMemberIds = new Set(
      (await prisma.groupMember.findMany({ where: { groupId: id }, select: { userId: true } })).map((m) => m.userId),
    );

    if (type === "points") {
      const { period, flash } = request.query as { period?: string; flash?: string };
      const weekStart = istWeekStart();
      const resolvedAt = period === "week" ? { gte: weekStart } : period === "lastweek" ? { gte: addWeeks(weekStart, -1), lt: weekStart } : undefined;
      return computeStandings({ groupId: id }, { limit: CIRCLE_STANDINGS_LIMIT, userIds: currentMemberIds, resolvedAt, flashOnly: flash === "1" });
    }

    if (type === "accuracy") {
      const byUser = await computeResolvedOutcomes({ groupId: id });
      const entries: AccuracyLeaderboardEntryDTO[] = Array.from(byUser.entries())
        .filter(([voterId, acc]) => currentMemberIds.has(voterId) && acc.total >= MIN_RESOLVED_VOTES_FOR_GROUP_ACCURACY)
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
        .filter(([voterId, acc]) => currentMemberIds.has(voterId) && acc.total >= MIN_RESOLVED_VOTES_FOR_GROUP_ACCURACY)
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
      .filter(([authorId, acc]) => currentMemberIds.has(authorId) && acc.questionCount >= MIN_QUESTIONS_FOR_GROUP_CREATOR_BOARD)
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

