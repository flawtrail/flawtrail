import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { closeDb, json, storeAsset, there } from "@flawtrail/db";
import { addInventoryDefaults, byHand, takeIn } from "@flawtrail/db/inventory";
import { testDatabase } from "../../worker/test/database";

// Whoever takes a file along is in the audit log, and whoever only looks at a picture isn't. The exports that have a route of
// their own are in audit.test.ts. Against a real PostgreSQL in a database of its own; skipped without DATABASE_URL.

await testDatabase("_web_downloads_test");
const { account, ask, emptied, told } = await import("./endpoints");
vi.mock("../server/utils/plugins/active", () => ({ activePlugin: async (id: string) => (id === "matrix" ? { id, package: { manifest: { name: "Matrix", views: [{ id: "matrix", title: "Coverage", place: "sidebar" }, { id: "rules", title: "Rules", place: "settings" }] } } } : null) }));
vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });
type Asked = { query?: Record<string, string>; headers: Record<string, string>; sent: Record<string, string> };
vi.stubGlobal("getQuery", (e: Asked) => e.query ?? {});
vi.stubGlobal("getHeader", (e: Asked, name: string) => e.headers[name]);
vi.stubGlobal("setResponseHeaders", (e: Asked, headers: object) => Object.assign(e.sent, headers));
vi.stubGlobal("sendNoContent", (_: unknown, status: number) => status);
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");

describe.skipIf(!process.env.TEST_DATABASE_URL)("a file that somebody takes along", () => {
  let uploads: string;
  let finding: string;
  beforeAll(async () => {
    uploads = process.env.UPLOADS_DIR = await mkdtemp(join(tmpdir(), "downloads-"));
  });
  afterAll(async () => {
    await closeDb();
    await rm(uploads, { recursive: true, force: true });
  });
  /** As a browser asks for it, and what it was told. */
  async function get(path: string, more: { as?: string; id?: string; query?: Record<string, string>; body?: unknown; params?: Record<string, string>; headers?: Record<string, string> }) {
    const { as = "ada", headers = {}, ...rest } = more;
    const sent: Record<string, string> = {};
    const got = await ask(path, { as, ...rest, headers, sent, context: { __skUser: account(as) } } as never);
    return { got, sent };
  }
  const evidence = async (name: string, file: Buffer, kind: "file" | "image") => {
    const asset = await storeAsset(file, { kind: "evidence", originalName: name, userId: "ada" });
    await db.Evidence.create({ findingId: finding, kind, assetId: asset.id, createdById: "ada" });
    return asset.id;
  };

  beforeEach(async () => {
    await emptied();
    await addInventoryDefaults(db);
    await db.Role.create({ id: "team", key: "team", name: "Team", permissions: ["engagements.view_all", "findings.write", "inventory.view_all"] });
    await db.User.create({ id: "ada", email: "ada@fjord.example", name: "Ada", roleId: "team" });
    const theme = await db.Theme.create({ name: "Plain", draft: json({}) });
    const e = await db.Engagement.create({ code: "PT-1", title: "Customer portal", type: "web_app", status: "active", themeId: theme.id, createdById: "ada", members: (m) => m.create([{ userId: "ada", role: "lead" }]) });
    finding = (await db.Finding.create({ engagementId: e.id, number: 1, title: "Reset link works twice", severity: "high", state: "ready", createdById: "ada" })).id;
  });

  it("as evidence is written down with the finding, and a picture on the page isn't", async () => {
    const [log, picture] = [await evidence("scan.txt", Buffer.from("hello"), "file"), await evidence("reset.png", PNG, "image")];
    const saved = expect.objectContaining({ action: "downloaded_evidence", entityType: "finding", entityId: finding, metadata: { number: 1, title: "Reset link works twice", what: "scan.txt" } });
    expect((await get("assets/[id].get", { id: log })).sent["Content-Disposition"]).toMatch(/^attachment/);
    expect(told).toHaveBeenCalledExactlyOnceWith(saved);
    // The browser has it already, and saves that one.
    expect((await get("assets/[id].get", { id: log, headers: { "if-none-match": `"${log}"` } })).got).toBe(304);
    expect(told).toHaveBeenCalledTimes(2);
    // An address in a text that somebody else wrote takes nothing along in their name.
    await expect(get("assets/[id].get", { id: log, headers: { "sec-fetch-dest": "image" } })).rejects.toMatchObject({ statusCode: 403 });
    await get("assets/[id].get", { id: picture, headers: { "sec-fetch-dest": "image" } });
    await get("assets/[id].get", { id: picture });
    expect(told).toHaveBeenCalledTimes(2);
    await get("assets/[id].get", { id: picture, query: { download: "1" } });
    expect(told).toHaveBeenLastCalledWith(expect.objectContaining({ action: "downloaded_evidence", metadata: expect.objectContaining({ what: "reset.png" }) }));
  });

  it("as a screenshot of an asset too", async () => {
    const customerId = (await db.Customer.create({ key: "ASTER", name: "Aster AS" })).id;
    const [{ assetId }] = (await takeIn(db, { source: await byHand(db), customerId, assets: [{ type: "ip", value: "10.42.16.24" }], byId: "ada", held: true })).results as [{ assetId: string }];
    const file = await storeAsset(PNG, { kind: "inventory", originalName: "portal.png", userId: "ada" });
    const image = await db.InventoryImage.create({ assetId, fileId: file.id, addedById: "ada" });
    await get("inventory/images/[id]/picture.get", { id: image.id });
    expect(told).not.toHaveBeenCalled();
    expect((await get("inventory/images/[id]/picture.get", { id: image.id, query: { download: "1" } })).sent["Content-Disposition"]).toMatch(/^attachment/);
    expect(told).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ action: "downloaded_asset_image", entityType: "inventory", entityId: assetId, metadata: { name: "10.42.16.24" } }));
  });

  it("from a plugin's screen too, for those who have that screen", async () => {
    const { engagementId } = there(await db.Finding.first({ id: finding }));
    const from = (view: string, body: object, plugin = "matrix") => get("plugins/[id]/views/[view]/file.post", { id: plugin, params: { view }, body });
    await from("matrix", { engagementId, file: "coverage.json" });
    expect(told).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ action: "used_plugin", entityType: "engagement", entityId: engagementId, engagementId, metadata: { plugin: "matrix", name: "Matrix", used: "Coverage", file: "coverage.json" } }));
    for (const [view, body, plugin] of [["rules", {}], ["none", {}], ["matrix", {}, "gone"], ["matrix", { engagementId: "somebody-elses" }]] as const) await expect(from(view, { ...body, file: "x" }, plugin), view).rejects.toMatchObject({ statusCode: 404 });
    expect(told).toHaveBeenCalledOnce();
  });
});
