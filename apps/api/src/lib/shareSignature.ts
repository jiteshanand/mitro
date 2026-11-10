import crypto from "node:crypto";
import { env } from "./env.js";

/** Deterministic, so re-sharing the same prediction always yields the same
 * link. Only the voter themselves can obtain it (via an authenticated
 * endpoint), which is what makes a personal prediction card opt-in rather
 * than readable by anyone who knows a user id. */
export function predictionShareSignature(questionId: string, userId: string): string {
  return crypto.createHmac("sha256", env.jwtSecret).update(`prediction-share:${questionId}:${userId}`).digest("hex").slice(0, 32);
}

export function isValidPredictionShareSignature(questionId: string, userId: string, sig: unknown): boolean {
  if (typeof sig !== "string") return false;
  const expected = Buffer.from(predictionShareSignature(questionId, userId));
  const actual = Buffer.from(sig);
  return expected.length === actual.length && crypto.timingSafeEqual(expected, actual);
}
