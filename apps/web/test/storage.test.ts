import { existsSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { Permission } from "@flawtrail/core";
import { closeDb } from "@flawtrail/db";
import { addImage, addInventoryDefaults, byHand, takeIn } from "@flawtrail/db/inventory";
import { testDatabase } from "../../worker/test/database";
import type { Asking } from "./endpoints";

// Who learns how much there is and how full the disk is. What is counted: apps/worker/test/usage.test.ts. The pictures of assets
// are here too: who finds them with the filter, and who sees them in the list.

await testDatabase("_web_storage_test");
const { account, ask, emptied } = await import("./endpoints");
vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });
vi.stubGlobal("requirePermission", async (e: Asking, p: Permission) => {
  const user = await account(e.as);
  if (!user.permissions.includes(p)) throw Object.assign(new Error("Not allowed"), { statusCode: 403 });
  return user;
});
const PNG = Buffer.from("89504e470d0a1a0a0000000d494844520000000100000001", "hex");

describe.skipIf(!process.env.TEST_DATABASE_URL)("storage", () => {
  let made: string;
  beforeAll(async () => {
    made = await mkdtemp(join(tmpdir(), "storage-"));
    // As in a new installation: the first upload makes the folder.
    process.env.UPLOADS_DIR = join(made, "data", "uploads");
  });
  beforeEach(async () => {
    await emptied();
    await addInventoryDefaults(db);
    await db.Role.create({ id: "admin", key: "admin", name: "admin", permissions: ["settings.manage", "inventory.view_all"] });
    await db.Role.create({ id: "reader", key: "reader", name: "reader", permissions: ["inventory.view_all"] });
    await db.User.create({ id: "ada", email: "ada@fjord.example", name: "Ada", roleId: "admin" });
    await db.User.create({ id: "rita", email: "rita@fjord.example", name: "Rita", roleId: "reader" });
  });
  afterAll(async () => {
    await closeDb();
    await rm(made, { recursive: true, force: true });
  });

  it("is for whoever manages the settings, and a demo keeps quiet about its server", async () => {
    await expect(ask("storage.get", { as: "rita" })).rejects.toMatchObject({ statusCode: 403 });
    const use = await ask("storage.get", { as: "ada" });
    expect(use.parts.map((p: { key: string }) => p.key)).toContain("inventory");
    expect(existsSync(join(made, "data"))).toBe(false);
    expect(use.disk).toMatchObject({ total: expect.any(Number), free: expect.any(Number) });
    vi.stubEnv("DEMO", "true");
    try {
      await expect(ask("storage.get", { as: "ada" })).rejects.toMatchObject({ statusCode: 403 });
    } finally {
      vi.stubEnv("DEMO", "");
    }
  });

  it("has pictures of assets that people outside see only once they are shared", async () => {
    const customerId = (await db.Customer.create({ key: "ASTER", name: "Aster AS" })).id;
    await db.User.create({ id: "contact", email: "contact@aster.example", name: "Liv Contact", roleId: "reader", customerId });
    const source = await byHand(db);
    const { results } = await takeIn(db, { source, customerId, assets: [{ type: "ip", value: "10.42.16.24" }, { type: "ip", value: "10.42.16.25" }], byId: "ada", held: true });
    const assetId = (results[0] as { assetId: string }).assetId;
    const { id } = await addImage({ id: assetId, customerId }, { file: PNG, name: "portal.png" }, { byId: "ada", sourceId: source.id }, "ada");
    const list = async (as: string, screenshot?: string) => (await ask("inventory/assets/index.get", { as, query: { customer: customerId, kind: "hosts", ...(screenshot ? { screenshot } : {}) } })).items.map((a: { key: string; image: { id: string; count: number } | null }) => [a.key, a.image?.count ?? 0]).sort();

    expect(await list("rita", "any")).toEqual([["10.42.16.24", 1]]);
    expect(await list("rita", "none")).toEqual([["10.42.16.25", 0]]);
    // To them it is an asset without one, in the list and in the filter alike.
    expect(await list("contact", "any")).toEqual([]);
    expect(await list("contact")).toEqual([["10.42.16.24", 0], ["10.42.16.25", 0]]);
    await db.InventoryImage.where({ id }).updateAndCount({ visibility: "shared" });
    expect(await list("contact", "any")).toEqual([["10.42.16.24", 1]]);
  });
});
