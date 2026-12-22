import type { Prisma } from "@prisma/client";
import type {
  Resolution,
  VoteDirection,
  ForecastStatsDTO,
  ForecastBadge,
  CategoryBreakdownEntryDTO,
  CalibrationBucketDTO,
  PredictionScoreReason,
} from "@mitro/shared";
import { resolvedPoints } from "@mitro/shared";
import { prisma } from "./prisma.js";
import { computeAggregate } from "./aggregate.js";
import { getLockedPredictions } from "./finalPrediction.js";

// Bump this whenever the brier->score formula itself changes (not when
// thresholds/badges change) — every PredictionScore row records the version
// that produced it, so past scores stay interpretable even after a change.
const SCORE_FORMULA_VERSION = 2;

type Db = Prisma.TransactionClient | typeof prisma;

const receiptKey = (questionId: string, userId: string) => `${questionId}:${userId}`;

/** Upvotes on each voter's live hot take, keyed by `questionId:userId`. */
export async function loadReceiptUpvotes(db: Db, questionIds: string[]): Promise<Map<string, number>> {
  if (questionIds.length === 0) return new Map();
  const comments = await db.comment.findMany({
    where: { questionId: { in: questionIds }, isHotTake: true, deletedAt: null },
    select: { questionId: true, userId: true, _count: { select: { upvotes: true } } },
  });
  return new Map(comments.map((c) => [receiptKey(c.questionId, c.userId), c._count.upvotes]));
}

export function receiptsFor(receipts: Map<string, number>, questionId: string, userId: string): number {
  return receipts.get(receiptKey(questionId, userId)) ?? 0;
}

/** A DISPUTED question keeps counting on its current resolution until an
 * admin decides the dispute — otherwise raising a dispute would temporarily
 * erase a loss from every score and leaderboard. */
export const SCORED_STATUSES = ["RESOLVED", "DISPUTED"] as const;

export function isScoredStatus(status: string): boolean {
  return (SCORED_STATUSES as readonly string[]).includes(status);
}

/** A direction+confidence vote, read as "probability this resolves YES." */
export function probabilityOfYes(direction: VoteDirection, confidence: number): number {
  return direction === "YES" ? confidence / 100 : (100 - confidence) / 100;
}

/** (predicted probability - actual outcome)^2, actual = 1 for YES, 0 for NO. Lower is better. */
export function brierScore(direction: VoteDirection, confidence: number, resolution: Resolution): number {
  const predicted = probabilityOfYes(direction, confidence);
  const actual = resolution === "YES" ? 1 : 0;
  return (predicted - actual) ** 2;
}

/**
 * The source-of-truth, append-only score record for every voter on one
 * resolved question — direction/confidence come from FinalPrediction, the
 * frozen snapshot taken when the question closed, never from the (by then
 * already-frozen, but not structurally guaranteed) Vote table. Never updates
 * an existing row: a dispute correction adds the next version instead, so
 * the prior scoring decision stays on the record.
 */
async function recordPredictionScoresForQuestion(
  tx: Prisma.TransactionClient,
  questionId: string,
  reason: PredictionScoreReason,
): Promise<void> {
  const question = await tx.question.findUnique({ where: { id: questionId }, select: { resolution: true, flashMinutes: true } });
  if (!question?.resolution) return;
  const resolution = question.resolution;
  const isFlash = Boolean(question.flashMinutes);

  const votes = await getLockedPredictions(tx, questionId);
  const receipts = await loadReceiptUpvotes(tx, [questionId]);

  for (const v of votes) {
    const brier = brierScore(v.direction, v.confidence, resolution);
    const { points, crowdMultiplier } = resolvedPoints({
      direction: v.direction,
      confidence: v.confidence,
      resolution,
      crowdPct: v.crowdPctAtVote,
      receiptUpvotes: receiptsFor(receipts, questionId, v.userId),
      isFlash,
    });
    const latest = await tx.predictionScore.findFirst({
      where: { questionId, userId: v.userId },
      orderBy: { version: "desc" },
      select: { version: true },
    });
    await tx.predictionScore.create({
      data: {
        questionId,
        userId: v.userId,
        direction: v.direction,
        confidence: v.confidence,
        resolution,
        brierScore: brier,
        score: 100 * (1 - brier),
        points,
        crowdMultiplier,
        formulaVersion: SCORE_FORMULA_VERSION,
        version: (latest?.version ?? 0) + 1,
        reason,
      },
    });
  }
}

