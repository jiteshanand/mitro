import { Redis } from "ioredis";
import { env } from "./env.js";

export const redis = new Redis(env.redisUrl, { lazyConnect: false, maxRetriesPerRequest: 3 });

export function aggregateCacheKey(questionId: string): string {
  return `question:${questionId}:aggregate`;
}

export function ratingCacheKey(questionId: string): string {
  return `question:${questionId}:rating`;
}
