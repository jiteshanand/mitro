import type { FastifyInstance } from "fastify";
import { safetyAppealSchema, type SafetyListDTO } from "@mitro/shared";
import { prisma } from "../lib/prisma.js";

export async function safetyRoutes(app: FastifyInstance): Promise<void> {
  app.get("/safety/blocked", { preHandler: app.authenticate }, async (request) => {
    const userId = request.authUser!.sub;
    const [blocks, mutes] = await Promise.all([
      prisma.userBlock.findMany({
        where: { blockerId: userId },
        include: { blocked: { select: { id: true, displayName: true, username: true } } },
        orderBy: { createdAt: "desc" },
      }),
      prisma.userMute.findMany({
        where: { muterId: userId },
        include: { muted: { select: { id: true, displayName: true, username: true } } },
        orderBy: { createdAt: "desc" },
      }),
    ]);

    const res: SafetyListDTO = {
      blocked: blocks.map((b) => ({
        userId: b.blocked.id,
        displayName: b.blocked.displayName,
        username: b.blocked.username,
        createdAt: b.createdAt.toISOString(),
      })),
      muted: mutes.map((m) => ({
        userId: m.muted.id,
        displayName: m.muted.displayName,
        username: m.muted.username,
        createdAt: m.createdAt.toISOString(),
      })),
    };
    return res;
  });

  app.post("/safety/block/:userId", { preHandler: app.authenticate }, async (request, reply) => {
    const blockerId = request.authUser!.sub;
    const { userId: blockedId } = request.params as { userId: string };
    if (blockerId === blockedId) return reply.code(400).send({ error: "You cannot block yourself" });

    const target = await prisma.user.findUnique({ where: { id: blockedId }, select: { id: true } });
    if (!target) return reply.code(404).send({ error: "User not found" });

    // One-way silent block + remove follows BOTH ways. Blocked user is never notified.
    await prisma.$transaction([
      prisma.userBlock.upsert({
        where: { blockerId_blockedId: { blockerId, blockedId } },
        create: { blockerId, blockedId },
        update: {},
      }),
      prisma.userFollow.deleteMany({
        where: {
          OR: [
            { followerId: blockerId, followeeId: blockedId },
            { followerId: blockedId, followeeId: blockerId },
          ],
        },
      }),
    ]);

    await prisma.analyticsEvent.create({ data: { name: "block_created" } }).catch(() => {});
    return reply.send({ ok: true, blocked: true });
  });

  app.delete("/safety/block/:userId", { preHandler: app.authenticate }, async (request, reply) => {
    const blockerId = request.authUser!.sub;
    const { userId: blockedId } = request.params as { userId: string };
    // Unblock does NOT restore prior follows.
    await prisma.userBlock.deleteMany({ where: { blockerId, blockedId } });
    return reply.send({ ok: true, blocked: false });
  });

  app.post("/safety/mute/:userId", { preHandler: app.authenticate }, async (request, reply) => {
    const muterId = request.authUser!.sub;
    const { userId: mutedId } = request.params as { userId: string };
    if (muterId === mutedId) return reply.code(400).send({ error: "You cannot mute yourself" });

    const target = await prisma.user.findUnique({ where: { id: mutedId }, select: { id: true } });
    if (!target) return reply.code(404).send({ error: "User not found" });

    await prisma.userMute.upsert({
      where: { muterId_mutedId: { muterId, mutedId } },
      create: { muterId, mutedId },
      update: {},
    });

    await prisma.analyticsEvent.create({ data: { name: "mute_created" } }).catch(() => {});
    return reply.send({ ok: true, muted: true });
  });

  app.delete("/safety/mute/:userId", { preHandler: app.authenticate }, async (request, reply) => {
    const muterId = request.authUser!.sub;
    const { userId: mutedId } = request.params as { userId: string };
    await prisma.userMute.deleteMany({ where: { muterId, mutedId } });
    return reply.send({ ok: true, muted: false });
  });

  app.post("/safety/appeal", { preHandler: app.authenticate }, async (request, reply) => {
    const userId = request.authUser!.sub;
    const { message } = safetyAppealSchema.parse(request.body);
    const user = await prisma.user.findUnique({ where: { id: userId }, select: { displayName: true } });
    const admins = await prisma.user.findMany({ where: { role: "ADMIN" }, select: { id: true } });

    if (admins.length > 0) {
      await prisma.notification.createMany({
        data: admins.map((a) => ({
          userId: a.id,
          type: "SYSTEM_NOTICE",
          title: "Moderation appeal submitted",
          message: `${user?.displayName ?? "A user"} submitted an appeal: "${message.slice(0, 180)}"`,
          deepLink: "/admin",
        })),
      });
    }

    await prisma.analyticsEvent.create({ data: { name: "appeal_submitted" } }).catch(() => {});
    return reply.code(201).send({ ok: true, message: "Appeal received — our moderator will review it." });
  });
}
