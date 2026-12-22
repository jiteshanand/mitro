import { prisma } from "./prisma.js";
import { addWeeks, istWeekStart, outcomeLabel, type NotificationType, type QuestionOutcomes } from "@mitro/shared";
import { computeStandings } from "./standings.js";
import { getBlockedUserIds, isBlockedEitherWay } from "./safety.js";

const POINT_MILESTONES = [100, 250, 500, 1000] as const;
const CALL_MILESTONES = [5, 10, 25, 50] as const;
const ONE_HOUR_MS = 60 * 60 * 1000;
const ONE_DAY_MS = 24 * 60 * 60 * 1000;

export function defaultNotificationTitle(type: NotificationType): string {
  switch (type) {
    case "QUESTION_RESOLVED":
      return "Result revealed";
    case "QUESTION_WITHDRAWN":
      return "Question voided";
    case "QUESTION_DISPUTED":
      return "Resolution disputed";
    case "DISPUTE_RESOLVED":
      return "Dispute resolved";
    case "QUESTION_APPROVED":
      return "Question approved";
    case "CLOSING_SOON":
      return "Closing soon";
    case "CIRCLE_NEW_QUESTION":
      return "New circle question";
    case "FLASH_LIVE":
      return "⚡ Flash live";
    case "CIRCLE_MEMBER_JOINED":
      return "New circle member";
    case "CIRCLE_WEEKLY_WINNER":
      return "Weekly circle winner";
    case "CIRCLE_NUDGE":
      return "Circle nudge";
    case "NEW_FOLLOWER":
      return "New follower";
    case "CHALLENGE_ACCEPTED":
      return "Challenge accepted";
    case "FOLLOWED_CALL_RESOLVED":
      return "Followed caller won";
    case "MILESTONE_REACHED":
      return "Milestone unlocked";
    case "SYSTEM_NOTICE":
    default:
      return "System update";
  }
}

export function defaultDeepLink(n: {
  questionId?: string | null;
  groupId?: string | null;
  deepLink?: string | null;
}): string {
  if (n.deepLink) return n.deepLink;
  if (n.questionId) return `/questions/${n.questionId}`;
  if (n.groupId) return `/groups/${n.groupId}`;
  return "/me/stats";
}

async function logNotificationCreated(type: NotificationType, count: number, questionId?: string | null): Promise<void> {
  if (count <= 0) return;
  await prisma.analyticsEvent
    .create({
      data: {
        name: "notification_created",
        questionId: questionId ?? null,
        meta: { type, count },
      },
    })
    .catch(() => {});
}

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

  const isSystem = type === "QUESTION_DISPUTED" || type === "DISPUTE_RESOLVED" || type === "QUESTION_APPROVED";
  const allowed = await prisma.user.findMany({
    where: {
      id: { in: userIds },
      notifyInApp: true,
      ...(isSystem ? { notifySystem: true } : { notifyResults: true }),
    },
    select: { id: true },
  });
  if (allowed.length === 0) return;

  const title = defaultNotificationTitle(type);
  const deepLink = `/questions/${questionId}`;
  await prisma.notification.createMany({
    data: allowed.map((u) => ({ userId: u.id, questionId, type, title, message, deepLink })),
  });
  await logNotificationCreated(type, allowed.length, questionId);
}

/** Each voter hears whether *they* called it + exact points earned;
 * followers who never voted get the plain outcome. Respects `notifyInApp` & `notifyResults`. */