/**
 * Full recompute (never an incremental blend) of one user's two headline
 * numbers, from every resolved vote they've ever cast. Called after any event
 * that changes a resolution — initial resolve, dispute uphold, dispute
 * dismiss — so a correction is just "run this again," not something that
 * needs undoing. Safe to call from inside the same transaction as the
 * resolution write, since it reads the just-updated Question state.
 */
export async function recomputeUserForecastStats(tx: Prisma.TransactionClient, userId: string): Promise<void> {
  // groupId: null — mirrors computeCreatorScores' rule that a group's activity
  // never feeds the public leaderboard/profile numbers. A user's private
  // group predictions only ever count on that group's own leaderboard.
  const votes = await tx.finalPrediction.findMany({
    where: { userId, question: { status: { in: [...SCORED_STATUSES] }, resolution: { not: null }, groupId: null } },
    select: { questionId: true, direction: true, confidence: true, crowdPctAtVote: true, question: { select: { resolution: true, flashMinutes: true } } },
  });

  if (votes.length === 0) {
    await tx.user.update({
      where: { id: userId },
      data: { accuracyScore: null, resolvedVoteCount: 0, correctPredictionCount: 0, points: 0 },
    });
    return;
  }

  const receipts = await loadReceiptUpvotes(tx, votes.map((v) => v.questionId));
  let brierSum = 0;
  let correct = 0;
  let points = 0;
  for (const v of votes) {
    const resolution = v.question.resolution!;
    brierSum += brierScore(v.direction, v.confidence, resolution);
    if (v.direction === resolution) correct++;
    points += resolvedPoints({
      direction: v.direction,
      confidence: v.confidence,
      resolution,
      crowdPct: v.crowdPctAtVote,
      receiptUpvotes: receiptsFor(receipts, v.questionId, userId),
      isFlash: Boolean(v.question.flashMinutes),
    }).points;
  }

  const avgBrier = brierSum / votes.length;
  await tx.user.update({
    where: { id: userId },
    data: {
      accuracyScore: 100 * (1 - avgBrier),
      resolvedVoteCount: votes.length,
      correctPredictionCount: correct,
      points,
    },
  });
}

/** Recomputes every voter on a question — called once per resolution/correction event. */
export async function recomputeForecastStatsForQuestion(
  tx: Prisma.TransactionClient,
  questionId: string,
  reason: PredictionScoreReason = "RESOLVED",
): Promise<void> {
  await recordPredictionScoresForQuestion(tx, questionId, reason);
  const voters = await tx.finalPrediction.findMany({ where: { questionId }, select: { userId: true } });
  for (const { userId } of voters) {
    await recomputeUserForecastStats(tx, userId);
  }
}

export interface ResolvedOutcomeAccumulator {
  displayName: string;
  correct: number;
  total: number;
  brierSum: number;
  points: number;
  confidenceSum: number;
}

/** Live aggregation (not read from the stored per-user fields) so it can be
 * scoped — to a time window, a group, or a category — in ways the stored
 * all-time fields can't be. Shared by the weekly, group, and category
 * leaderboards. */
export async function computeResolvedOutcomes(where: {
  resolvedAt?: { gte?: Date; lt?: Date };
  groupId?: string;
  category?: string;
  leagueId?: string;
  flashOnly?: boolean;
}): Promise<Map<string, ResolvedOutcomeAccumulator>> {
  const questions = await prisma.question.findMany({
    where: {
      status: { in: [...SCORED_STATUSES] },
      resolution: { not: null },
      groupId: where.groupId ?? null,
      ...(where.resolvedAt ? { resolvedAt: where.resolvedAt } : {}),
      ...(where.category ? { category: where.category } : {}),
      ...(where.leagueId ? { leagueId: where.leagueId } : {}),
      ...(where.flashOnly ? { flashMinutes: { not: null } } : {}),
    },
    select: {
      id: true,
      resolution: true,
      flashMinutes: true,
      finalPredictions: {
        select: {
          userId: true,
          direction: true,
          confidence: true,
          crowdPctAtVote: true,
          user: { select: { displayName: true } },
        },
      },
      votes: {
        select: {
          userId: true,
          direction: true,
          confidence: true,
          crowdPctAtVote: true,
          user: { select: { displayName: true } },
        },
      },
    },
  });

  const receipts = await loadReceiptUpvotes(prisma, questions.map((q) => q.id));
  const byUser = new Map<string, ResolvedOutcomeAccumulator>();
  for (const q of questions) {
    const scoredVotes = q.finalPredictions.length > 0 ? q.finalPredictions : q.votes;
    for (const vote of scoredVotes) {
      const resolution = q.resolution!;
      const existing = byUser.get(vote.userId);
      const correct = vote.direction === resolution ? 1 : 0;
      const brier = brierScore(vote.direction, vote.confidence, resolution);
      const { points } = resolvedPoints({
        direction: vote.direction,
        confidence: vote.confidence,
        resolution,
        crowdPct: vote.crowdPctAtVote,
        receiptUpvotes: receiptsFor(receipts, q.id, vote.userId),
        isFlash: Boolean(q.flashMinutes),
      });
      if (existing) {
        existing.correct += correct;
        existing.total += 1;
        existing.brierSum += brier;
        existing.points += points;
        existing.confidenceSum += vote.confidence;
      } else {
        byUser.set(vote.userId, {
          displayName: vote.user.displayName,
          correct,
          total: 1,
          brierSum: brier,
          points,
          confidenceSum: vote.confidence,
        });
      }
    }
  }
  return byUser;
}

