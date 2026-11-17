import crypto from "node:crypto";
import { redis } from "./redis.js";
import { env } from "./env.js";
import { codeEmail, sendEmail } from "./email.js";
import { hit } from "./rateLimit.js";

export type CodePurpose = "verify" | "reset";

export const CODE_TTL_MINUTES = 15;
const MAX_ATTEMPTS = 5;

const codeKey = (purpose: CodePurpose, email: string) => `code:${purpose}:${email}`;
const hashCode = (code: string) => crypto.createHmac("sha256", env.jwtSecret).update(code).digest("hex");

/** Emails a fresh 6-digit code (replacing any earlier one). Returns seconds to
 * wait instead when this address has been sent codes too often. */
export async function sendCode(purpose: CodePurpose, email: string): Promise<number> {
  const wait =
    (await hit({ key: `code-send:${purpose}:${email}:min`, limit: 1, windowSeconds: 60 })) ||
    (await hit({ key: `code-send:${purpose}:${email}:hour`, limit: 6, windowSeconds: 3600 }));
  if (wait) return wait;

  const code = crypto.randomInt(0, 1_000_000).toString().padStart(6, "0");
  await redis.set(codeKey(purpose, email), JSON.stringify({ hash: hashCode(code), attempts: 0 }), "EX", CODE_TTL_MINUTES * 60);
  try {
    await sendEmail(codeEmail(purpose, email, code, CODE_TTL_MINUTES));
  } catch (err) {
    console.error(`emailCodes: ${purpose} code to ${email} not delivered`, err);
    // Let the user retry straight away instead of waiting out the per-minute limit.
    await redis.del(`rl:code-send:${purpose}:${email}:min`);
    throw new EmailDeliveryError();
  }
  return 0;
}

export class EmailDeliveryError extends Error {
  readonly statusCode = 503;
  constructor() {
    super("We couldn't send the email just now. Please try again in a few minutes.");
  }
}

export type CodeCheck = "ok" | "invalid" | "expired" | "locked";

/** Single-use: a correct code is consumed; too many wrong guesses burn it. */
export async function checkCode(purpose: CodePurpose, email: string, code: string): Promise<CodeCheck> {
  const key = codeKey(purpose, email);
  const raw = await redis.get(key);
  if (!raw) return "expired";
  const stored = JSON.parse(raw) as { hash: string; attempts: number };

  const matches = crypto.timingSafeEqual(Buffer.from(stored.hash), Buffer.from(hashCode(code)));
  if (matches) {
    await redis.del(key);
    return "ok";
  }
  if (stored.attempts + 1 >= MAX_ATTEMPTS) {
    await redis.del(key);
    return "locked";
  }
  await redis.set(key, JSON.stringify({ ...stored, attempts: stored.attempts + 1 }), "KEEPTTL");
  return "invalid";
}

export const CODE_ERRORS: Record<Exclude<CodeCheck, "ok">, string> = {
  invalid: "That code isn't right. Check the email and try again.",
  expired: "That code has expired. Request a new one.",
  locked: "Too many wrong attempts. Request a new code.",
};