export async function notifyResolution(
  questionId: string,
  type: NotificationType,
  question: QuestionOutcomes & { title: string; groupId?: string | null },
  resolution: "YES" | "NO",
  corrected = false,
): Promise<void> {
  const { title } = question;
  const label = (d: "YES" | "NO") => outcomeLabel(question, d);
  const [follows, predictions, scoreRows] = await Promise.all([
    prisma.questionFollow.findMany({ where: { questionId }, select: { userId: true } }),
    prisma.finalPrediction.findMany({ where: { questionId }, select: { userId: true, direction: true, confidence: true } }),
    prisma.predictionScore.findMany({
      where: { questionId },
      orderBy: { version: "desc" },
      select: { userId: true, points: true },
    }),
  ]);

  const pointsByUser = new Map<string, number>();
  for (const s of scoreRows) {
    if (!pointsByUser.has(s.userId) && s.points !== null) pointsByUser.set(s.userId, s.points);
  }

  const candidateIds = Array.from(new Set([...follows.map((f) => f.userId), ...predictions.map((p) => p.userId)]));
  if (candidateIds.length === 0) return;

  // If this is a private circle question, also respect per-circle mute & current membership.
  let mutedOrNonMember = new Set<string>();
  if (question.groupId) {
    const members = await prisma.groupMember.findMany({
      where: { groupId: question.groupId, mutedAt: null },
      select: { userId: true },
    });
    const activeMembers = new Set(members.map((m) => m.userId));
    mutedOrNonMember = new Set(candidateIds.filter((id) => !activeMembers.has(id)));
  }

  const allowedSet = new Set(
    (
      await prisma.user.findMany({
        where: { id: { in: candidateIds }, notifyInApp: true, notifyResults: true },
        select: { id: true },
      })
    )
      .map((u) => u.id)
      .filter((id) => !mutedOrNonMember.has(id)),
  );
  if (allowedSet.size === 0) return;

  const correctCount = predictions.filter((p) => p.direction === resolution).length;
  const pctRight = predictions.length > 0 ? Math.round((100 * correctCount) / predictions.length) : 0;
  const outcome = corrected ? `was corrected to ${label(resolution)} after a dispute` : `resolved ${label(resolution)}`;
  const deepLink = `/questions/${questionId}`;
  const notifTitle = corrected ? "Result corrected" : "Result revealed";

  const voterIds = new Set(predictions.map((p) => p.userId));
  const data: {
    userId: string;
    questionId: string;
    groupId: string | null;
    type: NotificationType;
    title: string;
    message: string;
    deepLink: string;
  }[] = [];

  for (const p of predictions) {
    if (!allowedSet.has(p.userId)) continue;
    const pts = pointsByUser.get(p.userId);
    const ptsTag = pts !== undefined ? ` (${pts >= 0 ? `+${pts}` : pts} pts)` : "";
    data.push({
      userId: p.userId,
      questionId,
      groupId: question.groupId ?? null,
      type,
      title: p.direction === resolution ? "You called it!" : notifTitle,
      deepLink,
      message:
        p.direction === resolution
          ? `🎯 "${title}" ${outcome} — you said ${label(p.direction)}${ptsTag}. ${pctRight}% got it right.`
          : `"${title}" ${outcome} — you said ${label(p.direction)}${ptsTag}. ${pctRight}% got it right.`,
    });
  }
  for (const f of follows) {
    if (!voterIds.has(f.userId) && allowedSet.has(f.userId)) {
      data.push({
        userId: f.userId,
        questionId,
        groupId: question.groupId ?? null,
        type,
        title: notifTitle,
        deepLink,
        message: `"${title}" ${outcome}.`,
      });
    }
  }
  if (data.length > 0) {
    await prisma.notification.createMany({ data });
    await logNotificationCreated(type, data.length, questionId);
  }
}

/** Sends one-time milestone notifications (points or resolved call count) to voters
 * who have `notifyInApp` & `notifyMilestones` enabled. Strictly deduped per milestone. */