const CALIBRATION_BUCKET_WIDTH = 10; // 50-59, 60-69, ..., 90-100
const MIN_RESOLVED_FOR_ORACLE = 20;
const ORACLE_FORECAST_SCORE_THRESHOLD = 85;
const MIN_RESOLVED_FOR_DEEP_THINKER = 10;
const DEEP_THINKER_MAX_CALIBRATION_ERROR = 10; // percentage points
const MIN_RESOLVED_FOR_SPECIALIST_CATEGORY = 5;
const SPECIALIST_CATEGORY_ACCURACY_THRESHOLD = 75;
const CONTRARIAN_CROWD_CONSENSUS_CEILING = 30; // crowd gave the user's (correct) side <=30% weight
const CONTRARIAN_MIN_CONFIDENCE = 70; // must be a real conviction call, not a hedge
const CONTRARIAN_MIN_OCCURRENCES = 3;
const HOT_STREAK_MIN_CONSECUTIVE = 5;

/**
 * Every threshold below is a judgment call — the spec names the five badges
 * and requires "measurable eligibility conditions," not exact numbers. These
 * are documented here so they're easy to retune without re-deriving intent:
 * - ORACLE: elite overall calibration, not a hot hand on a handful of votes.
 * - CONTRARIAN: repeatedly right against a crowd that was confidently wrong —
 *   one lucky contrarian call doesn't count, several do.
 * - HOT_STREAK: a real run of consecutive correct calls, not cumulative luck.
 * - DEEP_THINKER: confidence that actually tracks real-world accuracy.
 * - SPECIALIST: proven strength in one category specifically, not overall.
 */
