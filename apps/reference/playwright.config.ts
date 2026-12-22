import { defineConfig, devices } from "@playwright/test";

// Must match vite.config.ts; LM_REF_PORT moves both so worktrees don't collide.
const origin = `http://localhost:${process.env.LM_REF_PORT ?? 5174}`;

/**
 * E2E config. Specs live in ./e2e and are named *.spec.ts so the bun unit-test
 * runner (scoped to ./test) never picks them up. Playwright boots the Vite dev
 * server itself and reuses one if it's already running.
 */
export default defineConfig({
  testDir: "./e2e",
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [["github"], ["html", { open: "never" }]] : "list",
  use: {
    baseURL: origin,
    trace: "on-first-retry",
  },
  projects: [
    { name: "chromium", use: { ...devices["Desktop Chrome"] } },
    { name: "firefox", use: { ...devices["Desktop Firefox"] } },
  ],
  webServer: {
    command: "bun run dev",
    url: origin,
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
  },
});
