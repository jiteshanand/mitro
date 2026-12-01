/**
 * One-off: gives votes cast before forecast points existed a crowd share at
 * vote time, then scores every resolved prediction in points.
 *
 * The crowd share is rebuilt by replaying each question's VoteEvent trail in
 * order, so it is what that voter actually saw (everyone else's latest pick
 * at the moment they chose their final side). Votes with no trail fall back
 * to everyone else's current votes. Only empty fields are filled, so it is
 * safe to re-run.
 *
 *   npx tsx --env-file=.env prisma/backfill-points.ts          # dry run
 *   npx tsx --env-file=.env prisma/backfill-points.ts --apply
 */
import { PrismaClient } from "@prisma/client";
import { crowdShareFor, resolvedPoints } from "@predictor/shared";
import { weighTally, type DirectionTally } from "../src/lib/aggregate.js";
import { loadReceiptUpvotes, receiptsFor, recomputeUserForecastStats } from "../src/lib/forecastStats.js";

const prisma = new PrismaClient();
const apply = process.argv.includes("--apply");

type Pick = { direction: "YES" | "NO"; confidence: number };

function crowdOf(state: Map<string, Pick>, excludeUserId: string, direction: "YES" | "NO"): number {
  const tallies = new Map<"YES" | "NO", DirectionTally>();
  for (const [userId, p] of state) {
    if (userId === excludeUserId) continue;
    const t = tallies.get(p.direction) ?? { direction: p.direction, confidenceSum: 0, voteCount: 0 };
    t.confidenceSum += p.confidence;
    t.voteCount += 1;
    tallies.set(p.direction, t);
  }
  return Math.round(crowdShareFor(direction, weighTally([...tallies.values()]).yesWeightedPct));
}

async function main(): Promise<void> {
  const questions = await prisma.question.findMany({
    where: { votes: { some: {} } },
    select: {
      id: true,
      title: true,
      votes: { select: { id: true, userId: true, direction: true, confidence: true, crowdPctAtVote: true } },
      finalPredictions: { select: { id: true, userId: true, direction: true, crowdPctAtVote: true } },
    },
  });

  let votesFilled = 0;
  let finalsFilled = 0;
  let fromTrail = 0;
  for (const q of questions) {
    const events = await prisma.voteEvent.findMany({
      where: { questionId: q.id },
      orderBy: [{ createdAt: "asc" }, { version: "asc" }],
      select: { userId: true, direction: true, confidence: true },
    });
    const state = new Map<string, Pick>();
    const crowdAt = new Map<string, number>();
    for (const e of events) {
      const prev = state.get(e.userId);
      if (!prev || prev.direction !== e.direction) crowdAt.set(e.userId, crowdOf(state, e.userId, e.direction));
      state.set(e.userId, { direction: e.direction, confidence: e.confidence });
    }
    const current = new Map<string, Pick>(q.votes.map((v) => [v.userId, v]));

    const crowdFor = (userId: string, direction: "YES" | "NO"): number => {
      if (state.get(userId)?.direction === direction && crowdAt.has(userId)) {
        fromTrail++;
        return crowdAt.get(userId)!;
      }
      return crowdOf(current, userId, direction);
    };

    for (const v of q.votes) {
      if (v.crowdPctAtVote !== null) continue;
      const pct = crowdFor(v.userId, v.direction);
      votesFilled++;
      if (apply) await prisma.vote.update({ where: { id: v.id }, data: { crowdPctAtVote: pct } });
    }
    for (const f of q.finalPredictions) {
      if (f.crowdPctAtVote !== null) continue;
      const pct = crowdFor(f.userId, f.direction);
      finalsFilled++;
      if (apply) await prisma.finalPrediction.update({ where: { id: f.id }, data: { crowdPctAtVote: pct } });
    }
  }

  // Points on the latest score row of every resolved prediction.
  const resolved = await prisma.question.findMany({
    where: { resolution: { not: null }, finalPredictions: { some: {} } },
    select: { id: true, title: true, resolution: true, finalPredictions: { select: { userId: true, direction: true, confidence: true, crowdPctAtVote: true } } },
  });
  const receipts = await loadReceiptUpvotes(prisma, resolved.map((q) => q.id));
  let scoreRows = 0;
  const preview: string[] = [];
  for (const q of resolved) {
    for (const f of q.finalPredictions) {
      const latest = await prisma.predictionScore.findFirst({
        where: { questionId: q.id, userId: f.userId },
        orderBy: { version: "desc" },
        select: { id: true, points: true },
      });
      if (!latest || latest.points !== null) continue;
      const crowdPct = f.crowdPctAtVote ?? (await prisma.vote.findUnique({ where: { questionId_userId: { questionId: q.id, userId: f.userId } }, select: { crowdPctAtVote: true } }))?.crowdPctAtVote ?? null;
      const { points, crowdMultiplier } = resolvedPoints({
        direction: f.direction,
        confidence: f.confidence,
        resolution: q.resolution!,
        crowdPct,
        receiptUpvotes: receiptsFor(receipts, q.id, f.userId),
      });
      scoreRows++;
      if (preview.length < 12) preview.push(`  ${points >= 0 ? "+" : ""}${points} pts  ${f.direction} ${f.confidence}%  crowd ${crowdPct ?? "?"}%  · ${q.title.slice(0, 60)}`);
      if (apply) await prisma.predictionScore.update({ where: { id: latest.id }, data: { points, crowdMultiplier } });
    }
  }

  // Also anyone still carrying resolved counts from predictions that no longer exist.
  const voters = [
    ...new Set([
      ...(await prisma.finalPrediction.findMany({ distinct: ["userId"], select: { userId: true } })).map((v) => v.userId),
      ...(await prisma.user.findMany({ where: { resolvedVoteCount: { gt: 0 } }, select: { id: true } })).map((u) => u.id),
    ]),
  ].map((userId) => ({ userId }));
  if (apply) {
    for (const { userId } of voters) {
      await prisma.$transaction((tx) => recomputeUserForecastStats(tx, userId));
    }
  }

  console.log(`${apply ? "Applied" : "Dry run"}:`);
  console.log(`  votes given a crowd share: ${votesFilled} (final predictions: ${finalsFilled}; ${fromTrail} rebuilt from vote history)`);
  console.log(`  resolved predictions scored in points: ${scoreRows}`);
  console.log(`  users whose totals ${apply ? "were" : "will be"} recomputed: ${voters.length}`);
  if (preview.length) console.log(preview.join("\n"));
  if (apply) {
    const top = await prisma.user.findMany({ where: { resolvedVoteCount: { gt: 0 } }, orderBy: { points: "desc" }, take: 8, select: { displayName: true, points: true, resolvedVoteCount: true } });
    console.log("Top points:");
    for (const u of top) console.log(`  ${u.displayName}: ${u.points} pts over ${u.resolvedVoteCount} resolved`);
  }
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
    // forecastStats pulls in the shared Redis client, which would otherwise keep the process alive.
    process.exit();
  });
