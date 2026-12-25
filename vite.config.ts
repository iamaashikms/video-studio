/** Builds the interface into dist/ and tells Vitest where the tests are. */
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import path from "node:path";
import { defineConfig } from "vite";

export default defineConfig({
  root: path.join(import.meta.dirname, "apps/studio"),
  plugins: [react(), tailwindcss()],
  build: { outDir: path.join(import.meta.dirname, "dist"), emptyOutDir: true, chunkSizeWarningLimit: 1500 },
  test: { root: import.meta.dirname, include: ["tests/**/*.test.ts"] },
} as import("vite").UserConfig);
