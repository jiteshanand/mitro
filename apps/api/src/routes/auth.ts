import crypto from "node:crypto";
import type { FastifyInstance } from "fastify";
import { registerSchema, loginSchema, type AuthResponse, type PublicUser } from "@predictor/shared";
import { prisma } from "../lib/prisma.js";
import { hashPassword, verifyPassword } from "../lib/password.js";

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

export async function authRoutes(app: FastifyInstance): Promise<void> {
  app.post("/auth/register", async (request, reply) => {
    const body = registerSchema.parse(request.body);

    const existing = await prisma.user.findUnique({ where: { email: body.email } });
    if (existing) {
      return reply.code(409).send({ error: "Email already registered" });
    }

    // A referral code that doesn't resolve to anyone is silently ignored
    // rather than rejected — a stale/garbled ?ref= shouldn't block signup.
    const referrer = body.referredByCode
      ? await prisma.user.findUnique({ where: { referralCode: body.referredByCode }, select: { id: true } })
      : null;

    const user = await prisma.user.create({
      data: {
        email: body.email,
        passwordHash: await hashPassword(body.password),
        displayName: body.displayName,
        referralCode: generateReferralCode(),
        referredByUserId: referrer?.id ?? null,
      },
    });

    const accessToken = await reply.jwtSign({ sub: user.id, role: user.role });
    const refreshToken = await reply.refreshJwtSign({ sub: user.id, role: user.role });

    const response: AuthResponse = { accessToken, refreshToken, user: toPublicUser(user) };
    return reply.code(201).send(response);
  });

  app.post("/auth/login", async (request, reply) => {
    const body = loginSchema.parse(request.body);

    const user = await prisma.user.findUnique({ where: { email: body.email } });
    if (!user || !user.passwordHash) {
      return reply.code(401).send({ error: "Invalid credentials" });
    }
    if (!(await verifyPassword(body.password, user.passwordHash))) {
      return reply.code(401).send({ error: "Invalid credentials" });
    }

    const accessToken = await reply.jwtSign({ sub: user.id, role: user.role });
    const refreshToken = await reply.refreshJwtSign({ sub: user.id, role: user.role });

    const response: AuthResponse = { accessToken, refreshToken, user: toPublicUser(user) };
    return reply.send(response);
  });

  app.post("/auth/refresh", async (request, reply) => {
    try {
      const payload = await request.refreshJwtVerify<{ sub: string }>();
      // Role comes from the DB, not the (long-lived) refresh token, so a
      // demoted admin or deleted account stops getting fresh access tokens.
      const user = await prisma.user.findUnique({ where: { id: payload.sub }, select: { id: true, role: true } });
      if (!user) return reply.code(401).send({ error: "Invalid refresh token" });
      const accessToken = await reply.jwtSign({ sub: user.id, role: user.role });
      return reply.send({ accessToken });
    } catch {
      return reply.code(401).send({ error: "Invalid refresh token" });
    }
  });
}
