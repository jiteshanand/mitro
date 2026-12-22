import Fastify, { type FastifyError } from "fastify";
import cors from "@fastify/cors";
import { ZodError } from "zod";
import { env } from "./lib/env.js";
import { registerAuth } from "./lib/auth-plugin.js";
import { authRoutes } from "./routes/auth.js";
import { oauthRoutes } from "./routes/oauth.js";
import { questionRoutes } from "./routes/questions.js";
import { adminRoutes } from "./routes/admin.js";
import { leaderboardRoutes } from "./routes/leaderboard.js";
import { commentRoutes } from "./routes/comments.js";
import { notificationRoutes } from "./routes/notifications.js";
import { reportRoutes } from "./routes/reports.js";
import { safetyRoutes } from "./routes/safety.js";
import { userRoutes } from "./routes/users.js";
import { shareRoutes } from "./routes/share.js";
import { groupRoutes } from "./routes/groups.js";
import { challengeRoutes } from "./routes/challenges.js";
import { accountRoutes } from "./routes/account.js";
import { aiRoutes } from "./routes/ai.js";
import { mediaRoutes } from "./routes/media.js";
import { settingsRoutes } from "./routes/settings.js";
import { leagueRoutes } from "./routes/leagues.js";
import { eventRoutes } from "./routes/events.js";
import { createSocketServer } from "./ws/socket.js";
import { clientIp } from "./lib/clientIp.js";
import { enforce } from "./lib/rateLimit.js";
import { runClosingSoonSweep } from "./lib/notify.js";

async function main() {
  const app = Fastify({ logger: true });

  app.setErrorHandler((error: FastifyError | ZodError, _request, reply) => {
    if (error instanceof ZodError) {
      return reply.code(400).send({ error: "Validation failed", details: error.flatten() });
    }
    app.log.error(error);
    return reply.code(error.statusCode ?? 500).send({ error: error.message ?? "Internal server error" });
  });

  // Attach Socket.IO to Fastify's underlying http.Server and decorate `io`
  // before registering route plugins, so every encapsulated plugin context
  // (each gets a snapshot of parent decorators at registration time) sees it.
  // app.jwt is only registered further down, but this callback only runs on
  // a client's room-join, long after startup has finished.
  const io = await createSocketServer(app.server, (token) => app.jwt.verify<{ sub: string }>(token));
  app.decorate("io", io);

  await app.register(cors, { origin: env.corsOrigins });

  // Broad per-IP ceiling on everything; auth routes add their own tighter limits.
  app.addHook("onRequest", async (request, reply) => {
    if (request.method === "OPTIONS" || request.url === "/health") return;
    const ip = clientIp(request);
    const write = request.method !== "GET" && request.method !== "HEAD";
    const rule = write
      ? { key: `global:write:${ip}`, limit: 120, windowSeconds: 60 }
      : { key: `global:read:${ip}`, limit: 600, windowSeconds: 60 };
    if (!(await enforce(reply, [rule], "You're doing that too fast. Please slow down and try again shortly."))) {
      return reply;
    }
  });

  await registerAuth(app);
  await app.register(authRoutes);
  await app.register(oauthRoutes);
  await app.register(accountRoutes);
  await app.register(aiRoutes);
  await app.register(questionRoutes);
  await app.register(adminRoutes);
  await app.register(leaderboardRoutes);
  await app.register(commentRoutes);
  await app.register(notificationRoutes);
  await app.register(reportRoutes);
  await app.register(safetyRoutes);
  await app.register(userRoutes);
  await app.register(shareRoutes);
  await app.register(groupRoutes);
  await app.register(challengeRoutes);
  await app.register(mediaRoutes);
  await app.register(settingsRoutes);
  await app.register(leagueRoutes);
  await app.register(eventRoutes);

  app.get("/health", async () => ({ status: "ok" }));

  await app.listen({ port: env.port, host: "0.0.0.0" });

  // Periodic closing-soon notification sweep (every 15 min, capped at max 1/day/user).
  const sweepTimer = setInterval(() => {
    void runClosingSoonSweep().catch((err) => app.log.warn({ err }, "closing-soon sweep failed"));
  }, 15 * 60 * 1000);
  sweepTimer.unref();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
