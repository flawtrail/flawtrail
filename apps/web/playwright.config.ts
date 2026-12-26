import { defineConfig, devices } from "@playwright/test";
import { storageFor } from "./e2e/env";

// End-to-end tests against a running app with the seeded example data
// (`pnpm db:seed`). Reuses a dev server on :3000 if one is up.
// E2E_BASE_URL points the suite at another deployment; E2E_CHANNEL=chrome
// uses the installed Chrome instead of Playwright's own browser build.

const baseURL = process.env.E2E_BASE_URL ?? "http://localhost:3000";

export default defineConfig({
  testDir: "e2e",
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  reporter: process.env.CI ? "github" : "list",
  globalSetup: "./e2e/global-setup.ts",
  use: {
    baseURL,
    storageState: storageFor("admin"),
    trace: "retain-on-failure",
    // A click that can't happen fails in seconds, leaving the test time to clean up.
    actionTimeout: 15_000,
    screenshot: "only-on-failure",
    channel: process.env.E2E_CHANNEL || undefined,
  },
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 900 }, channel: process.env.E2E_CHANNEL || undefined } },
    // A time zone far from the server's, so markup that depends on the zone
    // can't hydrate cleanly by accident.
    { name: "mobile", use: { ...devices["Pixel 7"], timezoneId: "Pacific/Auckland", channel: process.env.E2E_CHANNEL || undefined } },
  ],
  webServer: process.env.E2E_BASE_URL
    ? undefined
    : { command: "pnpm dev --port 3000", url: baseURL, reuseExistingServer: true, timeout: 180_000 },
});
