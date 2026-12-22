import type { ReportTargetType } from "@mitro/shared";
import { prisma } from "./prisma.js";

const AUTO_HIDE_THRESHOLD = Math.max(1, Number(process.env.AUTO_HIDE_THRESHOLD ?? 3));
const AUTO_HIDE_MIN_AGE_MS = Math.max(0, Number(process.env.AUTO_HIDE_MIN_AGE_HOURS ?? 24)) * 3600_000;

/** Returns user IDs blocked either direction relative to viewerId. */
export async function getBlockedUserIds(viewerId: string | null | undefined): Promise<Set<string>> {
  if (!viewerId) return new Set();
  const rows = await prisma.userBlock.findMany({
    where: { OR: [{ blockerId: viewerId }, { blockedId: viewerId }] },
    select: { blockerId: true, blockedId: true },
  });
  const set = new Set<string>();
  for (const r of rows) {
    set.add(r.blockerId === viewerId ? r.blockedId : r.blockerId);
  }
  return set;
}

/** Returns user IDs whose questions/comments should be hidden from viewerId (blocked either way OR muted by viewer). */
export async function getHiddenAuthorIds(viewerId: string | null | undefined): Promise<Set<string>> {
  if (!viewerId) return new Set();
  const [blocked, mutes] = await Promise.all([
    getBlockedUserIds(viewerId),
    prisma.userMute.findMany({ where: { muterId: viewerId }, select: { mutedId: true } }),
  ]);
  for (const m of mutes) blocked.add(m.mutedId);
  return blocked;
}

/** True if either user has blocked the other. */
export async function isBlockedEitherWay(userA: string, userB: string): Promise<boolean> {
  if (userA === userB) return false;
  const row = await prisma.userBlock.findFirst({
    where: {
      OR: [
        { blockerId: userA, blockedId: userB },
        { blockerId: userB, blockedId: userA },
      ],
    },
    select: { id: true },
  });
  return Boolean(row);
}

/** Returns a user-facing suspension error message if the user is currently suspended, otherwise null. */
export async function checkSuspendedError(userId: string): Promise<string | null> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { suspendedUntil: true, suspendedReason: true },
  });
  if (!user?.suspendedUntil) return null;
  if (user.suspendedUntil.getTime() <= Date.now()) return null;
  const isPerm = user.suspendedUntil.getFullYear() >= 2099;
  const untilLabel = isPerm
    ? "permanently"
    : `until ${user.suspendedUntil.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" })}`;
  return `Your account is suspended ${untilLabel}. You can appeal at /rules#appeal.`;
}

/**
 * Checks whether a QUESTION or COMMENT has reached the distinct eligible reporter threshold
 * (default 3 distinct reporters with account age >= 24h and >= 1 call) and auto-hides it pending review.
 * Calls and points on a hidden question are frozen, never deleted.
 */
export async function checkAutoHide(targetType: ReportTargetType, targetId: string): Promise<boolean> {
  if (targetType !== "QUESTION" && targetType !== "COMMENT") return false;

  const pendingReports = await prisma.report.findMany({
    where: { targetType, targetId, status: "PENDING" },
    select: {
      reporterId: true,
      reporter: { select: { createdAt: true, _count: { select: { votes: true } } } },
    },
  });

  const now = Date.now();
  const eligibleReporters = new Set<string>();
  for (const r of pendingReports) {
    const ageOk = now - r.reporter.createdAt.getTime() >= AUTO_HIDE_MIN_AGE_MS;
    const callsOk = AUTO_HIDE_MIN_AGE_MS === 0 || r.reporter._count.votes >= 1;
    if (ageOk && callsOk) eligibleReporters.add(r.reporterId);
  }

  if (eligibleReporters.size < AUTO_HIDE_THRESHOLD) return false;

  const reason = `Auto-hidden pending moderator review (${eligibleReporters.size} reports)`;
  if (targetType === "QUESTION") {
    const q = await prisma.question.findUnique({ where: { id: targetId }, select: { hiddenAt: true, authorId: true, title: true } });
    if (!q || q.hiddenAt) return false;
    await prisma.question.update({ where: { id: targetId }, data: { hiddenAt: new Date(), hiddenReason: reason } });
    await prisma.notification.create({
      data: {
        userId: q.authorId,
        questionId: targetId,
        type: "SYSTEM_NOTICE",
        title: "Hidden pending review",
        message: `Your question "${q.title}" was hidden pending moderator review. Existing calls and points are frozen, not deleted.`,
        deepLink: `/questions/${targetId}`,
      },
    });
  } else {
    const c = await prisma.comment.findUnique({ where: { id: targetId }, select: { hiddenAt: true, userId: true, questionId: true } });
    if (!c || c.hiddenAt) return false;
    await prisma.comment.update({ where: { id: targetId }, data: { hiddenAt: new Date(), hiddenReason: reason } });
    await prisma.notification.create({
      data: {
        userId: c.userId,
        questionId: c.questionId,
        type: "SYSTEM_NOTICE",
        title: "Comment hidden pending review",
        message: "One of your comments was hidden pending moderator review.",
        deepLink: `/questions/${c.questionId}`,
      },
    });
  }

  await prisma.analyticsEvent
    .create({
      data: {
        name: "auto_hide_triggered",
        questionId: targetType === "QUESTION" ? targetId : null,
        meta: { targetType, reporterCount: eligibleReporters.size },
      },
    })
    .catch(() => {});

  return true;
}
