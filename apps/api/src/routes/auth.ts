import crypto from "node:crypto";
import type { FastifyInstance, FastifyReply } from "fastify";
import {
  registerSchema,
  loginSchema,
  verifyEmailSchema,
  emailOnlySchema,
  resetPasswordSchema,
  type AuthResponse,
  type PublicUser,
  type VerificationRequiredResponse,
} from "@predictor/shared";
import { prisma } from "../lib/prisma.js";
import { hashPassword, verifyPassword } from "../lib/password.js";
import { clientIp } from "../lib/clientIp.js";
import { enforce } from "../lib/rateLimit.js";
import { verifyTurnstile } from "../lib/turnstile.js";
import { sendCode, checkCode, CODE_ERRORS } from "../lib/emailCodes.js";
import {
  isDisposableEmail,
  riskFlagsFor,
  recentSignupsFromIp,
  MAX_SIGNUPS_PER_IP_PER_DAY,
} from "../lib/signupRisk.js";

export function toPublicUser(user: {
  id: string;
  displayName: string;
  role: "USER" | "ADMIN";
  accuracyScore: number | null;
  referralCode: string | null;
}): PublicUser {
  return {
    id: user.id,
    displayName: user.displayName,
    role: user.role,
    accuracyScore: user.accuracyScore,
    referralCode: user.referralCode,
  };
}

export function generateReferralCode(): string {
  return crypto.randomBytes(4).toString("hex");
}

type SessionUser = Parameters<typeof toPublicUser>[0] & { tokenVersion: number; onboardedAt: Date | null };

/** The only place sessions are minted — callers must already have checked the email is verified. */
export async function issueSession(reply: FastifyReply, user: SessionUser): Promise<AuthResponse> {
  const accessToken = await reply.jwtSign({ sub: user.id, role: user.role });
  const refreshToken = await reply.refreshJwtSign({ sub: user.id, role: user.role, ver: user.tokenVersion });
  return { accessToken, refreshToken, user: toPublicUser(user), needsOnboarding: !user.onboardedAt };
}

const MINUTE = 60;

/** Sends a verification code and answers with "verify your email" rather than a session. */
async function requireVerification(reply: FastifyReply, email: string, status: number, error?: string) {
  const wait = await sendCode("verify", email);
  const body: VerificationRequiredResponse & { error?: string; retryAfter?: number } = {
    verificationRequired: true,
    email,
    ...(error ? { error } : {}),
    ...(wait ? { retryAfter: wait } : {}),
  };
  return reply.code(status).send(body);
}

