-- CreateEnum
CREATE TYPE "QuestionType" AS ENUM ('YES_NO', 'AB');

-- AlterTable
ALTER TABLE "Question" ADD COLUMN     "optionA" TEXT,
ADD COLUMN     "optionB" TEXT,
ADD COLUMN     "type" "QuestionType" NOT NULL DEFAULT 'YES_NO';
