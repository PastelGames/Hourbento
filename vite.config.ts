import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// Set by `tauri android dev` / `tauri ios dev` so a phone can reach the dev server.
const host = process.env.TAURI_DEV_HOST;

// Relative base so the build also loads inside the Tauri webview.
export default defineConfig({
  base: "./",
  plugins: [react()],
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
