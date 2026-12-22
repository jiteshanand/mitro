-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "NotificationType" ADD VALUE 'CIRCLE_WEEKLY_WINNER';
ALTER TYPE "NotificationType" ADD VALUE 'MILESTONE_REACHED';

-- AlterTable
ALTER TABLE "Notification" ADD COLUMN     "groupId" TEXT,
ALTER COLUMN "questionId" DROP NOT NULL;

-- AlterTable
ALTER TABLE "User" ADD COLUMN     "notifyCircleWeekly" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "notifyMilestones" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "notifyResults" BOOLEAN NOT NULL DEFAULT true;

-- AddForeignKey
ALTER TABLE "Notification" ADD CONSTRAINT "Notification_groupId_fkey" FOREIGN KEY ("groupId") REFERENCES "Group"("id") ON DELETE CASCADE ON UPDATE CASCADE;