export async function notifyMilestonesForVoters(questionId: string): Promise<void> {
  const preds = await prisma.finalPrediction.findMany({ where: { questionId }, select: { userId: true } });
  const userIds = Array.from(new Set(preds.map((p) => p.userId)));
  if (userIds.length === 0) return;

  const users = await prisma.user.findMany({
    where: { id: { in: userIds }, notifyInApp: true, notifyMilestones: true },
    select: { id: true, points: true, resolvedVoteCount: true },
  });
  if (users.length === 0) return;

  const existing = await prisma.notification.findMany({
    where: { userId: { in: users.map((u) => u.id) }, type: "MILESTONE_REACHED" },
    select: { userId: true, message: true },
  });
  const seen = new Set(existing.map((e) => `${e.userId}:${e.message}`));

  const toCreate: { userId: string; type: NotificationType; title: string; message: string; deepLink: string }[] = [];
  for (const u of users) {
    const topPts = [...POINT_MILESTONES].reverse().find((m) => u.points >= m);
    if (topPts) {
      const msg = `🏅 You passed ${topPts} Mitro points!`;
      if (!seen.has(`${u.id}:${msg}`)) {
        seen.add(`${u.id}:${msg}`);
        toCreate.push({ userId: u.id, type: "MILESTONE_REACHED", title: "Milestone unlocked", message: msg, deepLink: "/me/stats" });
      }
    }
    const topCalls = [...CALL_MILESTONES].reverse().find((m) => u.resolvedVoteCount >= m);
    if (topCalls) {
      const msg = `🔥 ${topCalls} resolved predictions on Mitro!`;
      if (!seen.has(`${u.id}:${msg}`)) {
        seen.add(`${u.id}:${msg}`);
        toCreate.push({ userId: u.id, type: "MILESTONE_REACHED", title: "Milestone unlocked", message: msg, deepLink: "/me/stats" });
      }
    }
  }
  if (toCreate.length > 0) {
    await prisma.notification.createMany({ data: toCreate });
    await logNotificationCreated("MILESTONE_REACHED", toCreate.length, questionId);
  }
}

/** Notifies unmuted circle members (with `notifyInApp` & `notifyCircleWeekly`) once per IST week
 * about last week's champion. Deduped by `(groupId, weekKey)`. */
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
    include: { user: { select: { id: true, notifyInApp: true, notifyCircleWeekly: true } } },
  });
  const memberIds = new Set(members.map((m) => m.userId));
  if (memberIds.size === 0) return;

  const lastWeek = await computeStandings(
    { groupId },
    { limit: 1, userIds: memberIds, resolvedAt: { gte: lastWeekStart, lt: weekStart } },
  );
  const champ = lastWeek[0];
  if (!champ || champ.points <= 0) return;

  const recipients = members.filter((m) => !m.mutedAt && m.user.notifyInApp && m.user.notifyCircleWeekly);
  if (recipients.length === 0) return;

  await prisma.notification.createMany({
    data: recipients.map((m) => ({
      userId: m.userId,
      groupId,
      type: "CIRCLE_WEEKLY_WINNER",
      title: `Weekly winner · ${group.name}`,
      deepLink: `/groups/${groupId}`,
      dedupeKey: `circle_weekly:${groupId}:${weekKey}`,
      message:
        m.userId === champ.userId
          ? `👑 You won "${group.name}" last week (${weekKey}) with +${champ.points} pts!`
          : `👑 ${champ.displayName} won "${group.name}" last week (${weekKey}) with +${champ.points} pts!`,
    })),
  });
  await logNotificationCreated("CIRCLE_WEEKLY_WINNER", recipients.length);
}

/** Notifies unmuted circle members (excluding author) when a new circle question is posted.
 * Batches multiple questions in the same circle within 1 hour per recipient. */
