import type { FastifyInstance } from "fastify";
import type { Prisma } from "@prisma/client";
import { trackEventSchema, type AnalyticsEventName } from "@mitro/shared";
import { prisma } from "../lib/prisma.js";
import { optionalViewerId } from "../lib/questionAccess.js";
import { clientIp } from "../lib/clientIp.js";
import { enforce } from "../lib/rateLimit.js";

/** Best-effort write — analytics must never break a user action. */
export async function recordAnalyticsEvent(input: {
  name: AnalyticsEventName;
  userId?: string | null;
  anonId?: string | null;
  questionId?: string | null;
  meta?: Record<string, string | number | boolean> | null;
}): Promise<void> {
  try {
    await prisma.analyticsEvent.create({
      data: {
        name: input.name,
        userId: input.userId ?? null,
        anonId: input.anonId ?? null,
        questionId: input.questionId ?? null,
        meta: (input.meta ?? undefined) as Prisma.InputJsonValue | undefined,
      },
    });
  } catch {
    // Intentionally swallowed so a transient DB hiccup never blocks a call/share.
  }
}

export async function eventRoutes(app: FastifyInstance): Promise<void> {
  app.post("/events", async (request, reply) => {
    const ip = clientIp(request);
    if (!(await enforce(reply, [{ key: `events:${ip}`, limit: 120, windowSeconds: 60 }], "Too many events"))) {
      return reply;
    }
    const body = trackEventSchema.parse(request.body);
    const userId = await optionalViewerId(request);
    await recordAnalyticsEvent({
      name: body.name,
      userId,
      anonId: body.anonId,
      questionId: body.questionId,
      meta: body.meta,
    });
    return reply.code(204).send();
  });
}
