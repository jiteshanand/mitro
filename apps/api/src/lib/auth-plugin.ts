import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import fastifyJwt from "@fastify/jwt";
import { env } from "./env.js";
import type { UserRole } from "@predictor/shared";

export interface JwtPayload {
  sub: string;
  role: UserRole;
  /** On refresh tokens only: the user's tokenVersion when it was issued. */
  ver?: number;
}

declare module "fastify" {
  interface FastifyInstance {
    authenticate: (request: FastifyRequest, reply: FastifyReply) => Promise<void>;
    requireAdmin: (request: FastifyRequest, reply: FastifyReply) => Promise<void>;
  }
  interface FastifyRequest {
    authUser?: JwtPayload;
    refreshJwtVerify: <T = JwtPayload>() => Promise<T>;
  }
  interface FastifyReply {
    refreshJwtSign: (payload: JwtPayload) => Promise<string>;
  }
}

declare module "@fastify/jwt" {
  interface FastifyJWT {
    payload: JwtPayload;
    refreshPayload: JwtPayload;
  }
}

export async function registerAuth(app: FastifyInstance): Promise<void> {
  await app.register(fastifyJwt, {
    secret: env.jwtSecret,
    sign: { expiresIn: "15m" },
  });

  await app.register(fastifyJwt, {
    secret: env.jwtRefreshSecret,
    namespace: "refresh",
    jwtVerify: "refreshJwtVerify",
    jwtSign: "refreshJwtSign",
    sign: { expiresIn: "30d" },
  });

  app.decorate("authenticate", async (request: FastifyRequest, reply: FastifyReply) => {
    try {
      const payload = await request.jwtVerify<JwtPayload>();
      request.authUser = payload;
    } catch {
      reply.code(401).send({ error: "Unauthorized" });
    }
  });

  app.decorate("requireAdmin", async (request: FastifyRequest, reply: FastifyReply) => {
    if (!request.authUser || request.authUser.role !== "ADMIN") {
      reply.code(403).send({ error: "Forbidden" });
    }
  });
}
