import { prisma } from "./prisma.js";
import { redis, ratingCacheKey } from "./redis.js";
import type { QuestionQuality } from "@predictor/shared";

export async function computeQualityRating(questionId: string): Promise<QuestionQuality> {
  const result = await prisma.questionRating.aggregate({
    where: { questionId },
    _avg: { rating: true },
    _count: { _all: true },
  });

  const quality: QuestionQuality = {
    avgRating: result._avg.rating ?? 0,
    ratingCount: result._count._all,
  };

  await redis.set(ratingCacheKey(questionId), JSON.stringify(quality));
  return quality;
}

export async function getCachedQualityRating(questionId: string): Promise<QuestionQuality> {
  const cached = await redis.get(ratingCacheKey(questionId));
  if (cached) return JSON.parse(cached) as QuestionQuality;
  return computeQualityRating(questionId);
}
