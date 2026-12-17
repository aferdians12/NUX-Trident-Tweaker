import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "./e2e",
  timeout: 30_000,
  retries: 0,
  use: {
    baseURL: "http://localhost:5173",
    viewport: { width: 1440, height: 900 },
    headless: true,
    channel: process.env.PW_CHANNEL || (process.platform === "win32" ? "msedge" : undefined),
  },
  webServer: {
    command: "npm run dev",
    url: "http://localhost:5173",
    reuseExistingServer: true,
    timeout: 30_000,
  },
});
