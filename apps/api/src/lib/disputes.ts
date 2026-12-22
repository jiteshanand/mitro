import type { Prisma } from "@prisma/client";
import type { DisputeDTO, PublicUser, UpholdDisputeInput, DismissDisputeInput } from "@mitro/shared";
import { prisma } from "./prisma.js";
import { lockQuestionForUpdate, QuestionStateError } from "./concurrency.js";
import { recomputeForecastStatsForQuestion } from "./forecastStats.js";
import { logQuestionEvent } from "./questionEvents.js";
import { notifyQuestionFollowers, notifyResolution } from "./notify.js";
import { emitQuestionResolved, type AppIO } from "../ws/socket.js";

/** Public questions' disputes go to platform admins; a private group
 * question's dispute goes to that group's owner. `scope` picks which set. */
export type DisputeScope = { kind: "public" } | { kind: "group"; groupId: string };

function scopeWhere(scope: DisputeScope): Prisma.QuestionWhereInput {
  return scope.kind === "public" ? { groupId: null } : { groupId: scope.groupId };
}

// referralCode intentionally omitted — see comments.ts' authorToPublic.
function toPublic(u: { id: string; displayName: string; role: "USER" | "ADMIN"; accuracyScore: number | null }): PublicUser {
  return { id: u.id, displayName: u.displayName, role: u.role, accuracyScore: u.accuracyScore, referralCode: null };
}

export async function listOpenDisputes(scope: DisputeScope): Promise<DisputeDTO[]> {
  const disputes = await prisma.dispute.findMany({
    where: { status: "OPEN", question: scopeWhere(scope) },
    include: {
      raisedBy: true,
      question: {
        select: {
          title: true,
          resolution: true,
          type: true,
          optionA: true,
          optionB: true,
          resolutionAudits: {
            orderBy: { createdAt: "desc" },
            take: 1,
            include: { resolver: { select: { displayName: true } } },
          },
        },
      },
    },
    orderBy: { createdAt: "asc" },
  });
  return disputes.map((d) => {
    const audit = d.question.resolutionAudits[0];
    return {
      id: d.id,
      questionId: d.questionId,
      questionTitle: d.question.title,
      outcomes: { type: d.question.type, optionA: d.question.optionA, optionB: d.question.optionB },
      raisedBy: toPublic(d.raisedBy),
      reason: d.reason,
      evidenceUrl: d.evidenceUrl ?? null,
      status: d.status,
      adminNote: d.adminNote,
      currentResolution: d.question.resolution,
      latestAudit: audit
        ? {
            id: audit.id,
            questionId: audit.questionId,
            questionTitle: d.question.title,
            resolverId: audit.resolverId,
            resolverName: audit.resolver.displayName,
            outcome: audit.outcome as "YES" | "NO" | "VOID",
            previousOutcome: audit.previousOutcome,
            evidence: audit.evidence,
            sourceUrl: audit.sourceUrl,
            sourceDate: audit.sourceDate?.toISOString() ?? null,
            resolverNote: audit.resolverNote,
            disputeId: audit.disputeId,
            createdAt: audit.createdAt.toISOString(),
          }
        : null,
      createdAt: d.createdAt.toISOString(),
      resolvedAt: d.resolvedAt?.toISOString() ?? null,
    };
  });
}

async function loadOpenDispute(disputeId: string, scope: DisputeScope) {
  const dispute = await prisma.dispute.findUnique({ where: { id: disputeId }, include: { question: true } });
  if (!dispute) return null;
  const inScope = scope.kind === "public" ? dispute.question.groupId === null : dispute.question.groupId === scope.groupId;
  if (!inScope) return null;
  if (dispute.status !== "OPEN") throw new QuestionStateError("This dispute has already been decided");
  return dispute;
}

/** Returns false if the dispute doesn't exist within `scope`; throws
 * QuestionStateError if it was already decided (including by a concurrent
 * decision that won the question lock first). */
