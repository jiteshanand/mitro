import { describe, it, expect, afterAll } from "vitest";
import { prisma } from "./prisma.js";
import { recomputeForecastStatsForQuestion } from "./forecastStats.js";

// Integration-level: PredictionScore is an append-only audit trail written
// inside a real transaction, so it's verified against the real test DB
// rather than mocked — everything created here is torn down in afterAll.
describe("PredictionScore audit trail", () => {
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

  it("writes one score row on resolution and a new version on a dispute correction", async () => {
    const author = await prisma.user.create({
      data: { email: `ps-author-${Date.now()}@test.local`, displayName: "PS Author" },
    });
    const voter = await prisma.user.create({
      data: { email: `ps-voter-${Date.now()}@test.local`, displayName: "PS Voter" },
    });
    createdUserIds.push(author.id, voter.id);

    const question = await prisma.question.create({
      data: {
        authorId: author.id,
        title: "PredictionScore test question — will this pass?",
        description: "Exercises the score audit trail end to end.",
        resolutionCriteria: "Resolves YES once the test asserts successfully.",
        category: "Test",
        status: "OPEN",
        closesAt: new Date(Date.now() + 1000),
      },
    });
    createdQuestionId.current = question.id;

    await prisma.vote.create({
      data: { questionId: question.id, userId: voter.id, direction: "YES", confidence: 80 },
    });

    // --- Initial resolution: YES, voter was right at 80% confidence ---
    await prisma.question.update({ where: { id: question.id }, data: { resolution: "YES", status: "RESOLVED" } });
    await prisma.$transaction((tx) => recomputeForecastStatsForQuestion(tx, question.id, "RESOLVED"));

    const afterResolve = await prisma.predictionScore.findMany({
      where: { questionId: question.id, userId: voter.id },
      orderBy: { version: "asc" },
    });
    expect(afterResolve).toHaveLength(1);
    expect(afterResolve[0]).toMatchObject({
      version: 1,
      reason: "RESOLVED",
      resolution: "YES",
      direction: "YES",
      confidence: 80,
      formulaVersion: 2,
    });
    expect(afterResolve[0].brierScore).toBeCloseTo(0.04, 10); // (0.8 - 1)^2
    expect(afterResolve[0].score).toBeCloseTo(96, 10); // 100 * (1 - 0.04)

    // --- Dispute flips the outcome to NO: a new version is appended, the first is untouched ---
    await prisma.question.update({ where: { id: question.id }, data: { resolution: "NO" } });
    await prisma.$transaction((tx) => recomputeForecastStatsForQuestion(tx, question.id, "DISPUTE_CORRECTION"));

    const afterDispute = await prisma.predictionScore.findMany({
      where: { questionId: question.id, userId: voter.id },
      orderBy: { version: "asc" },
    });
    expect(afterDispute).toHaveLength(2);
    expect(afterDispute[0]).toMatchObject({ version: 1, reason: "RESOLVED", resolution: "YES" }); // unchanged
    expect(afterDispute[1]).toMatchObject({
      version: 2,
      reason: "DISPUTE_CORRECTION",
      resolution: "NO",
      direction: "YES",
      confidence: 80,
    });
    expect(afterDispute[1].brierScore).toBeCloseTo(0.64, 10); // (0.8 - 0)^2
    expect(afterDispute[1].score).toBeCloseTo(36, 10);

    // The live aggregate on User reflects only the current (latest) outcome.
    const updatedVoter = await prisma.user.findUniqueOrThrow({ where: { id: voter.id } });
    expect(updatedVoter.accuracyScore).toBeCloseTo(36, 10);
    expect(updatedVoter.correctPredictionCount).toBe(0);
  });
});
