function required(name: string, fallback?: string): string {
  const value = process.env[name] ?? fallback;
  if (value === undefined) {
    throw new Error(`Missing required env var: ${name}`);
  }
  return value;
}

export const env = {
  port: Number(process.env.PORT ?? 4000),
  databaseUrl: required("DATABASE_URL", "postgresql://predictor:predictor@localhost:5432/predictor"),
  redisUrl: required("REDIS_URL", "redis://localhost:6379"),
  jwtSecret: required("JWT_SECRET", "dev-secret-change-me"),
  jwtRefreshSecret: required("JWT_REFRESH_SECRET", "dev-refresh-secret-change-me"),
  corsOrigins: (process.env.CORS_ORIGIN ?? "http://localhost:5173").split(",").map((s) => s.trim()),
  snapshotThrottleMs: Number(process.env.SNAPSHOT_THROTTLE_MS ?? 10_000),
  foundingMemberLimit: Number(process.env.FOUNDING_MEMBER_LIMIT ?? 100),
  publicWebUrl: process.env.PUBLIC_WEB_URL ?? "http://localhost:5173",
  apiPublicUrl: process.env.API_PUBLIC_URL ?? `http://localhost:${Number(process.env.PORT ?? 4000)}`,
  // Optional — with no Client ID/Secret, Google sign-in is reported as disabled
  // (see GET /auth/providers) rather than crashing startup.
  googleClientId: process.env.GOOGLE_CLIENT_ID,
  googleClientSecret: process.env.GOOGLE_CLIENT_SECRET,
  // Without a Resend key, emails (verification/reset codes) are written to the API log instead.
  resendApiKey: process.env.RESEND_API_KEY,
  emailFrom: process.env.EMAIL_FROM ?? "Mitro <no-reply@mitro.social>",
  // Cloudflare Turnstile. Both unset = bot checks off (local dev).
  turnstileSiteKey: process.env.TURNSTILE_SITE_KEY ?? null,
  turnstileSecretKey: process.env.TURNSTILE_SECRET_KEY,
};
