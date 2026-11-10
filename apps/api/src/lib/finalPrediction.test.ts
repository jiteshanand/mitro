import { describe, it, expect, afterAll } from "vitest";
import { prisma } from "./prisma.js";
import { lockFinalPredictions, getLockedPredictions } from "./finalPrediction.js";

describe("FinalPrediction snapshot", () => {
  const createdUserIds: string[] = [];
  const createdQuestionId = { current: "" };

  afterAll(async () => {
    if (createdQuestionId.current) {
      await prisma.question.delete({ where: { id: createdQuestionId.current } }).catch(() => undefined);
    }
    for (const id of createdUserIds) {
      await prisma.user.delete({ where: { id } }).catch(() => undefined);
    }
  });

  it("freezes current votes once, then ignores later Vote changes", async () => {
    const author = await prisma.user.create({
      data: { email: `fp-author-${Date.now()}@test.local`, displayName: "FP Author" },
    });
    const voter = await prisma.user.create({
      data: { email: `fp-voter-${Date.now()}@test.local`, displayName: "FP Voter" },
    });
    createdUserIds.push(author.id, voter.id);

    const question = await prisma.question.create({
      data: {
        authorId: author.id,
        title: "FinalPrediction test question — does this lock?",
        description: "Exercises the final-prediction snapshot lock.",
        resolutionCriteria: "Resolves YES once the test asserts successfully.",
        category: "Test",
        status: "OPEN",
        closesAt: new Date(Date.now() + 1000),
      },
    });
    createdQuestionId.current = question.id;

    await prisma.vote.create({
      data: { questionId: question.id, userId: voter.id, direction: "YES", confidence: 70 },
    });

    await lockFinalPredictions(prisma, question.id);
    const firstLock = await prisma.finalPrediction.findMany({ where: { questionId: question.id } });
    expect(firstLock).toHaveLength(1);
    expect(firstLock[0]).toMatchObject({ userId: voter.id, direction: "YES", confidence: 70 });

    // Simulate a hypothetical later mutation of the Vote row (not reachable
    // via the real API once a question has closed, but the snapshot must be
    // immune to it regardless).
    await prisma.vote.update({
      where: { questionId_userId: { questionId: question.id, userId: voter.id } },
      data: { direction: "NO", confidence: 99 },
    });

    await lockFinalPredictions(prisma, question.id);
    const afterRelock = await getLockedPredictions(prisma, question.id);
    expect(afterRelock).toHaveLength(1);
    expect(afterRelock[0]).toMatchObject({ userId: voter.id, direction: "YES", confidence: 70 });
  });
});