export async function notifyCircleNewQuestion(
  groupId: string,
  questionId: string,
  questionTitle: string,
  authorId: string,
  isFlash = false,
): Promise<void> {
  const group = await prisma.group.findUnique({ where: { id: groupId }, select: { id: true, name: true } });
  if (!group) return;

  const members = await prisma.groupMember.findMany({
    where: { groupId, mutedAt: null, userId: { not: authorId } },
    include: { user: { select: { id: true, notifyInApp: true, notifyCircles: true, notifyFlash: true } } },
  });
  const recipients = members.filter(
    (m) => m.user.notifyInApp && m.user.notifyCircles && (!isFlash || m.user.notifyFlash),
  );
  if (recipients.length === 0) return;

  const oneHourAgo = new Date(Date.now() - ONE_HOUR_MS);
  const notifType: NotificationType = isFlash ? "FLASH_LIVE" : "CIRCLE_NEW_QUESTION";
  const dedupeKey = `${isFlash ? "flash_live" : "circle_new_q"}:${groupId}`;
  const recent = await prisma.notification.findMany({
    where: {
      userId: { in: recipients.map((r) => r.userId) },
      dedupeKey,
      readAt: null,
      createdAt: { gte: oneHourAgo },
    },
    select: { id: true, userId: true, message: true },
  });
  const recentByUser = new Map(recent.map((r) => [r.userId, r]));

  const toCreate: {
    userId: string;
    groupId: string;
    questionId: string;
    type: NotificationType;
    title: string;
    message: string;
    deepLink: string;
    dedupeKey: string;
    actorId: string;
  }[] = [];

  for (const r of recipients) {
    const existing = recentByUser.get(r.userId);
    if (existing) {
      const match = existing.message.match(/^(\d+) new questions/);
      const count = match ? Number(match[1]) + 1 : 2;
      await prisma.notification.update({
        where: { id: existing.id },
        data: {
          title: `New questions in ${group.name}`,
          message: `${count} new questions in "${group.name}" — latest: "${questionTitle}"`,
          deepLink: `/groups/${groupId}`,
          createdAt: new Date(),
        },
      });
    } else {
      toCreate.push({
        userId: r.userId,
        groupId,
        questionId,
        type: notifType,
        title: isFlash ? `⚡ Flash live in ${group.name}` : `New question in ${group.name}`,
        message: isFlash
          ? `"${questionTitle}" — live flash room! Make your call before the clock hits zero.`
          : `"${questionTitle}" — make your call before it closes.`,
        deepLink: `/questions/${questionId}`,
        dedupeKey,
        actorId: authorId,
      });
    }
  }
  if (toCreate.length > 0) {
    await prisma.notification.createMany({ data: toCreate });
    await logNotificationCreated(notifType, toCreate.length, questionId);
  }
}

/** Notifies unmuted circle members (excluding joiner) when someone joins.
 * Batches multiple joins in the same circle within 1 hour per recipient. */
export async function notifyCircleMemberJoined(
  groupId: string,
  joinedUserId: string,
  joinedName: string,
): Promise<void> {
  const group = await prisma.group.findUnique({ where: { id: groupId }, select: { id: true, name: true } });
  if (!group) return;

  const members = await prisma.groupMember.findMany({
    where: { groupId, mutedAt: null, userId: { not: joinedUserId } },
    include: { user: { select: { id: true, notifyInApp: true, notifyCircles: true } } },
  });
  const recipients = members.filter((m) => m.user.notifyInApp && m.user.notifyCircles);
  if (recipients.length === 0) return;

  const oneHourAgo = new Date(Date.now() - ONE_HOUR_MS);
  const dedupeKey = `circle_join:${groupId}`;
  const recent = await prisma.notification.findMany({
    where: {
      userId: { in: recipients.map((r) => r.userId) },
      dedupeKey,
      readAt: null,
      createdAt: { gte: oneHourAgo },
    },
    select: { id: true, userId: true, message: true },
  });
  const recentByUser = new Map(recent.map((r) => [r.userId, r]));

  const toCreate: {
    userId: string;
    groupId: string;
    type: NotificationType;
    title: string;
    message: string;
    deepLink: string;
    dedupeKey: string;
    actorId: string;
  }[] = [];

  for (const r of recipients) {
    const existing = recentByUser.get(r.userId);
    if (existing) {
      const match = existing.message.match(/^(\d+) new members/);
      const count = match ? Number(match[1]) + 1 : 2;
      await prisma.notification.update({
        where: { id: existing.id },
        data: {
          title: `New members in ${group.name}`,
          message: `${count} new members joined "${group.name}" (latest: ${joinedName}).`,
          createdAt: new Date(),
        },
      });
    } else {
      toCreate.push({
        userId: r.userId,
        groupId,
        type: "CIRCLE_MEMBER_JOINED",
        title: `New member in ${group.name}`,
        message: `${joinedName} joined "${group.name}".`,
        deepLink: `/groups/${groupId}`,
        dedupeKey,
        actorId: joinedUserId,
      });
    }
  }
  if (toCreate.length > 0) {
    await prisma.notification.createMany({ data: toCreate });
    await logNotificationCreated("CIRCLE_MEMBER_JOINED", toCreate.length);
  }
}

