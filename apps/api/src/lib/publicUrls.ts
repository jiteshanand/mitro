import type { FastifyRequest } from "fastify";
import { env } from "./env.js";

const LOCAL_HOST = /^(localhost|127\.0\.0\.1)(:\d+)?$/;

function firstHeader(value: string | string[] | undefined): string | undefined {
  const raw = Array.isArray(value) ? value[0] : value;
  return raw?.split(",")[0]?.trim() || undefined;
}

/**
 * The public web/API base URLs for links this request should hand out
 * (share pages, OG tags, OAuth redirects).
 *
 * In production these come from env. In development the API is reached
 * either directly on localhost (env defaults apply) or through the web dev
 * server's `/api` proxy from a tunnel/LAN address — in which case the links
 * are built from the address the visitor actually used, so a new tunnel URL
 * needs no config change or restart.
 */
export function publicUrls(request: FastifyRequest): { web: string; api: string } {
  const host = firstHeader(request.headers["x-forwarded-host"]) ?? request.headers.host;
  if (process.env.NODE_ENV === "production" || !host || LOCAL_HOST.test(host)) {
    return { web: env.publicWebUrl, api: env.apiPublicUrl };
  }
  // A bare hostname (a tunnel) is HTTPS; an explicit port (LAN dev server) is plain HTTP.
  const proto = firstHeader(request.headers["x-forwarded-proto"]) ?? (/:\d+$/.test(host) ? "http" : "https");
  const web = `${proto}://${host}`;
  return { web, api: `${web}/api` };
}
