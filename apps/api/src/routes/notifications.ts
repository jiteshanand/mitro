import type { FastifyInstance } from "fastify";
import type { NotificationDTO, NotificationsResponse } from "@predictor/shared";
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
}
