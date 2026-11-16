-- AlterTable
ALTER TABLE "Comment" ADD COLUMN     "isHotTake" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "Vote" ADD COLUMN     "hotTake" TEXT;
