-- Safety: Report snapshots/notes/targets, Block/Mute, Auto-hide, Suspensions & Moderation Audit Log
ALTER TYPE "ReportTargetType" ADD VALUE IF NOT EXISTS 'USER';
ALTER TYPE "ReportTargetType" ADD VALUE IF NOT EXISTS 'GROUP';

DO $$ BEGIN
  CREATE TYPE "ReportReason" AS ENUM (
    'SPAM_SCAM',
    'HARASSMENT_ABUSE',
    'HATE',
    'SEXUAL_CONTENT',
    'MISINFORMATION',
    'IMPERSONATION',
    'ILLEGAL_CONTENT',
    'OTHER'
  );
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE "ModerationActionType" AS ENUM (
    'DISMISS',
    'HIDE',
    'DELETE',
    'WARN',
    'SUSPEND_7D',
    'SUSPEND_PERMANENT',
    'RESTORE'
  );
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

ALTER TABLE "User"
  ADD COLUMN IF NOT EXISTS "suspendedUntil" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "suspendedReason" TEXT;

ALTER TABLE "Question"
  ADD COLUMN IF NOT EXISTS "hiddenAt" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "hiddenReason" TEXT;

ALTER TABLE "Comment"
  ADD COLUMN IF NOT EXISTS "hiddenAt" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "hiddenReason" TEXT;

ALTER TABLE "Report"
  ADD COLUMN IF NOT EXISTS "targetAuthorId" TEXT,
  ADD COLUMN IF NOT EXISTS "note" TEXT,
  ADD COLUMN IF NOT EXISTS "snapshot" JSONB,
  ADD COLUMN IF NOT EXISTS "targetUrl" TEXT,
  ADD COLUMN IF NOT EXISTS "actionTaken" "ModerationActionType",
  ADD COLUMN IF NOT EXISTS "actionNote" TEXT;

CREATE INDEX IF NOT EXISTS "Report_reporterId_createdAt_idx" ON "Report"("reporterId", "createdAt");

CREATE TABLE IF NOT EXISTS "UserBlock" (
  "id" TEXT NOT NULL,
  "blockerId" TEXT NOT NULL,
  "blockedId" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "UserBlock_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "UserBlock_blockerId_fkey" FOREIGN KEY ("blockerId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "UserBlock_blockedId_fkey" FOREIGN KEY ("blockedId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS "UserBlock_blockerId_blockedId_key" ON "UserBlock"("blockerId", "blockedId");
CREATE INDEX IF NOT EXISTS "UserBlock_blockedId_idx" ON "UserBlock"("blockedId");

CREATE TABLE IF NOT EXISTS "UserMute" (
  "id" TEXT NOT NULL,
  "muterId" TEXT NOT NULL,
  "mutedId" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "UserMute_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "UserMute_muterId_fkey" FOREIGN KEY ("muterId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "UserMute_mutedId_fkey" FOREIGN KEY ("mutedId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS "UserMute_muterId_mutedId_key" ON "UserMute"("muterId", "mutedId");
CREATE INDEX IF NOT EXISTS "UserMute_mutedId_idx" ON "UserMute"("mutedId");

CREATE TABLE IF NOT EXISTS "ModerationAuditLog" (
  "id" TEXT NOT NULL,
  "adminId" TEXT NOT NULL,
  "targetType" "ReportTargetType" NOT NULL,
  "targetId" TEXT NOT NULL,
  "targetAuthorId" TEXT,
  "action" "ModerationActionType" NOT NULL,
  "reasonCode" TEXT NOT NULL,
  "note" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ModerationAuditLog_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "ModerationAuditLog_adminId_fkey" FOREIGN KEY ("adminId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "ModerationAuditLog_createdAt_idx" ON "ModerationAuditLog"("createdAt");
CREATE INDEX IF NOT EXISTS "ModerationAuditLog_targetAuthorId_idx" ON "ModerationAuditLog"("targetAuthorId");
