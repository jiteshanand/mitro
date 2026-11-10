import { describe, it, expect, afterAll } from "vitest";
import { prisma } from "./prisma.js";
import { lockQuestionForUpdate } from "./concurrency.js";

describe("lockQuestionForUpdate", () => {
  const created = { userId: "", questionId: "" };

  afterAll(async () => {
    if (created.questionId) await prisma.question.delete({ where: { id: created.questionId } }).catch(() => undefined);
    if (created.userId) await prisma.user.delete({ where: { id: created.userId } }).catch(() => undefined);
  });

  it("makes a racing vote see the close that won the lock, and reject", async () => {
    const author = await prisma.user.create({
      data: { email: `lock-author-${Date.now()}@test.local`, displayName: "Lock Author" },
    });
    created.userId = author.id;
    const question = await prisma.question.create({
      data: {
        authorId: author.id,
        title: "Concurrency test question — does the lock serialize?",
        description: "Exercises the vote-vs-close row lock.",
        resolutionCriteria: "Resolves YES once the test asserts successfully.",
        category: "Test",
        status: "OPEN",
        closesAt: new Date(Date.now() + 60_000),
      },
    });
    created.questionId = question.id;

    let releaseClose!: () => void;
    const closeHolding = new Promise<void>((r) => (releaseClose = r));
    let closeAcquired!: () => void;
    const closeHasLock = new Promise<void>((r) => (closeAcquired = r));

    const close = prisma.$transaction(async (tx) => {
      await lockQuestionForUpdate(tx, question.id);
      closeAcquired();
      await closeHolding;
      await tx.question.update({ where: { id: question.id }, data: { status: "CLOSED" } });
    });

    await closeHasLock;
    let voteSawStatus: string | null = null;
    const vote = prisma.$transaction(async (tx) => {
      await lockQuestionForUpdate(tx, question.id);
      const current = await tx.question.findUniqueOrThrow({ where: { id: question.id } });
      voteSawStatus = current.status;
    });

    // Give the vote ample time to (wrongly) slip past a non-blocking lock.
    await new Promise((r) => setTimeout(r, 200));
    expect(voteSawStatus).toBeNull();

    releaseClose();
    await Promise.all([close, vote]);
    expect(voteSawStatus).toBe("CLOSED");
  });
});
