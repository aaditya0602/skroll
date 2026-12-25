import { defineConfig } from "@playwright/test";

const PORT = 5210;
export default defineConfig({
  testDir: "tests/e2e",
  timeout: 60_000,
  outputDir: "test-results/e2e",
  use: { baseURL: `http://localhost:${PORT}`, screenshot: "only-on-failure" },
  // The build is part of the run, because one test opens the finished single file from disk.
  webServer: { command: `npx vite build && npx vite --port ${PORT} --strictPort`, url: `http://localhost:${PORT}`, reuseExistingServer: false, timeout: 120_000 },
  projects: [
    { name: "phone", use: { viewport: { width: 390, height: 844 }, hasTouch: true } },
    { name: "small-phone", use: { viewport: { width: 360, height: 640 }, hasTouch: true } },
    { name: "desktop", use: { viewport: { width: 1280, height: 860 } } },
  ],
});
