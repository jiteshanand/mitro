import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

const API_TARGET = process.env.VITE_LOCAL_API_URL || "http://localhost:4000";

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    host: true,
    allowedHosts: true,
    // Lets the dev server be the single public entry point (tunnel, LAN):
    // the app calls `/api/*` and Socket.IO on its own origin. The Host header
    // is kept so the API can build public links from the address visitors used.
    proxy: {
      "/api": { target: API_TARGET, rewrite: (path) => path.replace(/^\/api/, "") },
      "/socket.io": { target: API_TARGET, ws: true },
    },
  },
});
