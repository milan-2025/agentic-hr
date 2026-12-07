import { existsSync } from "node:fs";
import { defineConfig, devices } from "@playwright/test";

// Same env as `pnpm dev` / `pnpm seed` (SEED_PASSWORD, MONGODB_URI).
if (existsSync(".env.local")) process.loadEnvFile(".env.local");

const PORT = Number(process.env.E2E_PORT ?? 3000);

export default defineConfig({
  testDir: "./tests/e2e",
  globalSetup: "./tests/e2e/global-setup.ts",
  fullyParallel: true,
  // The dev server compiles pages on first request; give slow first loads room locally.
  timeout: process.env.CI ? 30_000 : 60_000,
  // Dev-mode server responses are slow when 4 browsers share it; CI runs a production build.
  expect: { timeout: process.env.CI ? 5_000 : 15_000 },
  retries: process.env.CI ? 2 : 0,
  reporter: process.env.CI ? "github" : "list",
  use: {
    baseURL: `http://localhost:${PORT}`,
    trace: "on-first-retry",
  },
  // Every screen must work at these three widths (CLAUDE.md §7).
  projects: [
    { name: "mobile-360", use: { ...devices["Pixel 5"], viewport: { width: 360, height: 780 } } },
    {
      name: "tablet-768",
      use: { ...devices["Desktop Chrome"], viewport: { width: 768, height: 1024 } },
    },
    {
      name: "desktop-1280",
      use: { ...devices["Desktop Chrome"], viewport: { width: 1280, height: 800 } },
    },
  ],
  webServer: {
    command: "pnpm dev",
    url: `http://localhost:${PORT}`,
    reuseExistingServer: !process.env.CI,
    timeout: 180_000,
  },
});
