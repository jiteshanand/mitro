import type { Prisma } from "@prisma/client";
import { prisma } from "./prisma.js";

type QuestionEventType =
  | "CREATED"
  | "APPROVED"
  | "REJECTED"
  | "AUTO_CLOSED"
  | "RESOLVED"
  | "DISPUTE_RAISED"
  | "DISPUTE_UPHELD"
  | "DISPUTE_DISMISSED"
  | "WITHDRAWN";

type QuestionStatus = "PENDING" | "OPEN" | "REJECTED" | "CLOSED" | "RESOLVED" | "DISPUTED" | "WITHDRAWN" | "VOID";

/** Appends one row to the question's audit trail. Accepts a transaction
 * client so it can be written atomically alongside the status change it's
 * recording — never called standalone for a state-changing event. */
export async function logQuestionEvent(
  tx: Prisma.TransactionClient | typeof prisma,
  params: {
    questionId: string;
    type: QuestionEventType;
    actorId?: string | null;
    fromStatus?: QuestionStatus | null;
    toStatus: QuestionStatus;
    detail?: string | null;
  },
): Promise<void> {
  await tx.questionEvent.create({
    data: {
      questionId: params.questionId,
      type: params.type,
      actorId: params.actorId ?? null,
      fromStatus: params.fromStatus ?? null,
      toStatus: params.toStatus,
      detail: params.detail ?? null,
    },
  });
}
