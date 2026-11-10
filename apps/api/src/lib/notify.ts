import { prisma } from "./prisma.js";
import type { NotificationType } from "@predictor/shared";

export async function notifyQuestionFollowers(
  questionId: string,
  type: NotificationType,
  message: string,
): Promise<void> {
  const [follows, votes] = await Promise.all([
    prisma.questionFollow.findMany({ where: { questionId }, select: { userId: true } }),
    prisma.vote.findMany({ where: { questionId }, select: { userId: true } }),
  ]);

  const userIds = new Set([...follows.map((f) => f.userId), ...votes.map((v) => v.userId)]);
  if (userIds.size === 0) return;

  await prisma.notification.createMany({
    data: Array.from(userIds).map((userId) => ({ userId, questionId, type, message })),
  });
}

export async function notifyUser(userId: string, questionId: string, type: NotificationType, message: string): Promise<void> {
  await prisma.notification.create({ data: { userId, questionId, type, message } });
}

export async function notifyAdmins(questionId: string, type: NotificationType, message: string): Promise<void> {
  const admins = await prisma.user.findMany({ where: { role: "ADMIN" }, select: { id: true } });
  if (admins.length === 0) return;

  await prisma.notification.createMany({
    data: admins.map((admin) => ({ userId: admin.id, questionId, type, message })),
  });
}