export async function upholdDispute(
  io: AppIO,
  disputeId: string,
  scope: DisputeScope,
  actorId: string,
  body: UpholdDisputeInput,
): Promise<boolean> {
  const dispute = await loadOpenDispute(disputeId, scope);
  if (!dispute) return false;

  const resolvedAt = new Date();
  await prisma.$transaction(async (tx) => {
    await lockQuestionForUpdate(tx, dispute.questionId);
    const current = await tx.dispute.findUniqueOrThrow({ where: { id: disputeId } });
    if (current.status !== "OPEN") throw new QuestionStateError("This dispute has already been decided");

    await tx.question.update({
      where: { id: dispute.questionId },
      data: {
        status: "RESOLVED",
        resolution: body.resolution,
        resolvedAt,
        resolutionNote: body.note ?? null,
        resolutionSourceUrl: body.sourceUrl ?? null,
        resolvedById: actorId,
      },
    });
    await recomputeForecastStatsForQuestion(tx, dispute.questionId, "DISPUTE_CORRECTION");
    await tx.dispute.update({
      where: { id: disputeId },
      data: { status: "UPHELD", resolvedAt, resolvedById: actorId },
    });
    // The correction itself is the auditable event here — record what the
    // resolution *was* before this overwrites it, not just what it becomes.
    const prior = dispute.question;
    await tx.resolutionAuditLog.create({
      data: {
        questionId: dispute.questionId,
        resolverId: actorId,
        outcome: body.resolution,
        previousOutcome: prior.resolution ?? null,
        evidence: body.note ?? `Corrected to ${body.resolution} after dispute`,
        sourceUrl: body.sourceUrl ?? null,
        sourceDate: resolvedAt,
        disputeId,
      },
    });
    await logQuestionEvent(tx, {
      questionId: dispute.questionId,
      type: "DISPUTE_UPHELD",
      actorId,
      fromStatus: "DISPUTED",
      toStatus: "RESOLVED",
      detail: `Corrected from ${prior.resolution ?? "unset"}${prior.resolutionSourceUrl ? ` (source: ${prior.resolutionSourceUrl})` : ""} to ${body.resolution}${body.sourceUrl ? ` · source: ${body.sourceUrl}` : ""}${body.note ? ` · ${body.note}` : ""}`,
    });
  });

  await prisma.analyticsEvent.create({ data: { name: "re_resolved", questionId: dispute.questionId, userId: actorId } }).catch(() => {});
  emitQuestionResolved(io, { questionId: dispute.questionId, resolution: body.resolution, resolvedAt: resolvedAt.toISOString() });
  await notifyResolution(dispute.questionId, "DISPUTE_RESOLVED", dispute.question, body.resolution, true);
  return true;
}

/** Same contract as upholdDispute. */
export async function dismissDispute(
  disputeId: string,
  scope: DisputeScope,
  actorId: string,
  body: DismissDisputeInput,
): Promise<boolean> {
  const dispute = await loadOpenDispute(disputeId, scope);
  if (!dispute) return false;

  const resolvedAt = new Date();
  await prisma.$transaction(async (tx) => {
    await lockQuestionForUpdate(tx, dispute.questionId);
    const current = await tx.dispute.findUniqueOrThrow({ where: { id: disputeId } });
    if (current.status !== "OPEN") throw new QuestionStateError("This dispute has already been decided");

    await tx.question.update({ where: { id: dispute.questionId }, data: { status: "RESOLVED" } });
    await tx.dispute.update({
      where: { id: disputeId },
      data: { status: "DISMISSED", adminNote: body.adminNote ?? null, resolvedAt, resolvedById: actorId },
    });
    await logQuestionEvent(tx, {
      questionId: dispute.questionId,
      type: "DISPUTE_DISMISSED",
      actorId,
      fromStatus: "DISPUTED",
      toStatus: "RESOLVED",
      detail: body.adminNote ?? "Original resolution upheld as-is",
    });
  });

  await notifyQuestionFollowers(
    dispute.questionId,
    "DISPUTE_RESOLVED",
    `The dispute on "${dispute.question.title}" was reviewed; the original resolution stands.`,
  );
  return true;
}
