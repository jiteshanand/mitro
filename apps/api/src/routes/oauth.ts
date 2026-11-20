import crypto from "node:crypto";
import type { FastifyInstance } from "fastify";
import type { AuthConfigDTO } from "@predictor/shared";
import { prisma } from "../lib/prisma.js";
import { redis } from "../lib/redis.js";
import { env } from "../lib/env.js";
import { publicUrls } from "../lib/publicUrls.js";
import { clientIp } from "../lib/clientIp.js";
import { enforce } from "../lib/rateLimit.js";
import { aiEnabled } from "../lib/ai.js";
import { riskFlagsFor, recentSignupsFromIp } from "../lib/signupRisk.js";
import { generateReferralCode, issueSession } from "./auth.js";

const STATE_TTL_SECONDS = 300;
const EXCHANGE_TTL_SECONDS = 60;
const GOOGLE = "google";

interface OAuthState {
  /** Must be sent again verbatim in the token exchange. */
  redirectUri: string;
  web: string;
  /** Set when a signed-in user is adding Google to their account rather than logging in. */
  linkUserId?: string;
}

const stateKey = (state: string) => `oauth:state:${state}`;
const exchangeKey = (code: string) => `oauth:exchange:${code}`;
const linkIntentKey = (nonce: string) => `oauth:link:${nonce}`;

async function issueExchangeCode(userId: string): Promise<string> {
  const code = crypto.randomBytes(24).toString("hex");
  await redis.set(exchangeKey(code), userId, "EX", EXCHANGE_TTL_SECONDS);
  return code;
}

async function takeOnce(key: string): Promise<string | null> {
  const [[, value]] = (await redis.multi().get(key).del(key).exec()) as [[null, string | null], unknown];
  return value;
}

interface GoogleProfile {
  sub: string;
  email: string;
  name: string;
}

/** Logs in by provider id, else adopts the account with the same (Google-verified)
 * email, else creates one. */
async function findOrCreateGoogleUser(profile: GoogleProfile, ip: string) {
  const now = new Date();
  const linked = await prisma.oAuthAccount.findUnique({
    where: { provider_providerAccountId: { provider: GOOGLE, providerAccountId: profile.sub } },
    include: { user: true },
  });
  if (linked) {
    await prisma.oAuthAccount.update({ where: { id: linked.id }, data: { lastLoginAt: now, email: profile.email } });
    return linked.user.emailVerifiedAt
      ? linked.user
      : prisma.user.update({ where: { id: linked.userId }, data: { emailVerifiedAt: now } });
  }

  const existing = await prisma.user.findUnique({ where: { email: profile.email } });
  if (existing) {
    return prisma.user.update({
      where: { id: existing.id },
      data: {
        emailVerifiedAt: existing.emailVerifiedAt ?? now,
        // A password set on a never-verified account could belong to whoever
        // typed this address first, not its owner. Google just proved
        // ownership, so that password is dropped.
        ...(existing.emailVerifiedAt ? {} : { passwordHash: null }),
        oauthAccounts: { create: { provider: GOOGLE, providerAccountId: profile.sub, email: profile.email, lastLoginAt: now } },
      },
    });
  }

  const recentFromIp = await recentSignupsFromIp(ip);
  return prisma.user.create({
    data: {
      email: profile.email,
      emailVerifiedAt: now,
      displayName: profile.name.slice(0, 40),
      referralCode: generateReferralCode(),
      signupIp: ip,
      riskFlags: riskFlagsFor({ email: profile.email, displayName: profile.name, recentSignupsFromIp: recentFromIp }),
      oauthAccounts: { create: { provider: GOOGLE, providerAccountId: profile.sub, email: profile.email, lastLoginAt: now } },
    },
  });
}

async function fetchGoogleProfile(code: string, redirectUri: string): Promise<GoogleProfile | null> {
  const tokenRes = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      code,
      client_id: env.googleClientId!,
      client_secret: env.googleClientSecret!,
      redirect_uri: redirectUri,
      grant_type: "authorization_code",
    }),
  });
  if (!tokenRes.ok) return null;
  const { access_token } = (await tokenRes.json()) as { access_token: string };

  const userinfoRes = await fetch("https://openidconnect.googleapis.com/v1/userinfo", {
    headers: { Authorization: `Bearer ${access_token}` },
  });
  if (!userinfoRes.ok) return null;
  const p = (await userinfoRes.json()) as { sub: string; email?: string; email_verified?: boolean; name?: string };
  // Accounts are matched by email, so only a Google-verified address may be trusted.
  if (!p.email || p.email_verified !== true) return null;
  const email = p.email.trim().toLowerCase();
  return { sub: p.sub, email, name: p.name?.trim() || email.split("@")[0] };
}

