import type { Prisma } from "@prisma/client";

/** Thrown inside a locked transaction to carry a specific rejection message
 * back out to the HTTP response, once the row lock has made a status/
 * deadline re-check final. Callers catch this and reply 400 with .message. */
export class QuestionStateError extends Error {}

/**
 * Acquires a Postgres row lock on one Question for the rest of the
 * enclosing transaction. Every place that either (a) decides whether a vote
 * may still be cast, or (b) closes/resolves a question and freezes its
 * FinalPrediction snapshot, must call this first — that serializes the two
 * sides so a vote can never land after the snapshot was taken, and a
 * snapshot can never be taken while a vote for the same question is
 * mid-flight. Must be called inside `prisma.$transaction`; blocks until any
 * other transaction holding the lock on this row commits or rolls back.
 */
export async function lockQuestionForUpdate(tx: Prisma.TransactionClient, questionId: string): Promise<void> {
  await tx.$queryRaw`SELECT id FROM "Question" WHERE id = ${questionId} FOR UPDATE`;
}
