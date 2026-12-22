-- Admin Resolution Queue: VOID status, source date, internal resolver note, dispute evidence URL, and ResolutionAuditLog

ALTER TYPE "QuestionStatus" ADD VALUE IF NOT EXISTS 'VOID';

ALTER TABLE "Question"
  ADD COLUMN IF NOT EXISTS "resolutionSourceDate" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "resolverNote" TEXT;

ALTER TABLE "Dispute"
  ADD COLUMN IF NOT EXISTS "evidenceUrl" TEXT;

CREATE TABLE IF NOT EXISTS "ResolutionAuditLog" (
  "id" TEXT NOT NULL,
  "questionId" TEXT NOT NULL,
  "resolverId" TEXT NOT NULL,
  "outcome" TEXT NOT NULL,
  "previousOutcome" TEXT,
  "evidence" TEXT NOT NULL,
  "sourceUrl" TEXT,
  "sourceDate" TIMESTAMP(3),
  "resolverNote" TEXT,
  "disputeId" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "ResolutionAuditLog_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "ResolutionAuditLog_questionId_createdAt_idx" ON "ResolutionAuditLog"("questionId", "createdAt");
CREATE INDEX IF NOT EXISTS "ResolutionAuditLog_createdAt_idx" ON "ResolutionAuditLog"("createdAt");

ALTER TABLE "ResolutionAuditLog"
  ADD CONSTRAINT "ResolutionAuditLog_questionId_fkey" FOREIGN KEY ("questionId") REFERENCES "Question"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "ResolutionAuditLog"
  ADD CONSTRAINT "ResolutionAuditLog_resolverId_fkey" FOREIGN KEY ("resolverId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
