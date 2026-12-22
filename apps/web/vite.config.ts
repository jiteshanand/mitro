import type { IncomingMessage, ServerResponse } from "node:http";
import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";

const API_TARGET = process.env.VITE_LOCAL_API_URL || "http://localhost:4000";

// Apps that fetch a link to draw its preview card. None of them run JavaScript,
// so the SPA's index.html gives them only the generic site tags and no image.
const PREVIEW_FETCHER =
  /WhatsApp|facebookexternalhit|Facebot|meta-externalagent|Twitterbot|LinkedInBot|Slackbot|TelegramBot|Discordbot|SkypeUriPreview|redditbot|Pinterest|Applebot|Googlebot|bingbot|Embedly|Iframely|vkShare|Viber|Snapchat/i;

const SLUG = /^[\w-]+$/;

/** The API share page with the card for an app route, or null if the route has none. */
function sharePageFor(url: string): string | null {
  const { pathname, searchParams } = new URL(url, "http://localhost");
  const ref = searchParams.get("ref");
  const tail = ref ? `?ref=${encodeURIComponent(ref)}` : "";
  const question = pathname.match(/^\/questions\/([\w-]+)\/?$/);
  if (question) return `/share/questions/${question[1]}${tail}`;
  const invite = pathname.match(/^\/groups\/join\/([\w-]+)\/?$/);
  if (invite) {
    const q = searchParams.get("q");
    return `/share/groups/${invite[1]}${q && SLUG.test(q) ? `/questions/${q}` : ""}${tail}`;
  }
  const standings = pathname.match(/^\/standings\/([\w-]+)\/?$/);
  if (standings) {
    const sig = searchParams.get("sig");
    if (sig) return `/share/standings/${standings[1]}?sig=${encodeURIComponent(sig)}`;
  }
  return null;
}

/** Lets a plain mitro.social question or invite link unfurl into its card, not just the in-app share links. */
function linkPreviews(): Plugin {
  const middleware = async (req: IncomingMessage, res: ServerResponse, next: () => void) => {
    const fetcher = req.method === "GET" && PREVIEW_FETCHER.test(req.headers["user-agent"] ?? "");
    const target = fetcher ? sharePageFor(req.url ?? "/") : null;
    if (!target) return next();
    try {
      const headers: Record<string, string> = { "x-forwarded-host": req.headers.host ?? "" };
      const proto = req.headers["x-forwarded-proto"];
      if (typeof proto === "string") headers["x-forwarded-proto"] = proto;
      const upstream = await fetch(`${API_TARGET}${target}`, { headers });
      if (!upstream.ok) return next();
      res.statusCode = 200;
      res.setHeader("Content-Type", "text/html; charset=utf-8");
      res.end(await upstream.text());
    } catch {
      next();
    }
  };
  return {
    name: "mitro-link-previews",
    configureServer: (server) => void server.middlewares.use(middleware),
    configurePreviewServer: (server) => void server.middlewares.use(middleware),
  };
}

export default defineConfig({
  plugins: [react(), linkPreviews()],
  server: {
    port: 5173,
    host: true,
    allowedHosts: true,
    // Lets the dev server be the single public entry point (tunnel, LAN):
    // the app calls `/api/*` and Socket.IO on its own origin. The Host header
    // is kept so the API can build public links from the address visitors used.
    proxy: {
      "/api": { target: API_TARGET, rewrite: (path) => path.replace(/^\/api/, "") },
      "/share": { target: API_TARGET },
      "/socket.io": { target: API_TARGET, ws: true },
    },
  },
  preview: {
    proxy: {
      "/api": { target: API_TARGET, rewrite: (path) => path.replace(/^\/api/, "") },
      "/share": { target: API_TARGET },
      "/socket.io": { target: API_TARGET, ws: true },
    },
  },
});