export async function oauthRoutes(app: FastifyInstance): Promise<void> {
  const googleEnabled = () => Boolean(env.googleClientId && env.googleClientSecret);

  app.get("/auth/providers", async (): Promise<AuthConfigDTO> => ({
    google: googleEnabled(),
    turnstileSiteKey: env.turnstileSecretKey ? env.turnstileSiteKey : null,
    ai: aiEnabled(),
  }));

  /** One-time ticket for the full-page redirect to /auth/google, which can't carry the Authorization header. */
  app.post("/me/providers/google/link", { preHandler: [app.authenticate] }, async (request, reply) => {
    if (!googleEnabled()) return reply.code(503).send({ error: "Google sign-in is not configured" });
    const nonce = crypto.randomBytes(16).toString("hex");
    await redis.set(linkIntentKey(nonce), request.authUser!.sub, "EX", STATE_TTL_SECONDS);
    return { link: nonce };
  });

  app.get("/auth/google", async (request, reply) => {
    if (!googleEnabled()) return reply.code(503).send({ error: "Google sign-in is not configured" });
    const ip = clientIp(request);
    if (!(await enforce(reply, [{ key: `oauth:ip:${ip}`, limit: 30, windowSeconds: 900 }]))) return;

    const { api, web } = publicUrls(request);
    const { link } = request.query as { link?: string };
    const linkUserId = link ? await takeOnce(linkIntentKey(link)) : null;
    if (link && !linkUserId) return reply.redirect(`${web}/me?linkError=expired`);

    const oauthState: OAuthState = { redirectUri: `${api}/auth/google/callback`, web, ...(linkUserId ? { linkUserId } : {}) };
    const state = crypto.randomBytes(16).toString("hex");
    await redis.set(stateKey(state), JSON.stringify(oauthState), "EX", STATE_TTL_SECONDS);

    const url = new URL("https://accounts.google.com/o/oauth2/v2/auth");
    url.searchParams.set("client_id", env.googleClientId!);
    url.searchParams.set("redirect_uri", oauthState.redirectUri);
    url.searchParams.set("response_type", "code");
    url.searchParams.set("scope", "openid email profile");
    url.searchParams.set("state", state);
    url.searchParams.set("prompt", "select_account");
    return reply.redirect(url.toString());
  });

  app.get("/auth/google/callback", async (request, reply) => {
    const { code, state, error } = request.query as { code?: string; state?: string; error?: string };
    const raw = state ? await takeOnce(stateKey(state)) : null;
    if (!raw || !googleEnabled()) return reply.redirect(`${publicUrls(request).web}/login?oauthError=1`);
    const oauthState = JSON.parse(raw) as OAuthState;
    const failed = oauthState.linkUserId ? `${oauthState.web}/me?linkError=failed` : `${oauthState.web}/login?oauthError=1`;
    if (error || !code) return reply.redirect(failed);

    const profile = await fetchGoogleProfile(code, oauthState.redirectUri);
    if (!profile) return reply.redirect(failed);

    if (oauthState.linkUserId) {
      const owner = await prisma.oAuthAccount.findUnique({
        where: { provider_providerAccountId: { provider: GOOGLE, providerAccountId: profile.sub } },
      });
      if (owner && owner.userId !== oauthState.linkUserId) return reply.redirect(`${oauthState.web}/me?linkError=taken`);
      if (!owner) {
        const already = await prisma.oAuthAccount.findUnique({
          where: { userId_provider: { userId: oauthState.linkUserId, provider: GOOGLE } },
        });
        if (already) return reply.redirect(`${oauthState.web}/me?linkError=already`);
        await prisma.oAuthAccount.create({
          data: { provider: GOOGLE, providerAccountId: profile.sub, email: profile.email, userId: oauthState.linkUserId },
        });
      }
      return reply.redirect(`${oauthState.web}/me?linked=google`);
    }

    const user = await findOrCreateGoogleUser(profile, clientIp(request));
    const exchangeCode = await issueExchangeCode(user.id);
    return reply.redirect(`${oauthState.web}/oauth/callback?code=${exchangeCode}`);
  });

  app.post("/auth/oauth/exchange", async (request, reply) => {
    const { code } = (request.body ?? {}) as { code?: string };
    if (!code) return reply.code(400).send({ error: "Missing code" });

    const userId = await takeOnce(exchangeKey(code));
    const user = userId ? await prisma.user.findUnique({ where: { id: userId } }) : null;
    if (!user?.emailVerifiedAt) return reply.code(400).send({ error: "Invalid or expired code" });
    return reply.send(await issueSession(reply, user));
  });
}
