import { readdir } from "node:fs/promises";
import { join } from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { closeDb, sql, there } from "@flawtrail/db";
import { testDatabase } from "../../worker/test/database";

// Two people, or two servers, that do something at the same moment. Against a real
// PostgreSQL in a database of its own; skipped without DATABASE_URL.

await testDatabase("_same_moment_test");
const hasDb = !!process.env.TEST_DATABASE_URL;

vi.stubGlobal("createError", (o: { statusCode: number; statusMessage: string }) => Object.assign(new Error(o.statusMessage), o));
vi.stubGlobal("defineEventHandler", <T>(fn: T) => fn);
const UTILS = join(import.meta.dirname, "../server/utils");
const utils: Record<string, unknown> = {};
for (const f of ["insights.ts", "customers.ts", ...(await readdir(UTILS))]) {
  if (!f.endsWith(".ts")) continue;
  for (const [name, value] of Object.entries(await import(/* @vite-ignore */ join(UTILS, f)))) vi.stubGlobal(name, (utils[name] = value));
}
const { orgSettings } = utils as typeof import("../server/utils/admin");
const { acceptFinding } = utils as typeof import("../server/utils/findings");
const { proveSecondStep, readProof, replaceRecoveryCodes, turnOffSecondStep } = utils as typeof import("../server/utils/second-step");

const times = <T>(n: number, work: (i: number) => Promise<T>) => Promise.all(Array.from({ length: n }, (_, i) => work(i)));

describe.skipIf(!hasDb)("at the same moment", () => {
  beforeAll(() => {
    vi.stubGlobal("requireUser", async () => ({ id: "aisha" }));
    vi.stubGlobal("readValid", async () => ({ password: "" }));
    vi.stubGlobal("confirmIdentity", async () => undefined);
    vi.stubGlobal("recordActivity", async () => undefined);
  });
  beforeEach(async () => {
    await db.run(sql`TRUNCATE "User", "Role", "Engagement", "Finding", "OrgSettings", "Counter" CASCADE`);
    await db.Role.create({ id: "tester", key: "tester", name: "Tester", permissions: ["findings.write"] });
    await db.User.create({ id: "aisha", email: "aisha@fjord.example", name: "Aisha Rahman", roleId: "tester" });
  });
  afterAll(async () => {
    vi.unstubAllGlobals();
    await closeDb();
  });

  it("the settings can be read while somebody saves them", async () => {
    const { orgName } = await orgSettings();
    await db.transaction(async (tx) => {
      there(await tx.OrgSettings.where({ id: "org" }).updateFirst({ orgName: "Nordlys Bank" }));
      expect((await orgSettings()).orgName).toBe(orgName);
    });
    expect((await orgSettings()).orgName).toBe("Nordlys Bank");
  });

  it("a finding is accepted once, and no two get the same number", async () => {
    const { id: engagementId } = await db.Engagement.create({ code: "PT-26-001", title: "Shop", type: "web_app", status: "active" });
    const found = await times(12, (i) => db.Finding.create({ engagementId, title: `Finding ${i}`, severity: "high", state: "triage" }));
    const numbers = await times(24, (i) => acceptFinding(found[i % 12]!, "aisha"));
    expect(numbers.filter((n) => n !== null).sort((a, b) => a - b)).toEqual(found.map((_, i) => i + 1));
  });

  it("a recovery code lets one of them in", async () => {
    const [code] = await db.transaction((tx) => replaceRecoveryCodes(tx, "aisha"));
    const proof = readProof(code!)!;
    expect((await times(8, () => proveSecondStep("aisha", proof))).filter(Boolean)).toHaveLength(1);
  });

  it("turning off the second step while new recovery codes are made leaves none behind", async () => {
    const { default: newCodes } = (await import("../server/api/account/second-step/recovery-codes.post")) as unknown as { default: () => Promise<unknown> };
    for (let i = 0; i < 5; i++) {
      there(await db.User.where({ id: "aisha" }).updateFirst({ totpSecret: "secret", totpSince: new Date() }));
      await newCodes();
      // Whoever makes them is too late, or first. Neither stops the other.
      const [off] = await Promise.all([turnOffSecondStep("aisha"), newCodes().catch((e: { statusCode?: number }) => expect(e.statusCode).toBe(409))]);
      expect(off).toBe(true);
      expect(await db.RecoveryCode.all()).toEqual([]);
    }
  });
});
