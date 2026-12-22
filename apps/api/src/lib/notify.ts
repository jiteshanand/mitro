import { prisma } from "./prisma.js";
import { addWeeks, istWeekStart, outcomeLabel, type NotificationType, type QuestionOutcomes } from "@mitro/shared";
import { computeStandings } from "./standings.js";

const POINT_MILESTONES = [100, 250, 500, 1000] as const;
const CALL_MILESTONES = [5, 10, 25, 50] as const;

export async function notifyQuestionFollowers(
  questionId: string,
  type: NotificationType,
  message: string,
): Promise<void> {
  const [follows, votes] = await Promise.all([
    prisma.questionFollow.findMany({ where: { questionId }, select: { userId: true } }),
    prisma.vote.findMany({ where: { questionId }, select: { userId: true } }),
  ]);

  const userIds = Array.from(new Set([...follows.map((f) => f.userId), ...votes.map((v) => v.userId)]));
  if (userIds.length === 0) return;

  // Respect result notification preferences for resolution/void/dispute alerts.
  const allowed = await prisma.user.findMany({
    where: { id: { in: userIds }, notifyResults: true },
    select: { id: true },
  });
  if (allowed.length === 0) return;

  await prisma.notification.createMany({
    data: allowed.map((u) => ({ userId: u.id, questionId, type, message })),
  });
}

/** Each voter hears whether *they* called it (the moment most worth sharing);
 * followers who never voted get the plain outcome. Respects `notifyResults`. */
export async function notifyResolution(
  questionId: string,
  type: NotificationType,
  question: QuestionOutcomes & { title: string },
  resolution: "YES" | "NO",
  corrected = false,
): Promise<void> {
  const { title } = question;
  const label = (d: "YES" | "NO") => outcomeLabel(question, d);
  const [follows, predictions] = await Promise.all([
    prisma.questionFollow.findMany({ where: { questionId }, select: { userId: true } }),
    prisma.finalPrediction.findMany({ where: { questionId }, select: { userId: true, direction: true, confidence: true } }),
  ]);

  const candidateIds = Array.from(new Set([...follows.map((f) => f.userId), ...predictions.map((p) => p.userId)]));
  if (candidateIds.length === 0) return;
  const allowedSet = new Set(
    (await prisma.user.findMany({ where: { id: { in: candidateIds }, notifyResults: true }, select: { id: true } })).map((u) => u.id),
  );
  if (allowedSet.size === 0) return;

  const correctCount = predictions.filter((p) => p.direction === resolution).length;
  const pctRight = predictions.length > 0 ? Math.round((100 * correctCount) / predictions.length) : 0;
  const outcome = corrected ? `was corrected to ${label(resolution)} after a dispute` : `resolved ${label(resolution)}`;

  const voterIds = new Set(predictions.map((p) => p.userId));
  const data: { userId: string; questionId: string; type: NotificationType; message: string }[] = [];
  for (const p of predictions) {
    if (!allowedSet.has(p.userId)) continue;
    data.push({
      userId: p.userId,
      questionId,
      type,
      message:
        p.direction === resolution
          ? `🎯 You called it! "${title}" ${outcome} — you said ${label(p.direction)} at ${p.confidence}%. Only ${pctRight}% got it right. Share your win!`
          : `"${title}" ${outcome}. You said ${label(p.direction)} at ${p.confidence}% — not this time. ${pctRight}% got it right.`,
    });
  }
  for (const f of follows) {
    if (!voterIds.has(f.userId) && allowedSet.has(f.userId)) {
      data.push({ userId: f.userId, questionId, type, message: `"${title}" ${outcome}.` });
    }
  }
  if (data.length > 0) await prisma.notification.createMany({ data });
}

/** Sends one-time milestone notifications (points or resolved call count) to voters
 * who have `notifyMilestones` enabled. Strictly deduped per milestone so it never spams. */
export async function notifyMilestonesForVoters(questionId: string): Promise<void> {
  const preds = await prisma.finalPrediction.findMany({ where: { questionId }, select: { userId: true } });
  const userIds = Array.from(new Set(preds.map((p) => p.userId)));
  if (userIds.length === 0) return;

  const users = await prisma.user.findMany({
    where: { id: { in: userIds }, notifyMilestones: true },
    select: { id: true, points: true, resolvedVoteCount: true },
  });
  if (users.length === 0) return;

  const existing = await prisma.notification.findMany({
    where: { userId: { in: users.map((u) => u.id) }, type: "MILESTONE_REACHED" },
    select: { userId: true, message: true },
  });
  const seen = new Set(existing.map((e) => `${e.userId}:${e.message}`));

  const toCreate: { userId: string; type: NotificationType; message: string }[] = [];
  for (const u of users) {
    const topPts = [...POINT_MILESTONES].reverse().find((m) => u.points >= m);
    if (topPts) {
      const msg = `🏅 Milestone unlocked: You passed ${topPts} Mitro points!`;
      if (!seen.has(`${u.id}:${msg}`)) {
        seen.add(`${u.id}:${msg}`);
        toCreate.push({ userId: u.id, type: "MILESTONE_REACHED", message: msg });
      }
    }
    const topCalls = [...CALL_MILESTONES].reverse().find((m) => u.resolvedVoteCount >= m);
    if (topCalls) {
      const msg = `🔥 Milestone unlocked: ${topCalls} resolved predictions on Mitro!`;
      if (!seen.has(`${u.id}:${msg}`)) {
        seen.add(`${u.id}:${msg}`);
        toCreate.push({ userId: u.id, type: "MILESTONE_REACHED", message: msg });
      }
    }
  }
  if (toCreate.length > 0) await prisma.notification.createMany({ data: toCreate });
}

