import { readFileSync } from "node:fs";
import react from "@vitejs/plugin-react";
import type { Plugin } from "vite";
import { viteSingleFile } from "vite-plugin-singlefile";
import { defineConfig } from "vitest/config";

/** `npm run dev` plays the gallery fixture. */
const devCourse: Plugin = {
  name: "skroll-dev-course",
  configureServer(server) {
    server.middlewares.use("/course.json", (_req, res) => {
      res.setHeader("content-type", "application/json");
      res.end(readFileSync(new URL("./fixtures/gallery/course.json", import.meta.url)));
    });
  },
};

export default defineConfig({
  base: "./",
  publicDir: false,
  plugins: [react(), viteSingleFile(), devCourse],
  build: { outDir: "dist/player", emptyOutDir: true },
  test: { include: ["tests/**/*.test.{ts,tsx}"] },
});
