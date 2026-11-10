-- CreateTable
CREATE TABLE "FinalPrediction" (
    "id" TEXT NOT NULL,
    "questionId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "direction" "VoteDirection" NOT NULL,
    "confidence" INTEGER NOT NULL,
    "lockedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "FinalPrediction_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "FinalPrediction_questionId_idx" ON "FinalPrediction"("questionId");

-- CreateIndex
CREATE UNIQUE INDEX "FinalPrediction_questionId_userId_key" ON "FinalPrediction"("questionId", "userId");

-- AddForeignKey
ALTER TABLE "FinalPrediction" ADD CONSTRAINT "FinalPrediction_questionId_fkey" FOREIGN KEY ("questionId") REFERENCES "Question"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FinalPrediction" ADD CONSTRAINT "FinalPrediction_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
