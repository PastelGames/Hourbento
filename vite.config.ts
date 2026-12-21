import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// Relative base so the build also loads from file:// inside a desktop/mobile wrapper.
export default defineConfig({
  base: "./",
  plugins: [react()],
  server: { port: 5173, host: true },
});
