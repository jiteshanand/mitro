import crypto from "node:crypto";
import type { FastifyInstance } from "fastify";
import type { AuthResponse } from "@predictor/shared";
import { prisma } from "../lib/prisma.js";
import { redis } from "../lib/redis.js";
import { env } from "../lib/env.js";
import { toPublicUser, generateReferralCode } from "./auth.js";

const STATE_TTL_SECONDS = 300;
const EXCHANGE_TTL_SECONDS = 60;

function oauthStateKey(state: string): string {
  return `oauth:state:${state}`;
}

function oauthExchangeKey(code: string): string {
  return `oauth:exchange:${code}`;
}

function base64url(input: Buffer): string {
  return input.toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

async function issueExchangeCode(userId: string): Promise<string> {
  const code = crypto.randomBytes(24).toString("hex");
  await redis.set(oauthExchangeKey(code), userId, "EX", EXCHANGE_TTL_SECONDS);
  return code;
}

/** Links a provider identity to a Mitro account: reuses an existing link,
 * falls back to matching by email (so a Google sign-in lands on the same
 * account as an earlier password signup with that email), and only creates
 * a brand-new user when neither matches. */
async function findOrCreateOAuthUser(params: {
  provider: "google" | "x";
  providerAccountId: string;
  email: string;
  displayName: string;
}) {
  const existingAccount = await prisma.oAuthAccount.findUnique({
    where: {
      provider_providerAccountId: { provider: params.provider, providerAccountId: params.providerAccountId },
    },
    include: { user: true },
  });
  if (existingAccount) return existingAccount.user;

  const existingUser = await prisma.user.findUnique({ where: { email: params.email } });
  if (existingUser) {
    await prisma.oAuthAccount.create({
      data: { provider: params.provider, providerAccountId: params.providerAccountId, userId: existingUser.id },
    });
    return existingUser;
  }

  return prisma.user.create({
    data: {
      email: params.email,
      displayName: params.displayName,
      referralCode: generateReferralCode(),
      oauthAccounts: {
        create: { provider: params.provider, providerAccountId: params.providerAccountId },
      },
    },
  });
}

export async function oauthRoutes(app: FastifyInstance): Promise<void> {
  app.get("/auth/providers", async () => ({
    google: Boolean(env.googleClientId && env.googleClientSecret),
    x: Boolean(env.xClientId && env.xClientSecret),
  }));

  app.get("/auth/google", async (_request, reply) => {
    if (!env.googleClientId) return reply.code(503).send({ error: "Google login is not configured" });

    const state = crypto.randomBytes(16).toString("hex");
    await redis.set(oauthStateKey(state), "google", "EX", STATE_TTL_SECONDS);

    const url = new URL("https://accounts.google.com/o/oauth2/v2/auth");
    url.searchParams.set("client_id", env.googleClientId);
    url.searchParams.set("redirect_uri", `${env.apiPublicUrl}/auth/google/callback`);
    url.searchParams.set("response_type", "code");
    url.searchParams.set("scope", "openid email profile");
    url.searchParams.set("state", state);
    url.searchParams.set("prompt", "select_account");
    return reply.redirect(url.toString());
  });

  app.get("/auth/google/callback", async (request, reply) => {
    const { code, state, error } = request.query as { code?: string; state?: string; error?: string };
    const loginFailedUrl = `${env.publicWebUrl}/login?oauthError=1`;
    if (error || !code || !state) return reply.redirect(loginFailedUrl);

    const storedProvider = await redis.get(oauthStateKey(state));
    await redis.del(oauthStateKey(state));
    if (storedProvider !== "google" || !env.googleClientId || !env.googleClientSecret) {
      return reply.redirect(loginFailedUrl);
    }

    const tokenRes = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        code,
        client_id: env.googleClientId,
        client_secret: env.googleClientSecret,
        redirect_uri: `${env.apiPublicUrl}/auth/google/callback`,
        grant_type: "authorization_code",
      }),
    });
    if (!tokenRes.ok) return reply.redirect(loginFailedUrl);
    const tokenBody = (await tokenRes.json()) as { access_token: string };

    const userinfoRes = await fetch("https://openidconnect.googleapis.com/v1/userinfo", {
      headers: { Authorization: `Bearer ${tokenBody.access_token}` },
    });
    if (!userinfoRes.ok) return reply.redirect(loginFailedUrl);
    const profile = (await userinfoRes.json()) as { sub: string; email?: string; email_verified?: boolean; name?: string };
    // findOrCreateOAuthUser links by email, so an unverified address could
    // otherwise sign someone straight into another person's password account.
    if (!profile.email || profile.email_verified !== true) return reply.redirect(loginFailedUrl);

    const user = await findOrCreateOAuthUser({
      provider: "google",
      providerAccountId: profile.sub,
      email: profile.email,
      displayName: profile.name ?? profile.email.split("@")[0],
    });

    const exchangeCode = await issueExchangeCode(user.id);
    return reply.redirect(`${env.publicWebUrl}/oauth/callback?code=${exchangeCode}`);
  });

  app.get("/auth/x", async (_request, reply) => {
    if (!env.xClientId) return reply.code(503).send({ error: "X login is not configured" });

    const state = crypto.randomBytes(16).toString("hex");
    const codeVerifier = base64url(crypto.randomBytes(32));
    const codeChallenge = base64url(crypto.createHash("sha256").update(codeVerifier).digest());
    await redis.set(oauthStateKey(state), `x:${codeVerifier}`, "EX", STATE_TTL_SECONDS);

    const url = new URL("https://twitter.com/i/oauth2/authorize");
    url.searchParams.set("client_id", env.xClientId);
    url.searchParams.set("redirect_uri", `${env.apiPublicUrl}/auth/x/callback`);
    url.searchParams.set("response_type", "code");
    url.searchParams.set("scope", "tweet.read users.read");
    url.searchParams.set("state", state);
    url.searchParams.set("code_challenge", codeChallenge);
    url.searchParams.set("code_challenge_method", "S256");
    return reply.redirect(url.toString());
  });

  app.get("/auth/x/callback", async (request, reply) => {
    const { code, state, error } = request.query as { code?: string; state?: string; error?: string };
    const loginFailedUrl = `${env.publicWebUrl}/login?oauthError=1`;
    if (error || !code || !state) return reply.redirect(loginFailedUrl);

    const stored = await redis.get(oauthStateKey(state));
    await redis.del(oauthStateKey(state));
    if (!stored || !stored.startsWith("x:") || !env.xClientId || !env.xClientSecret) {
      return reply.redirect(loginFailedUrl);
    }
    const codeVerifier = stored.slice(2);

    const basicAuth = Buffer.from(`${env.xClientId}:${env.xClientSecret}`).toString("base64");
    const tokenRes = await fetch("https://api.twitter.com/2/oauth2/token", {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
        Authorization: `Basic ${basicAuth}`,
      },
      body: new URLSearchParams({
        code,
        grant_type: "authorization_code",
        client_id: env.xClientId,
        redirect_uri: `${env.apiPublicUrl}/auth/x/callback`,
        code_verifier: codeVerifier,
      }),
    });
    if (!tokenRes.ok) return reply.redirect(loginFailedUrl);
    const tokenBody = (await tokenRes.json()) as { access_token: string };

    const userRes = await fetch("https://api.twitter.com/2/users/me", {
      headers: { Authorization: `Bearer ${tokenBody.access_token}` },
    });
    if (!userRes.ok) return reply.redirect(loginFailedUrl);
    const userBody = (await userRes.json()) as { data: { id: string; name: string; username: string } };

    // Standard X OAuth2 scopes never expose email, so every X-linked account
    // gets a synthetic, unguessable placeholder — fine since these accounts
    // never log in via the email/password form anyway.
    const syntheticEmail = `x-${userBody.data.id}@oauth.mitro.local`;

    const user = await findOrCreateOAuthUser({
      provider: "x",
      providerAccountId: userBody.data.id,
      email: syntheticEmail,
      displayName: userBody.data.name || userBody.data.username,
    });

    const exchangeCode = await issueExchangeCode(user.id);
    return reply.redirect(`${env.publicWebUrl}/oauth/callback?code=${exchangeCode}`);
  });

  app.post("/auth/oauth/exchange", async (request, reply) => {
    const { code } = (request.body ?? {}) as { code?: string };
    if (!code) return reply.code(400).send({ error: "Missing code" });

    const userId = await redis.get(oauthExchangeKey(code));
    if (!userId) return reply.code(400).send({ error: "Invalid or expired code" });
    await redis.del(oauthExchangeKey(code));

    const user = await prisma.user.findUnique({ where: { id: userId } });
    if (!user) return reply.code(400).send({ error: "Invalid or expired code" });

    const accessToken = await reply.jwtSign({ sub: user.id, role: user.role });
    const refreshToken = await reply.refreshJwtSign({ sub: user.id, role: user.role });
    const response: AuthResponse = { accessToken, refreshToken, user: toPublicUser(user) };
    return reply.send(response);
  });
}
