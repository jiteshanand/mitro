import type { FastifyReply } from "fastify";
import { redis } from "./redis.js";

export interface RateRule {
  key: string;
  limit: number;
  windowSeconds: number;
}

/** Fixed-window counter: returns seconds until the window resets when over the limit, else 0. */
export async function hit({ key, limit, windowSeconds }: RateRule): Promise<number> {
  const redisKey = `rl:${key}`;
  const [[, count], , [, ttl]] = (await redis
    .multi()
    .incr(redisKey)
    .expire(redisKey, windowSeconds, "NX")
    .ttl(redisKey)
    .exec()) as [[null, number], [null, number], [null, number]];
  return count > limit ? Math.max(ttl, 1) : 0;
}

/** Counts the request against every rule; on the first one exceeded, replies 429 and returns false. */
export async function enforce(reply: FastifyReply, rules: RateRule[], message?: string): Promise<boolean> {
  for (const rule of rules) {
    const retryAfter = await hit(rule);
    if (retryAfter > 0) {
      reply
        .code(429)
        .header("Retry-After", String(retryAfter))
        .send({ error: message ?? `Too many attempts. Try again in ${formatWait(retryAfter)}.`, retryAfter });
      return false;
    }
  }
  return true;
}

function formatWait(seconds: number): string {
  if (seconds < 60) return `${seconds} seconds`;
  const minutes = Math.ceil(seconds / 60);
  return minutes === 1 ? "a minute" : `${minutes} minutes`;
}
