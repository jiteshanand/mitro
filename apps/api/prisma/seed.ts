import { PrismaClient } from "@prisma/client";
import bcrypt from "bcryptjs";

const prisma = new PrismaClient();

async function main() {
  const passwordHash = await bcrypt.hash("password123", 10);

  const admin = await prisma.user.upsert({
    where: { email: "admin@predictor.local" },
    update: {},
    create: {
      email: "admin@predictor.local",
      passwordHash,
      displayName: "Admin",
      role: "ADMIN",
    },
  });

  const alice = await prisma.user.upsert({
    where: { email: "alice@predictor.local" },
    update: {},
    create: { email: "alice@predictor.local", passwordHash, displayName: "Alice" },
  });

  const bob = await prisma.user.upsert({
    where: { email: "bob@predictor.local" },
    update: {},
    create: { email: "bob@predictor.local", passwordHash, displayName: "Bob" },
  });

  const closesAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);

  const question = await prisma.question.create({
    data: {
      title: "Will India's monsoon rainfall exceed the long-period average this year?",
      description:
        "Based on IMD's seasonal forecast, will the June-September monsoon rainfall exceed the long-period average (LPA) for the country as a whole?",
      resolutionCriteria: "Resolves YES if IMD's official end-of-season report states rainfall was above 100% of LPA.",
      category: "Weather",
      status: "OPEN",
      authorId: admin.id,
      closesAt,
    },
  });

  await prisma.vote.create({
    data: { questionId: question.id, userId: alice.id, direction: "YES", confidence: 70 },
  });
  await prisma.vote.create({
    data: { questionId: question.id, userId: bob.id, direction: "NO", confidence: 55 },
  });

  await prisma.aggregateSnapshot.create({
    data: { questionId: question.id, yesWeightedPct: (70 / (70 + 55)) * 100, totalVotes: 2 },
  });

  console.log("Seed complete. Sample accounts (password: password123):");
  console.log("  admin@predictor.local (ADMIN)");
  console.log("  alice@predictor.local");
  console.log("  bob@predictor.local");
}

main()
  .catch((err) => {
    console.error(err);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
