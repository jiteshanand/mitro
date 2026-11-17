import { env } from "./env.js";

/** Cloudflare Turnstile check. Always passes when no secret is configured (local dev). */
export async function verifyTurnstile(token: string | undefined, ip: string): Promise<boolean> {
  if (!env.turnstileSecretKey) return true;
  if (!token) return false;
  try {
    const res = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
      method: "POST",
      body: new URLSearchParams({ secret: env.turnstileSecretKey, response: token, remoteip: ip }),
    });
    const body = (await res.json()) as { success?: boolean };
    return body.success === true;
  } catch (err) {
    // A Cloudflare outage shouldn't lock everyone out of signing up; rate limits still apply.
    console.warn("turnstile: verification request failed, allowing", err);
    return true;
  }
}
