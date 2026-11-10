/*
  Warnings:

  - Added the required column `updatedAt` to the `Question` table without a default value. This is not possible if the table is not empty.

*/
-- AlterEnum
ALTER TYPE "NotificationType" ADD VALUE 'QUESTION_WITHDRAWN';

-- AlterEnum
ALTER TYPE "QuestionStatus" ADD VALUE 'WITHDRAWN';

-- AlterTable
ALTER TABLE "Question" ADD COLUMN     "updatedAt" TIMESTAMP(3);
UPDATE "Question" SET "updatedAt" = "createdAt" WHERE "updatedAt" IS NULL;
ALTER TABLE "Question" ALTER COLUMN "updatedAt" SET NOT NULL;
