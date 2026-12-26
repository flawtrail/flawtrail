import { afterEach, beforeEach, expect, it, vi } from "vitest";

vi.mock("@flawtrail/db", async (original) => ({ ...(await original<object>()), backupPlan: async () => null, filesToMove: async () => false }));

// What somebody turned off again isn't a fault, however old its last reading is.

const HOUR = 3_600_000;
let on = 0;
beforeEach(() => {
  vi.stubGlobal("defineEventHandler", (f: unknown) => f);
  vi.stubGlobal("requirePermission", async () => undefined);
  vi.stubGlobal("orgSettings", async () => ({ emailEnabled: false }));
  vi.stubGlobal("prisma", {
    plugin: { count: async () => on },
    serviceCheck: { findFirst: async () => ({ ok: true, ms: 1, error: null, at: new Date(Date.now() - HOUR) }) },
    $queryRaw: async () => [],
    job: { groupBy: async () => [], count: async () => 0, findFirst: async () => null },
    backup: { findFirst: async () => null },
  });
  vi.stubEnv("PLUGIN_HOST_URL", "http://127.0.0.1:3010");
  vi.stubEnv("LANGUAGETOOL_URL", "http://127.0.0.1:8010");
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

async function states() {
  const { default: status } = (await import("../server/api/status.get")) as unknown as { default: (e: unknown) => Promise<{ services: { key: string; state: string }[] }> };
  return Object.fromEntries((await status({})).services.map((s) => [s.key, s.state]));
}

it("a service that is used and says nothing is a fault", async () => {
  on = 1;
  expect(await states()).toMatchObject({ database: "silent", plugins: "silent", spelling: "silent", backup: "off" });
});

it("one that nothing uses any more isn't", async () => {
  on = 0;
  vi.stubEnv("LANGUAGETOOL_URL", "");
  expect(await states()).toMatchObject({ database: "silent", plugins: "off", spelling: "off", backup: "off" });
});