/** Sends an in-app nudge to unmuted circle members who haven't voted on open circle questions yet.
 * Deduped per (circle, day) per recipient so nudges never spam. */
export async function notifyCircleNudge(
  groupId: string,
  senderId: string,
  senderName: string,
): Promise<number> {
  const group = await prisma.group.findUnique({ where: { id: groupId }, select: { id: true, name: true } });
  if (!group) return 0;

  const openQuestions = await prisma.question.findMany({
    where: { groupId, status: "OPEN", closesAt: { gt: new Date() } },
    select: { id: true },
  });
  if (openQuestions.length === 0) return 0;

  const [members, votes] = await Promise.all([
    prisma.groupMember.findMany({
      where: { groupId, mutedAt: null, userId: { not: senderId } },
      include: { user: { select: { id: true, notifyInApp: true, notifyCircles: true } } },
    }),
    prisma.vote.findMany({
      where: { questionId: { in: openQuestions.map((q) => q.id) } },
      select: { userId: true, questionId: true },
    }),
  ]);

  const votesByUser = new Map<string, Set<string>>();
  for (const v of votes) {
    if (!votesByUser.has(v.userId)) votesByUser.set(v.userId, new Set());
    votesByUser.get(v.userId)!.add(v.questionId);
  }

  const dayKey = new Date().toISOString().slice(0, 10);
  const dedupeKey = `circle_nudge:${groupId}:${dayKey}`;

  const senderBlocked = await getBlockedUserIds(senderId);
  const candidates = members.filter(
    (m) =>
      !senderBlocked.has(m.userId) &&
      m.user.notifyInApp &&
      m.user.notifyCircles &&
      (votesByUser.get(m.userId)?.size ?? 0) < openQuestions.length,
  );
  if (candidates.length === 0) return 0;

  const already = new Set(
    (
      await prisma.notification.findMany({
        where: { userId: { in: candidates.map((c) => c.userId) }, dedupeKey },
        select: { userId: true },
      })
    ).map((n) => n.userId),
  );

  const recipients = candidates.filter((c) => !already.has(c.userId));
  if (recipients.length === 0) return 0;

  await prisma.notification.createMany({
    data: recipients.map((r) => ({
      userId: r.userId,
      groupId,
      type: "CIRCLE_NUDGE",
      title: `Nudge from ${group.name}`,
      message: `${senderName} nudged you to make your call in "${group.name}".`,
      deepLink: `/groups/${groupId}`,
      dedupeKey,
      actorId: senderId,
    })),
  });
  await logNotificationCreated("CIRCLE_NUDGE", recipients.length);
  return recipients.length;
}

/** Notifies a user when someone follows them. Respects `notifyInApp`, `notifySocial`, and follower profile privacy. */
export async function notifyNewFollower(
  followerId: string,
  followerName: string,
  followerSlug: string,
  followerIsPrivate: boolean,
  followeeId: string,
): Promise<void> {
  if (followerId === followeeId) return;
  if (await isBlockedEitherWay(followerId, followeeId)) return;
  const followee = await prisma.user.findUnique({
    where: { id: followeeId },
    select: { notifyInApp: true, notifySocial: true },
  });
  if (!followee?.notifyInApp || !followee.notifySocial) return;

  const dedupeKey = `new_follower:${followerId}`;
  const existing = await prisma.notification.findFirst({
    where: { userId: followeeId, dedupeKey, createdAt: { gte: new Date(Date.now() - ONE_DAY_MS) } },
    select: { id: true },
  });
  if (existing) return;

  await prisma.notification.create({
    data: {
      userId: followeeId,
      type: "NEW_FOLLOWER",
      title: "New follower",
      message: followerIsPrivate
        ? "Someone started following your public track record."
        : `${followerName} started following your public track record.`,
      deepLink: followerIsPrivate ? "/me" : `/u/${followerSlug}`,
      dedupeKey,
      actorId: followerId,
    },
  });
  await logNotificationCreated("NEW_FOLLOWER", 1);
}

