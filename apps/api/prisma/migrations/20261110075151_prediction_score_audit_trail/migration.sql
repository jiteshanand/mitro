-- CreateEnum
CREATE TYPE "PredictionScoreReason" AS ENUM ('RESOLVED', 'DISPUTE_CORRECTION');

-- CreateTable
CREATE TABLE "PredictionScore" (
    "id" TEXT NOT NULL,
    "questionId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "direction" "VoteDirection" NOT NULL,
    "confidence" INTEGER NOT NULL,
    "resolution" "Resolution" NOT NULL,
    "brierScore" DOUBLE PRECISION NOT NULL,
    "score" DOUBLE PRECISION NOT NULL,
    "formulaVersion" INTEGER NOT NULL DEFAULT 1,
    "version" INTEGER NOT NULL,
    "reason" "PredictionScoreReason" NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PredictionScore_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "PredictionScore_questionId_idx" ON "PredictionScore"("questionId");

-- CreateIndex
CREATE INDEX "PredictionScore_userId_idx" ON "PredictionScore"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "PredictionScore_questionId_userId_version_key" ON "PredictionScore"("questionId", "userId", "version");

-- AddForeignKey
ALTER TABLE "PredictionScore" ADD CONSTRAINT "PredictionScore_questionId_fkey" FOREIGN KEY ("questionId") REFERENCES "Question"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PredictionScore" ADD CONSTRAINT "PredictionScore_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
