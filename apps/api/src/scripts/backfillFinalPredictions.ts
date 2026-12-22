import { prisma } from "../lib/prisma.js";
import { lockFinalPredictions } from "../lib/finalPrediction.js";
import { recomputeForecastStatsForQuestion } from "../lib/forecastStats.js";

/**
 * Idempotent backfill: locks FinalPrediction rows for any RESOLVED/DISPUTED
 * questions that have Votes without corresponding FinalPrediction rows, then
 * recomputes PredictionScore and User.resolvedVoteCount/correctPredictionCount/points
 * so Leaderboard, /me qualification, /me stats, and /u/:id profiles match 100%.
 */
async function main() {
  const questions = await prisma.question.findMany({
    where: { status: { in: ["RESOLVED", "DISPUTED"] }, resolution: { not: null } },
    select: {
      id: true,
      title: true,
      _count: { select: { votes: true, finalPredictions: true } },
    },
  });

  const missing = questions.filter((q) => q._count.votes > q._count.finalPredictions);
  console.log(`Found ${missing.length} resolved/disputed question(s) with missing FinalPrediction rows.`);

  for (const q of missing) {
    await prisma.$transaction(async (tx) => {
      await lockFinalPredictions(tx, q.id);
      await recomputeForecastStatsForQuestion(tx, q.id, "RESOLVED");
    });
    console.log(`  Backfilled & recomputed: ${q.id} (${q.title.slice(0, 50)})`);
  }

  console.log("Done.");
}

main()
  .catch((err) => {
    console.error(err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
    process.exit(0);
  });