/** Closing soon sweep:
 * - Called questions closing within 2 hours, OR
 * - Uncalled circle questions closing within 12 hours (today).
 * Strictly capped at max 1 CLOSING_SOON notification per user per 24h. */
export async function runClosingSoonSweep(): Promise<number> {
  const now = new Date();
  const in2h = new Date(now.getTime() + 2 * ONE_HOUR_MS);
  const in12h = new Date(now.getTime() + 12 * ONE_HOUR_MS);
  const dayAgo = new Date(now.getTime() - ONE_DAY_MS);

  const [soonVotedQuestions, soonCircleQuestions] = await Promise.all([
    prisma.question.findMany({
      where: { status: "OPEN", closesAt: { gt: now, lte: in2h } },
      select: { id: true, title: true, groupId: true, votes: { select: { userId: true } } },
    }),
    prisma.question.findMany({
      where: { status: "OPEN", groupId: { not: null }, closesAt: { gt: now, lte: in12h } },
      select: {
        id: true,
        title: true,
        groupId: true,
        group: { select: { name: true, members: { where: { mutedAt: null }, select: { userId: true } } } },
        votes: { select: { userId: true } },
      },
    }),
  ]);

  const candidateByUser = new Map<
    string,
    { questionId: string; groupId: string | null; title: string; message: string; deepLink: string }
  >();

  for (const q of soonCircleQuestions) {
    if (!q.group) continue;
    const voted = new Set(q.votes.map((v) => v.userId));
    for (const m of q.group.members) {
      if (voted.has(m.userId) || candidateByUser.has(m.userId)) continue;
      candidateByUser.set(m.userId, {
        questionId: q.id,
        groupId: q.groupId,
        title: `Closing today · ${q.group.name}`,
        message: `"${q.title}" closes soon — you haven't called it yet.`,
        deepLink: `/questions/${q.id}`,
      });
    }
  }

  for (const q of soonVotedQuestions) {
    for (const v of q.votes) {
      if (candidateByUser.has(v.userId)) continue;
      candidateByUser.set(v.userId, {
        questionId: q.id,
        groupId: q.groupId,
        title: "Closing in under 2 hours",
        message: `"${q.title}" locks soon — review your call before it closes.`,
        deepLink: `/questions/${q.id}`,
      });
    }
  }

  const userIds = Array.from(candidateByUser.keys());
  if (userIds.length === 0) return 0;

  const [eligibleUsers, recentClosing] = await Promise.all([
    prisma.user.findMany({
      where: { id: { in: userIds }, notifyInApp: true, notifyClosingSoon: true },
      select: { id: true },
    }),
    prisma.notification.findMany({
      where: { userId: { in: userIds }, type: "CLOSING_SOON", createdAt: { gte: dayAgo } },
      select: { userId: true },
    }),
  ]);

  const alreadyToday = new Set(recentClosing.map((r) => r.userId));
  const data = eligibleUsers
    .filter((u) => !alreadyToday.has(u.id))
    .map((u) => {
      const c = candidateByUser.get(u.id)!;
      return {
        userId: u.id,
        questionId: c.questionId,
        groupId: c.groupId,
        type: "CLOSING_SOON" as NotificationType,
        title: c.title,
        message: c.message,
        deepLink: c.deepLink,
        dedupeKey: `closing_soon:${now.toISOString().slice(0, 10)}`,
      };
    });

  if (data.length > 0) {
    await prisma.notification.createMany({ data });
    await logNotificationCreated("CLOSING_SOON", data.length);
  }
  return data.length;
}

