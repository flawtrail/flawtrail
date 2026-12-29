import { defineConfig } from "@playwright/test";
import { COMPUTER } from "./e2e/fixtures";

// The finished website, as it is served: run `pnpm build` first. It opens in the Chrome that
// is installed, on a computer of your own as on GitHub's, so there is no browser to download.
const PORT = 3345;

export default defineConfig({
  testDir: "e2e",
  fullyParallel: true,
  workers: 4,
  forbidOnly: !!process.env.CI,
  reporter: process.env.CI ? "github" : "list",
  use: {
    baseURL: `http://127.0.0.1:${PORT}`,
    channel: "chrome",
    viewport: COMPUTER,
    // Nothing is on its way when it is looked at. What moves is tested by asking for movement.
    contextOptions: { reducedMotion: "reduce" },
    actionTimeout: 10_000,
    // Drawn without a graphics card, as on GitHub's computers. Pages that stand still are done sooner that way.
    launchOptions: { args: ["--disable-gpu"] },
    // The message says what is wrong and where. A trace of every page would take longer than the test.
    trace: "off",
  },
  webServer: { command: "node .output/server/index.mjs", env: { PORT: String(PORT), HOST: "127.0.0.1" }, url: `http://127.0.0.1:${PORT}`, reuseExistingServer: !process.env.CI },
});
