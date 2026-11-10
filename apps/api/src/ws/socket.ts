import type { Server as HttpServer } from "node:http";
import { Server } from "socket.io";
import { createAdapter } from "@socket.io/redis-adapter";
import { Redis } from "ioredis";
import type {
  ClientToServerEvents,
  ServerToClientEvents,
  QuestionUpdateEvent,
  QuestionResolvedEvent,
} from "@predictor/shared";
import { env } from "../lib/env.js";
import { prisma } from "../lib/prisma.js";
import { canAccessQuestion } from "../lib/questionAccess.js";

export type AppIO = Server<ClientToServerEvents, ServerToClientEvents>;

declare module "fastify" {
  interface FastifyInstance {
    io: AppIO;
  }
}

export function roomForQuestion(questionId: string): string {
  return `question:${questionId}`;
}

export async function createSocketServer(
  httpServer: HttpServer,
  verifyAccessToken: (token: string) => { sub: string },
): Promise<AppIO> {
  const io: AppIO = new Server(httpServer, {
    cors: { origin: env.corsOrigins },
  });

  const pubClient = new Redis(env.redisUrl);
  const subClient = pubClient.duplicate();
  io.adapter(createAdapter(pubClient, subClient));

  io.on("connection", (socket) => {
    // Same visibility rule as the REST endpoints — otherwise anyone holding a
    // private group question's id could watch its live vote count.
    socket.on("question:join", async (questionId: string, accessToken?: string | null) => {
      if (typeof questionId !== "string") return;
      const question = await prisma.question
        .findUnique({ where: { id: questionId }, select: { groupId: true, status: true, authorId: true } })
        .catch(() => null);
      if (!question) return;
      let viewerId: string | undefined;
      if (accessToken) {
        try {
          viewerId = verifyAccessToken(accessToken).sub;
        } catch {
          viewerId = undefined;
        }
      }
      if (!(await canAccessQuestion(question, viewerId))) return;
      socket.join(roomForQuestion(questionId));
    });
    socket.on("question:leave", (questionId: string) => {
      socket.leave(roomForQuestion(questionId));
    });
  });

  return io;
}

export function emitQuestionUpdate(io: AppIO, payload: QuestionUpdateEvent): void {
  io.to(roomForQuestion(payload.questionId)).emit("question:update", payload);
}

export function emitQuestionResolved(io: AppIO, payload: QuestionResolvedEvent): void {
  io.to(roomForQuestion(payload.questionId)).emit("question:resolved", payload);
}
