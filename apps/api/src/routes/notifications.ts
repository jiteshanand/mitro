import type { FastifyInstance } from "fastify";
import {
  notificationCategoryOf,
  updateNotificationPrefsSchema,
  type NotificationCategory,
  type NotificationDTO,
  type NotificationPrefsDTO,
  type NotificationsResponse,
} from "@mitro/shared";
import { z } from "zod";
import { prisma } from "../lib/prisma.js";
import { defaultDeepLink, defaultNotificationTitle } from "../lib/notify.js";

const PREFS_SELECT = {
  notifyInApp: true,
  notifyResults: true,
  notifyFlash: true,
  notifyClosingSoon: true,
  notifyCircles: true,
  notifyCircleWeekly: true,
  notifySocial: true,
  notifyMilestones: true,
  notifySystem: true,
  emailDigest: true,
  quietHoursStart: true,
  quietHoursEnd: true,
} as const;

const muteCircleSchema = z.object({ muted: z.boolean() });

export async function notificationRoutes(app: FastifyInstance): Promise<void> {
  app.get("/notifications", { preHandler: app.authenticate }, async (request) => {
    const userId = request.authUser!.sub;
    const { filter, limit } = request.query as { filter?: string; limit?: string };
    const take = Math.min(100, Math.max(10, Number(limit) || 50));

    // Fetch current circle memberships so private circle notifications are never shown to non-members.
    const memberships = await prisma.groupMember.findMany({
      where: { userId },
      select: { groupId: true },
    });
    const memberGroupIds = new Set(memberships.map((m) => m.groupId));

    const [rows, allUnread] = await Promise.all([
      prisma.notification.findMany({
        where: { userId },
        include: { group: { select: { name: true } } },
        orderBy: { createdAt: "desc" },
        take: 120,
      }),
      prisma.notification.findMany({
        where: { userId, readAt: null },
        select: { id: true, groupId: true },
      }),
    ]);

    const visibleRows = rows.filter((n) => !n.groupId || memberGroupIds.has(n.groupId));
    const unreadCount = allUnread.filter((n) => !n.groupId || memberGroupIds.has(n.groupId)).length;

    const filterUpper = filter?.toUpperCase() as NotificationCategory | "ALL" | undefined;
    const filtered = visibleRows
      .filter((n) => {
        if (!filterUpper || filterUpper === "ALL") return true;
        return notificationCategoryOf(n.type) === filterUpper;
      })
      .slice(0, take);

    const notifications: NotificationDTO[] = filtered.map((n) => ({
      id: n.id,
      type: n.type,
      category: notificationCategoryOf(n.type),
      title: n.title || defaultNotificationTitle(n.type),
      questionId: n.questionId,
      groupId: n.groupId,
      groupName: n.group?.name ?? null,
      deepLink: defaultDeepLink(n),
      message: n.message,
      createdAt: n.createdAt.toISOString(),
      readAt: n.readAt?.toISOString() ?? null,
    }));

    const response: NotificationsResponse = { notifications, unreadCount };
    return response;
  });

  app.post("/notifications/:id/read", { preHandler: app.authenticate }, async (request, reply) => {
    const userId = request.authUser!.sub;
    const { id } = request.params as { id: string };

    await prisma.notification.updateMany({
      where: { id, userId, readAt: null },
      data: { readAt: new Date() },
    });

    const memberships = await prisma.groupMember.findMany({ where: { userId }, select: { groupId: true } });
    const memberGroupIds = new Set(memberships.map((m) => m.groupId));
    const unread = await prisma.notification.findMany({ where: { userId, readAt: null }, select: { groupId: true } });
    const unreadCount = unread.filter((n) => !n.groupId || memberGroupIds.has(n.groupId)).length;

    return reply.send({ ok: true, unreadCount });
  });

  app.post("/notifications/read-all", { preHandler: app.authenticate }, async (request, reply) => {
    const userId = request.authUser!.sub;
    await prisma.notification.updateMany({ where: { userId, readAt: null }, data: { readAt: new Date() } });
    return reply.send({ ok: true, unreadCount: 0 });
  });

  app.delete("/notifications/read", { preHandler: app.authenticate }, async (request, reply) => {
    const userId = request.authUser!.sub;
    const deleted = await prisma.notification.deleteMany({
      where: { userId, readAt: { not: null } },
    });
    return reply.send({ ok: true, deletedCount: deleted.count });
  });

  app.get("/notifications/preferences", { preHandler: app.authenticate }, async (request) => {
    const userId = request.authUser!.sub;
    const [user, memberships] = await Promise.all([
      prisma.user.findUnique({ where: { id: userId }, select: PREFS_SELECT }),
      prisma.groupMember.findMany({
        where: { userId },
        include: { group: { select: { id: true, name: true } } },
        orderBy: { joinedAt: "desc" },
      }),
    ]);

    return {
      notifyInApp: user?.notifyInApp ?? true,
      notifyResults: user?.notifyResults ?? true,
      notifyFlash: user?.notifyFlash ?? true,
      notifyClosingSoon: user?.notifyClosingSoon ?? true,
      notifyCircles: user?.notifyCircles ?? true,
      notifyCircleWeekly: user?.notifyCircleWeekly ?? true,
      notifySocial: user?.notifySocial ?? true,
      notifyMilestones: user?.notifyMilestones ?? true,
      notifySystem: user?.notifySystem ?? true,
      emailDigest: user?.emailDigest ?? "OFF",
      quietHoursStart: user?.quietHoursStart ?? "23:00",
      quietHoursEnd: user?.quietHoursEnd ?? "07:00",
      circles: memberships.map((m) => ({
        groupId: m.group.id,
        name: m.group.name,
        muted: m.mutedAt !== null,
      })),
    } satisfies NotificationPrefsDTO;
  });

  app.patch("/notifications/preferences", { preHandler: app.authenticate }, async (request) => {
    const userId = request.authUser!.sub;
    const body = updateNotificationPrefsSchema.parse(request.body);
    const updated = await prisma.user.update({
      where: { id: userId },
      data: {
        ...(body.notifyInApp !== undefined ? { notifyInApp: body.notifyInApp } : {}),
        ...(body.notifyResults !== undefined ? { notifyResults: body.notifyResults } : {}),
        ...(body.notifyFlash !== undefined ? { notifyFlash: body.notifyFlash } : {}),
        ...(body.notifyClosingSoon !== undefined ? { notifyClosingSoon: body.notifyClosingSoon } : {}),
        ...(body.notifyCircles !== undefined ? { notifyCircles: body.notifyCircles } : {}),
        ...(body.notifyCircleWeekly !== undefined ? { notifyCircleWeekly: body.notifyCircleWeekly } : {}),
        ...(body.notifySocial !== undefined ? { notifySocial: body.notifySocial } : {}),
        ...(body.notifyMilestones !== undefined ? { notifyMilestones: body.notifyMilestones } : {}),
        ...(body.notifySystem !== undefined ? { notifySystem: body.notifySystem } : {}),
        ...(body.emailDigest !== undefined ? { emailDigest: body.emailDigest } : {}),
        ...(body.quietHoursStart !== undefined ? { quietHoursStart: body.quietHoursStart } : {}),
        ...(body.quietHoursEnd !== undefined ? { quietHoursEnd: body.quietHoursEnd } : {}),
      },
      select: PREFS_SELECT,
    });
    const memberships = await prisma.groupMember.findMany({
      where: { userId },
      include: { group: { select: { id: true, name: true } } },
      orderBy: { joinedAt: "desc" },
    });
    return {
      ...updated,
      circles: memberships.map((m) => ({
        groupId: m.group.id,
        name: m.group.name,
        muted: m.mutedAt !== null,
      })),
    } satisfies NotificationPrefsDTO;
  });

  app.patch("/notifications/circles/:groupId/mute", { preHandler: app.authenticate }, async (request, reply) => {
    const userId = request.authUser!.sub;
    const { groupId } = request.params as { groupId: string };
    const { muted } = muteCircleSchema.parse(request.body);

    const existing = await prisma.groupMember.findUnique({
      where: { groupId_userId: { groupId, userId } },
      select: { id: true },
    });
    if (!existing) return reply.code(404).send({ error: "Not a member of this circle" });

    await prisma.groupMember.update({
      where: { groupId_userId: { groupId, userId } },
      data: { mutedAt: muted ? new Date() : null },
    });

    return reply.send({ ok: true, groupId, muted });
  });
}