export async function notifyUser(
  userId: string,
  questionId: string,
  type: NotificationType,
  message: string,
  deepLink?: string,
): Promise<void> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { notifyInApp: true, notifySocial: true, notifySystem: true, notifyResults: true },
  });
  if (!user?.notifyInApp) return;
  if (type === "CHALLENGE_ACCEPTED" && !user.notifySocial) return;
  if ((type === "QUESTION_APPROVED" || type === "SYSTEM_NOTICE") && !user.notifySystem) return;

  await prisma.notification.create({
    data: {
      userId,
      questionId,
      type,
      title: defaultNotificationTitle(type),
      message,
      deepLink: deepLink ?? `/questions/${questionId}`,
    },
  });
  await logNotificationCreated(type, 1, questionId);
}

/** Notifies followers when a followed user calls a public question right.
 * Respects `notifyInApp` & `notifySocial`, skips private profiles, and caps at 3 alerts per follower per 24h. */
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
    where: { followeeId: { in: winnerIds }, follower: { notifyInApp: true, notifySocial: true } },
    select: { followerId: true, followeeId: true },
  });
  if (follows.length === 0) return;

  const dayAgo = new Date(Date.now() - ONE_DAY_MS);
  const recentCounts = await prisma.notification.groupBy({
    by: ["userId"],
    where: {
      userId: { in: Array.from(new Set(follows.map((f) => f.followerId))) },
      type: "FOLLOWED_CALL_RESOLVED",
      createdAt: { gte: dayAgo },
    },
    _count: { _all: true },
  });
  const countMap = new Map(recentCounts.map((r) => [r.userId, r._count._all]));
  const nameById = new Map(visibleWinners.map((w) => [w.user.id, w.user.displayName]));

  const data: {
    userId: string;
    questionId: string;
    type: NotificationType;
    title: string;
    message: string;
    deepLink: string;
    actorId: string;
  }[] = [];
  const notifiedFollowers = new Set<string>();
  for (const f of follows) {
    if (notifiedFollowers.has(f.followerId) || f.followerId === f.followeeId) continue;
    const used = countMap.get(f.followerId) ?? 0;
    if (used >= 3) continue;
    notifiedFollowers.add(f.followerId);
    data.push({
      userId: f.followerId,
      questionId,
      type: "FOLLOWED_CALL_RESOLVED",
      title: "Followed caller won",
      deepLink: `/questions/${questionId}`,
      actorId: f.followeeId,
      message: `🎯 ${nameById.get(f.followeeId)} called "${title}" right!`,
    });
  }
  if (data.length > 0) {
    await prisma.notification.createMany({ data });
    await logNotificationCreated("FOLLOWED_CALL_RESOLVED", data.length, questionId);
  }
}

export async function notifyVoided(
  questionId: string,
  question: { title: string },
  reason: string,
): Promise<void> {
  const votes = await prisma.vote.findMany({
    where: { questionId },
    select: { userId: true },
  });
  const voterIds = [...new Set(votes.map((v) => v.userId))];
  if (voterIds.length === 0) return;

  await prisma.notification.createMany({
    data: voterIds.map((userId) => ({
      userId,
      questionId,
      type: "SYSTEM_NOTICE" as const,
      title: "Question voided",
      message: `"${question.title}" was voided (${reason}). No points were awarded or deducted.`,
      deepLink: `/questions/${questionId}`,
    })),
  });
}

export async function notifyAdmins(questionId: string, type: NotificationType, message: string): Promise<void> {
  const admins = await prisma.user.findMany({ where: { role: "ADMIN", notifyInApp: true }, select: { id: true } });
  if (admins.length === 0) return;

  await prisma.notification.createMany({
    data: admins.map((admin) => ({
      userId: admin.id,
      questionId,
      type,
      title: defaultNotificationTitle(type),
      message,
      deepLink: `/questions/${questionId}`,
    })),
  });
}
