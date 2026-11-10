-- CreateEnum
CREATE TYPE "VoteEventType" AS ENUM ('CREATED', 'UPDATED');

-- CreateTable
CREATE TABLE "VoteEvent" (
    "id" TEXT NOT NULL,
    "questionId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "direction" "VoteDirection" NOT NULL,
    "confidence" INTEGER NOT NULL,
    "type" "VoteEventType" NOT NULL,
    "version" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "VoteEvent_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "VoteEvent_questionId_userId_version_idx" ON "VoteEvent"("questionId", "userId", "version");

-- CreateIndex
CREATE INDEX "VoteEvent_userId_createdAt_idx" ON "VoteEvent"("userId", "createdAt");

-- AddForeignKey
ALTER TABLE "VoteEvent" ADD CONSTRAINT "VoteEvent_questionId_fkey" FOREIGN KEY ("questionId") REFERENCES "Question"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VoteEvent" ADD CONSTRAINT "VoteEvent_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
