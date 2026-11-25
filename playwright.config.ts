import { defineConfig, devices } from "@playwright/test";

/**
 * End-to-end tests drive the real app in a browser, the way a user meets
 * it. They don't start anything themselves: bring the stack up first with
 * `docker compose up -d`, then run `npm run e2e`. Each test signs up its own
 * user, so no seed is needed. `npx playwright test --ui` opens the visual
 * runner. First time on a machine: `npx playwright install chromium`.
 * Sign-ups count against the auth rate limit (10 per 15 minutes per IP).
 * If runs start failing with "Too many attempts", restart the server: the
 * limit is kept in memory.
 */
export default defineConfig({
  testDir: "./e2e",
  fullyParallel: true,
  reporter: "list",
  use: {
    baseURL: process.env.E2E_BASE_URL ?? "http://localhost:5173",
    trace: "retain-on-failure",
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
});
