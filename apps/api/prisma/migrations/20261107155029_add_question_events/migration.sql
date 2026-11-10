-- CreateEnum
CREATE TYPE "QuestionEventType" AS ENUM ('CREATED', 'APPROVED', 'REJECTED', 'AUTO_CLOSED', 'RESOLVED', 'DISPUTE_RAISED', 'DISPUTE_UPHELD', 'DISPUTE_DISMISSED', 'WITHDRAWN');

-- CreateTable
CREATE TABLE "QuestionEvent" (
    "id" TEXT NOT NULL,
    "questionId" TEXT NOT NULL,
    "type" "QuestionEventType" NOT NULL,
    "actorId" TEXT,
    "fromStatus" "QuestionStatus",
    "toStatus" "QuestionStatus" NOT NULL,
    "detail" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "QuestionEvent_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "QuestionEvent_questionId_createdAt_idx" ON "QuestionEvent"("questionId", "createdAt");

-- AddForeignKey
ALTER TABLE "QuestionEvent" ADD CONSTRAINT "QuestionEvent_questionId_fkey" FOREIGN KEY ("questionId") REFERENCES "Question"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "QuestionEvent" ADD CONSTRAINT "QuestionEvent_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
