-- CreateEnum
CREATE TYPE "QuestionImageStatus" AS ENUM ('PENDING', 'READY', 'FAILED', 'REMOVED');

-- AlterTable
ALTER TABLE "Question" ADD COLUMN     "imageAttempts" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "imageStatus" "QuestionImageStatus" NOT NULL DEFAULT 'PENDING',
ADD COLUMN     "imageVersion" INTEGER NOT NULL DEFAULT 0;
