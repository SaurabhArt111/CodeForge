import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// SITE_BASE: "/" for a domain root, "/CodeForge/" for GitHub project pages.
export default defineConfig({
  base: process.env.SITE_BASE || "/",
  plugins: [react()],
  build: { outDir: "dist", emptyOutDir: true, sourcemap: false, target: "es2020" },
  // Vite serves /site-config.js from public/ directly. Only the optional Git
  // CORS proxy needs the companion Node server, so page development works on
  // its own when localhost:8080 is not running.
  server: { port: 5180, proxy: { "/proxy": "http://localhost:8080" } },
});
