import type { FastifyRequest } from "fastify";

function firstHeader(value: string | string[] | undefined): string | undefined {
  const raw = Array.isArray(value) ? value[0] : value;
  return raw?.split(",")[0]?.trim() || undefined;
}

/** The visitor's IP. Public traffic arrives through Cloudflare, which sets
 * CF-Connecting-IP; the web server's proxy hop otherwise makes every request
 * look like it comes from 127.0.0.1. */
export function clientIp(request: FastifyRequest): string {
  return (
    firstHeader(request.headers["cf-connecting-ip"]) ?? firstHeader(request.headers["x-forwarded-for"]) ?? request.ip
  );
}
