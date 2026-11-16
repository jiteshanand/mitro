import { prisma } from "./prisma.js";
import { outcomeLabel, type NotificationType, type QuestionOutcomes } from "@predictor/shared";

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

/** Each voter hears whether *they* called it (the moment most worth sharing);
 * followers who never voted get the plain outcome. */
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

  const correctCount = predictions.filter((p) => p.direction === resolution).length;
  const pctRight = predictions.length > 0 ? Math.round((100 * correctCount) / predictions.length) : 0;
  const outcome = corrected ? `was corrected to ${label(resolution)} after a dispute` : `resolved ${label(resolution)}`;

  const voterIds = new Set(predictions.map((p) => p.userId));
  const data = predictions.map((p) => ({
    userId: p.userId,
    questionId,
    type,
    message:
      p.direction === resolution
        ? `🎯 You called it! "${title}" ${outcome} — you said ${label(p.direction)} at ${p.confidence}%. Only ${pctRight}% got it right. Share your win!`
        : `"${title}" ${outcome}. You said ${label(p.direction)} at ${p.confidence}% — not this time. ${pctRight}% got it right.`,
  }));
  for (const f of follows) {
    if (!voterIds.has(f.userId)) data.push({ userId: f.userId, questionId, type, message: `"${title}" ${outcome}.` });
  }
  if (data.length > 0) await prisma.notification.createMany({ data });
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
