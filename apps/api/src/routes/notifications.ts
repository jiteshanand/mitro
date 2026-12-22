import type { FastifyInstance } from "fastify";
import { updateNotificationPrefsSchema, type NotificationDTO, type NotificationPrefsDTO, type NotificationsResponse } from "@mitro/shared";
import { prisma } from "../lib/prisma.js";

export async function notificationRoutes(app: FastifyInstance): Promise<void> {
  app.get("/notifications", { preHandler: app.authenticate }, async (request) => {
    const userId = request.authUser!.sub;

    const [rows, unreadCount] = await Promise.all([
      prisma.notification.findMany({
        where: { userId },
        orderBy: { createdAt: "desc" },
        take: 50,
      }),
      prisma.notification.count({ where: { userId, readAt: null } }),
    ]);

    const notifications: NotificationDTO[] = rows.map((n) => ({
      id: n.id,
      type: n.type,
      questionId: n.questionId,
      groupId: n.groupId,
      message: n.message,
      createdAt: n.createdAt.toISOString(),
      readAt: n.readAt?.toISOString() ?? null,
    }));

    const response: NotificationsResponse = { notifications, unreadCount };
    return response;
  });

  app.post("/notifications/read-all", { preHandler: app.authenticate }, async (request, reply) => {
    const userId = request.authUser!.sub;
    await prisma.notification.updateMany({ where: { userId, readAt: null }, data: { readAt: new Date() } });
    return reply.send({ ok: true });
  });

  app.get("/notifications/preferences", { preHandler: app.authenticate }, async (request) => {
    const userId = request.authUser!.sub;
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: { notifyResults: true, notifyCircleWeekly: true, notifyMilestones: true },
    });
    return {
      notifyResults: user?.notifyResults ?? true,
      notifyCircleWeekly: user?.notifyCircleWeekly ?? true,
      notifyMilestones: user?.notifyMilestones ?? true,
    } satisfies NotificationPrefsDTO;
  });

  app.patch("/notifications/preferences", { preHandler: app.authenticate }, async (request) => {
    const userId = request.authUser!.sub;
    const body = updateNotificationPrefsSchema.parse(request.body);
    const updated = await prisma.user.update({
      where: { id: userId },
      data: {
        ...(body.notifyResults !== undefined ? { notifyResults: body.notifyResults } : {}),
        ...(body.notifyCircleWeekly !== undefined ? { notifyCircleWeekly: body.notifyCircleWeekly } : {}),
        ...(body.notifyMilestones !== undefined ? { notifyMilestones: body.notifyMilestones } : {}),
      },
      select: { notifyResults: true, notifyCircleWeekly: true, notifyMilestones: true },
    });
    return updated satisfies NotificationPrefsDTO;
  });
}
