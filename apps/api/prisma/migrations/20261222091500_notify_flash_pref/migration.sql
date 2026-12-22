-- Flash-specific notification opt-in/mute preference & FLASH_LIVE notification type
ALTER TYPE "NotificationType" ADD VALUE IF NOT EXISTS 'FLASH_LIVE';

ALTER TABLE "User"
  ADD COLUMN IF NOT EXISTS "notifyFlash" BOOLEAN NOT NULL DEFAULT true;