/** Notifies circle members (with `notifyCircleWeekly` enabled) once per IST week
 * about last week's champion. Safe to call repeatedly — deduped by `(groupId, weekKey)`. */
export async function notifyCircleWeeklyWinner(groupId: string): Promise<void> {
  const group = await prisma.group.findUnique({ where: { id: groupId }, select: { id: true, name: true } });
  if (!group) return;

  const weekStart = istWeekStart();
  const lastWeekStart = addWeeks(weekStart, -1);
  const weekKey = lastWeekStart.toISOString().slice(0, 10);

  const alreadySent = await prisma.notification.findFirst({
    where: { groupId, type: "CIRCLE_WEEKLY_WINNER", message: { contains: weekKey } },
    select: { id: true },
  });
  if (alreadySent) return;

  const members = await prisma.groupMember.findMany({
    where: { groupId },
    include: { user: { select: { id: true, notifyCircleWeekly: true } } },
  });
  const memberIds = new Set(members.map((m) => m.userId));
  if (memberIds.size === 0) return;

  const lastWeek = await computeStandings(
    { groupId },
    { limit: 1, userIds: memberIds, resolvedAt: { gte: lastWeekStart, lt: weekStart } },
  );
  const champ = lastWeek[0];
  if (!champ || champ.points <= 0) return;

  const recipients = members.filter((m) => m.user.notifyCircleWeekly);
  if (recipients.length === 0) return;

  await prisma.notification.createMany({
    data: recipients.map((m) => ({
      userId: m.userId,
      groupId,
      type: "CIRCLE_WEEKLY_WINNER",
      message:
        m.userId === champ.userId
          ? `👑 You won "${group.name}" last week (${weekKey}) with +${champ.points} pts! Open the circle to share the weekly table.`
          : `👑 ${champ.displayName} won "${group.name}" last week (${weekKey}) with +${champ.points} pts! Open the circle for this week's race.`,
    })),
  });
}

export async function notifyUser(userId: string, questionId: string, type: NotificationType, message: string): Promise<void> {
  await prisma.notification.create({ data: { userId, questionId, type, message } });
}

/** Notifies followers when a followed user calls a public question right.
 * Respects `notifyResults`, skips private profiles, and caps at 3 follow alerts per follower per 24h. */
export async function notifyFollowersOnPublicResolution(
  questionId: string,
  title: string,
  resolution: "YES" | "NO",
): Promise<void> {
  const winners = await prisma.finalPrediction.findMany({
    where: { questionId, direction: resolution },
    include: { user: { select: { id: true, displayName: true, profileVisibility: true } } },
  });
  const visibleWinners = winners.filter((w) => w.user.profileVisibility !== "PRIVATE");
  if (visibleWinners.length === 0) return;

  const winnerIds = visibleWinners.map((w) => w.user.id);
  const follows = await prisma.userFollow.findMany({
    where: { followeeId: { in: winnerIds }, follower: { notifyResults: true } },
    select: { followerId: true, followeeId: true },
  });
  if (follows.length === 0) return;

  const dayAgo = new Date(Date.now() - 24 * 3600_000);
  const recentCounts = await prisma.notification.groupBy({
    by: ["userId"],
    where: { userId: { in: Array.from(new Set(follows.map((f) => f.followerId))) }, type: "FOLLOWED_CALL_RESOLVED", createdAt: { gte: dayAgo } },
    _count: { _all: true },
  });
  const countMap = new Map(recentCounts.map((r) => [r.userId, r._count._all]));
  const nameById = new Map(visibleWinners.map((w) => [w.user.id, w.user.displayName]));

  const data: { userId: string; questionId: string; type: NotificationType; message: string }[] = [];
  const notifiedFollowers = new Set<string>();
  for (const f of follows) {
    if (notifiedFollowers.has(f.followerId)) continue;
    const used = countMap.get(f.followerId) ?? 0;
    if (used >= 3) continue;
    notifiedFollowers.add(f.followerId);
    data.push({
      userId: f.followerId,
      questionId,
      type: "FOLLOWED_CALL_RESOLVED",
      message: `🎯 ${nameById.get(f.followeeId)} called "${title}" right! See the result and call the next one.`,
    });
  }
  if (data.length > 0) await prisma.notification.createMany({ data });
}

export async function notifyAdmins(questionId: string, type: NotificationType, message: string): Promise<void> {
  const admins = await prisma.user.findMany({ where: { role: "ADMIN" }, select: { id: true } });
  if (admins.length === 0) return;

  await prisma.notification.createMany({
    data: admins.map((admin) => ({ userId: admin.id, questionId, type, message })),
  });
}
