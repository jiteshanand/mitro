import type { FastifyInstance } from "fastify";
import { onboardingSchema, type AccountDTO } from "@predictor/shared";
import { prisma } from "../lib/prisma.js";
import { sendCode } from "../lib/emailCodes.js";
import { toPublicUser } from "./auth.js";

async function loadAccount(userId: string): Promise<AccountDTO | null> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    include: { oauthAccounts: { orderBy: { createdAt: "asc" } } },
  });
  if (!user) return null;
  return {
    id: user.id,
    email: user.email,
    emailVerified: Boolean(user.emailVerifiedAt),
    hasPassword: Boolean(user.passwordHash),
    providers: user.oauthAccounts.map((a) => ({
      provider: a.provider,
      email: a.email,
      linkedAt: a.createdAt.toISOString(),
      lastLoginAt: a.lastLoginAt?.toISOString() ?? null,
    })),
    displayName: user.displayName,
    preferredLanguage: user.preferredLanguage,
    country: user.country,
    region: user.region,
    interests: user.interests,
    onboarded: Boolean(user.onboardedAt),
    user: toPublicUser(user),
  };
}

export async function accountRoutes(app: FastifyInstance): Promise<void> {
  app.get("/me/account", { preHandler: [app.authenticate] }, async (request, reply) => {
    const account = await loadAccount(request.authUser!.sub);
    if (!account) return reply.code(404).send({ error: "Account not found" });
    return account;
  });

  /** Saves the onboarding profile; also used later to edit it. */
  app.put("/me/profile", { preHandler: [app.authenticate] }, async (request) => {
    const body = onboardingSchema.parse(request.body);
    const userId = request.authUser!.sub;
    const current = await prisma.user.findUniqueOrThrow({ where: { id: userId }, select: { onboardedAt: true } });
    const user = await prisma.user.update({
      where: { id: userId },
      data: {
        displayName: body.displayName,
        preferredLanguage: body.preferredLanguage ?? null,
        country: body.country ?? null,
        region: body.region ?? null,
        interests: [...new Set(body.interests)],
        onboardedAt: current.onboardedAt ?? new Date(),
      },
    });
    return { account: await loadAccount(userId), user: toPublicUser(user) };
  });

  /** Unlinking is refused when it would leave no way to sign in. */
  app.delete("/me/providers/:provider", { preHandler: [app.authenticate] }, async (request, reply) => {
    const { provider } = request.params as { provider: string };
    const userId = request.authUser!.sub;
    const user = await prisma.user.findUniqueOrThrow({
      where: { id: userId },
      select: { passwordHash: true, oauthAccounts: { select: { id: true, provider: true } } },
    });
    const link = user.oauthAccounts.find((a) => a.provider === provider);
    if (!link) return reply.code(404).send({ error: "That sign-in method isn't linked" });
    const remaining = user.oauthAccounts.length - 1 + (user.passwordHash ? 1 : 0);
    if (remaining < 1) {
      return reply.code(400).send({ error: "Set a password first, so you can still log in after unlinking." });
    }
    await prisma.oAuthAccount.delete({ where: { id: link.id } });
    return loadAccount(userId);
  });

  /** Emails a code for setting or changing the password (completed via POST /auth/password/reset). */
  app.post("/me/password/code", { preHandler: [app.authenticate] }, async (request, reply) => {
    const user = await prisma.user.findUniqueOrThrow({ where: { id: request.authUser!.sub }, select: { email: true } });
    const wait = await sendCode("reset", user.email);
    if (wait) return reply.code(429).send({ error: `Wait ${wait} seconds before requesting another code.`, retryAfter: wait });
    return { email: user.email };
  });
}