export async function computeForecastDetail(
  userId: string,
  opts?: { excludeGroupQuestions?: boolean },
): Promise<ForecastStatsDTO> {
  // Public callers (another user's profile) get `excludeGroupQuestions: true`
  // — a private group's predictions must never shape a number shown to
  // strangers, even in aggregate form. The self view includes everything.
  const voteWhere = opts?.excludeGroupQuestions ? { userId, question: { groupId: null } } : { userId };

  const [totalPredictions, votes] = await Promise.all([
    prisma.vote.count({ where: voteWhere }),
    prisma.vote.findMany({
      where: voteWhere,
      select: {
        direction: true,
        confidence: true,
        question: {
          select: { id: true, status: true, resolution: true, category: true, resolvedAt: true, closesAt: true },
        },
      },
    }),
  ]);

  const resolvedVotes = votes.filter((v) => isScoredStatus(v.question.status) && v.question.resolution);
  const cancelledPredictions = votes.filter((v) => v.question.status === "REJECTED" || v.question.status === "WITHDRAWN").length;

  let brierSum = 0;
  let correctPredictions = 0;
  const byCategory = new Map<string, { correct: number; total: number }>();
  const byBucket = new Map<number, { confidenceSum: number; correct: number; total: number }>();

  for (const v of resolvedVotes) {
    const resolution = v.question.resolution!;
    const isCorrect = v.direction === resolution;
    brierSum += brierScore(v.direction, v.confidence, resolution);
    if (isCorrect) correctPredictions++;

    const cat = byCategory.get(v.question.category) ?? { correct: 0, total: 0 };
    cat.total += 1;
    if (isCorrect) cat.correct += 1;
    byCategory.set(v.question.category, cat);

    const confidenceTowardPick = v.confidence; // already "how sure of the direction you picked" (50-100)
    const bucketStart = Math.min(90, Math.floor(confidenceTowardPick / CALIBRATION_BUCKET_WIDTH) * CALIBRATION_BUCKET_WIDTH);
    const bucket = byBucket.get(bucketStart) ?? { confidenceSum: 0, correct: 0, total: 0 };
    bucket.confidenceSum += confidenceTowardPick;
    bucket.total += 1;
    if (isCorrect) bucket.correct += 1;
    byBucket.set(bucketStart, bucket);
  }

  const resolvedCount = resolvedVotes.length;
  const accuracyPct = resolvedCount > 0 ? (100 * correctPredictions) / resolvedCount : 0;
  const avgBrier = resolvedCount > 0 ? brierSum / resolvedCount : 0.25;
  const forecastScore = 100 * (1 - avgBrier);

  const categoryBreakdown: CategoryBreakdownEntryDTO[] = Array.from(byCategory.entries())
    .map(([category, c]) => ({
      category,
      resolvedVoteCount: c.total,
      correctCount: c.correct,
      accuracyPct: (100 * c.correct) / c.total,
    }))
    .sort((a, b) => b.resolvedVoteCount - a.resolvedVoteCount);

  const calibration: CalibrationBucketDTO[] = Array.from(byBucket.entries())
    .sort(([a], [b]) => a - b)
    .map(([bucketStart, b]) => ({
      bucketLabel: bucketStart === 90 ? "90-100%" : `${bucketStart}-${bucketStart + 9}%`,
      count: b.total,
      avgConfidence: b.confidenceSum / b.total,
      actualAccuracyPct: (100 * b.correct) / b.total,
    }));

  // --- Badges ---
  const badges: ForecastBadge[] = [];

  if (resolvedCount >= MIN_RESOLVED_FOR_ORACLE && forecastScore >= ORACLE_FORECAST_SCORE_THRESHOLD) {
    badges.push("ORACLE");
  }

  if (resolvedCount >= MIN_RESOLVED_FOR_DEEP_THINKER) {
    const calibrationErrors = calibration.filter((b) => b.count >= 2).map((b) => Math.abs(b.avgConfidence - b.actualAccuracyPct));
    if (calibrationErrors.length > 0) {
      const meanError = calibrationErrors.reduce((a, b) => a + b, 0) / calibrationErrors.length;
      if (meanError <= DEEP_THINKER_MAX_CALIBRATION_ERROR) badges.push("DEEP_THINKER");
    }
  }

  const specialistCategory = categoryBreakdown.find(
    (c) => c.resolvedVoteCount >= MIN_RESOLVED_FOR_SPECIALIST_CATEGORY && c.accuracyPct >= SPECIALIST_CATEGORY_ACCURACY_THRESHOLD,
  );
  if (specialistCategory) badges.push("SPECIALIST");

  // Hot streak — longest run of consecutive correct calls, ordered by resolution time.
  const chronological = [...resolvedVotes].sort(
    (a, b) => (a.question.resolvedAt?.getTime() ?? 0) - (b.question.resolvedAt?.getTime() ?? 0),
  );
  let longestStreak = 0;
  let currentStreak = 0;
  for (const v of chronological) {
    if (v.direction === v.question.resolution) {
      currentStreak += 1;
      longestStreak = Math.max(longestStreak, currentStreak);
    } else {
      currentStreak = 0;
    }
  }
  if (longestStreak >= HOT_STREAK_MIN_CONSECUTIVE) badges.push("HOT_STREAK");

  // Contrarian — correct against a crowd that was confidently on the other side.
  let contrarianHits = 0;
  for (const v of resolvedVotes) {
    const isCorrect = v.direction === v.question.resolution;
    if (!isCorrect || v.confidence < CONTRARIAN_MIN_CONFIDENCE) continue;
    const aggregate = await computeAggregate(v.question.id);
    const crowdProbForUserDirection = v.direction === "YES" ? aggregate.yesWeightedPct : 100 - aggregate.yesWeightedPct;
    if (crowdProbForUserDirection <= CONTRARIAN_CROWD_CONSENSUS_CEILING) contrarianHits++;
  }
  if (contrarianHits >= CONTRARIAN_MIN_OCCURRENCES) badges.push("CONTRARIAN");

  return {
    totalPredictions,
    resolvedPredictions: resolvedCount,
    correctPredictions,
    incorrectPredictions: resolvedCount - correctPredictions,
    cancelledPredictions,
    accuracyPct,
    forecastScore,
    categoryBreakdown,
    calibration,
    badges,
  };
}