export async function authRoutes(app: FastifyInstance): Promise<void> {
  app.post("/auth/register", async (request, reply) => {
    const ip = clientIp(request);
    if (!(await enforce(reply, [{ key: `register:ip:${ip}`, limit: 8, windowSeconds: 60 * MINUTE }]))) return;
    const body = registerSchema.parse(request.body);

    // Honeypot filled in: answer like a normal signup so the bot learns nothing.
    if (body.website) return reply.code(202).send({ verificationRequired: true, email: body.email });

    if (!(await verifyTurnstile(body.turnstileToken, ip))) {
      return reply.code(400).send({ error: "Bot check failed. Please try again." });
    }
    if (isDisposableEmail(body.email)) {
      return reply.code(400).send({ error: "Please use a permanent email address. Temporary inboxes aren't allowed." });
    }

    const recentFromIp = await recentSignupsFromIp(ip);
    if (recentFromIp >= MAX_SIGNUPS_PER_IP_PER_DAY) {
      return reply.code(429).send({ error: "Too many accounts created from this network today. Try again tomorrow." });
    }

    const existing = await prisma.user.findUnique({ where: { email: body.email } });
    if (existing?.emailVerifiedAt) {
      return reply.code(409).send({ error: "An account with this email already exists. Log in, or reset your password." });
    }

    // A referral code that doesn't resolve to anyone is silently ignored
    // rather than rejected — a stale/garbled ?ref= shouldn't block signup.
    const referrer = body.referredByCode
      ? await prisma.user.findUnique({ where: { referralCode: body.referredByCode }, select: { id: true } })
      : null;

    const data = {
      passwordHash: await hashPassword(body.password),
      displayName: body.displayName,
      signupIp: ip,
      riskFlags: riskFlagsFor({ email: body.email, displayName: body.displayName, recentSignupsFromIp: recentFromIp }),
    };
    // An unverified account proves nothing about who owns the address, so a
    // fresh signup with the same email replaces its password: whoever can
    // read the inbox ends up with the account.
    if (existing) {
      await prisma.user.update({ where: { id: existing.id }, data });
    } else {
      await prisma.user.create({
        data: { ...data, email: body.email, referralCode: generateReferralCode(), referredByUserId: referrer?.id ?? null },
      });
    }

    return requireVerification(reply, body.email, 202);
  });

  app.post("/auth/verify-email", async (request, reply) => {
    const ip = clientIp(request);
    if (!(await enforce(reply, [{ key: `verify:ip:${ip}`, limit: 30, windowSeconds: 15 * MINUTE }]))) return;
    const body = verifyEmailSchema.parse(request.body);

    const user = await prisma.user.findUnique({ where: { email: body.email } });
    if (!user) return reply.code(400).send({ error: CODE_ERRORS.expired });

    const result = await checkCode("verify", body.email, body.code);
    if (result !== "ok") return reply.code(400).send({ error: CODE_ERRORS[result] });

    const verified = user.emailVerifiedAt
      ? user
      : await prisma.user.update({ where: { id: user.id }, data: { emailVerifiedAt: new Date() } });
    return reply.send(await issueSession(reply, verified));
  });

  app.post("/auth/verify-email/resend", async (request, reply) => {
    const ip = clientIp(request);
    if (!(await enforce(reply, [{ key: `resend:ip:${ip}`, limit: 10, windowSeconds: 15 * MINUTE }]))) return;
    const body = emailOnlySchema.parse(request.body);

    const user = await prisma.user.findUnique({ where: { email: body.email }, select: { emailVerifiedAt: true } });
    if (user && !user.emailVerifiedAt) {
      const wait = await sendCode("verify", body.email);
      if (wait) return reply.code(429).send({ error: `Wait ${wait} seconds before requesting another code.`, retryAfter: wait });
    }
    return reply.send({ ok: true });
  });

  app.post("/auth/login", async (request, reply) => {
    const ip = clientIp(request);
    const body = loginSchema.parse(request.body);
    const allowed = await enforce(reply, [
      { key: `login:ip:${ip}`, limit: 30, windowSeconds: 15 * MINUTE },
      { key: `login:email:${body.email}`, limit: 10, windowSeconds: 15 * MINUTE },
    ]);
    if (!allowed) return;

    const user = await prisma.user.findUnique({ where: { email: body.email } });
    if (user && !user.passwordHash) {
      return reply.code(401).send({
        error: "This account signs in with Google. Use Continue with Google, or reset your password to add one.",
      });
    }
    if (!user || !(await verifyPassword(body.password, user.passwordHash!))) {
      return reply.code(401).send({ error: "Incorrect email or password." });
    }
    if (!user.emailVerifiedAt) {
      return requireVerification(reply, user.email, 403, "Verify your email to continue. We've sent you a code.");
    }

    return reply.send(await issueSession(reply, user));
  });

  app.post("/auth/password/forgot", async (request, reply) => {
    const ip = clientIp(request);
    if (!(await enforce(reply, [{ key: `forgot:ip:${ip}`, limit: 6, windowSeconds: 15 * MINUTE }]))) return;
    const body = emailOnlySchema.parse(request.body);
    if (!(await verifyTurnstile(body.turnstileToken, ip))) {
      return reply.code(400).send({ error: "Bot check failed. Please try again." });
    }

    // Same answer whether or not the account exists, so this can't be used to probe for emails.
    const user = await prisma.user.findUnique({ where: { email: body.email }, select: { id: true } });
    if (user) {
      // A delivery failure is logged in sendCode; answering differently here would reveal the account exists.
      await sendCode("reset", body.email).catch(() => {});
    }
    return reply.send({ ok: true });
  });

  app.post("/auth/password/reset", async (request, reply) => {
    const ip = clientIp(request);
    if (!(await enforce(reply, [{ key: `reset:ip:${ip}`, limit: 20, windowSeconds: 15 * MINUTE }]))) return;
    const body = resetPasswordSchema.parse(request.body);

    const user = await prisma.user.findUnique({ where: { email: body.email } });
    if (!user) return reply.code(400).send({ error: CODE_ERRORS.expired });
    const result = await checkCode("reset", body.email, body.code);
    if (result !== "ok") return reply.code(400).send({ error: CODE_ERRORS[result] });

    // Reading the code proves inbox ownership, so this also verifies the email.
    // Bumping tokenVersion signs out every other session.
    const updated = await prisma.user.update({
      where: { id: user.id },
      data: {
        passwordHash: await hashPassword(body.password),
        emailVerifiedAt: user.emailVerifiedAt ?? new Date(),
        tokenVersion: { increment: 1 },
      },
    });
    return reply.send(await issueSession(reply, updated));
  });

  app.post("/auth/refresh", async (request, reply) => {
    try {
      const payload = await request.refreshJwtVerify<{ sub: string; ver?: number }>();
      // Role comes from the DB, not the (long-lived) refresh token, so a
      // demoted admin or deleted account stops getting fresh access tokens.
      const user = await prisma.user.findUnique({
        where: { id: payload.sub },
        select: { id: true, role: true, emailVerifiedAt: true, tokenVersion: true },
      });
      if (!user || !user.emailVerifiedAt || (payload.ver ?? 0) !== user.tokenVersion) {
        return reply.code(401).send({ error: "Invalid refresh token" });
      }
      const accessToken = await reply.jwtSign({ sub: user.id, role: user.role });
      return reply.send({ accessToken });
    } catch {
      return reply.code(401).send({ error: "Invalid refresh token" });
    }
  });
}
