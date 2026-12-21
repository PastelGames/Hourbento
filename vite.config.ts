import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";

// Set by `tauri android dev` / `tauri ios dev` so a phone can reach the dev server.
const host = process.env.TAURI_DEV_HOST;

/**
 * Dev-only proxy so calendar feeds can be fetched from the browser without CORS.
 * The Tauri app uses its HTTP plugin instead. Only answers this machine.
 */
const icsProxy = (): Plugin => ({
  name: "ics-proxy",
  configureServer(server) {
    server.middlewares.use("/__ics", async (req, res) => {
      const ip = req.socket.remoteAddress ?? "";
      if (!["127.0.0.1", "::1", "::ffff:127.0.0.1"].includes(ip)) {
        res.statusCode = 403;
        return res.end();
      }
      const target = new URL(req.url ?? "", "http://x").searchParams.get("url") ?? "";
      if (!/^https?:\/\//i.test(target)) {
        res.statusCode = 400;
        return res.end("bad url");
      }
      try {
        const r = await fetch(target, { headers: { "user-agent": "DayPlanner/0.1" } });
        res.statusCode = r.status;
        res.setHeader("content-type", "text/calendar; charset=utf-8");
        res.end(await r.text());
      } catch (e) {
        res.statusCode = 502;
        res.end(String(e));
      }
    });
  },
});

// Relative base so the build also loads inside the Tauri webview.
export default defineConfig({
  base: "./",
  plugins: [react(), icsProxy()],
  clearScreen: false,
  server: {
    port: 5173,
    strictPort: true,
    host: host || true,
    hmr: host ? { protocol: "ws", host, port: 5174 } : undefined,
    watch: { ignored: ["**/src-tauri/**"] },
  },
  envPrefix: ["VITE_", "TAURI_ENV_*"],
});
