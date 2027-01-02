import { randomBytes } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { asIs, count, db, json, readAssetFile, sql, storageUse, storeAsset, there, type StoragePart } from "@flawtrail/db";
import { addImage, addInventoryDefaults, byHand, inventoryPolicy, policyImpact, savePolicy, setRedacted, takeIn, tidyInventory } from "@flawtrail/db/inventory";
import { partOf } from "@flawtrail/core/inventory";
import { testDatabase } from "./database";

// What Settings → Status says about space, and the setting that gives some of it back. Against a real PostgreSQL.

await testDatabase("_usage_test");
vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });

const DAY = 86_400_000;
const MB = 1024 * 1024;
const daysAgo = (n: number) => new Date(Date.now() - n * DAY);

describe.skipIf(!process.env.TEST_DATABASE_URL)("what takes up space", () => {
  let uploads: string;
  beforeAll(async () => {
    for (const name of Object.keys(process.env)) if (name.startsWith("S3_")) delete process.env[name];
    process.env.SECRETS_KEY = "a-key-for-tests-only-of-more-than-32-characters";
    uploads = process.env.UPLOADS_DIR = await mkdtemp(join(tmpdir(), "usage-uploads-"));
  });
  afterAll(() => rm(uploads, { recursive: true, force: true }));
  beforeEach(async () => {
    const tables = await db.rows(sql`SELECT quote_ident(tablename) AS t FROM pg_tables WHERE schemaname = 'public' AND tablename <> '_prisma_migrations'`, { t: "text" });
    await db.run(asIs(`TRUNCATE ${tables.map((r) => r.t).join(", ")}`));
    await addInventoryDefaults(db);
  });

  /** The record of a file. What it says about the size is all that counts here. */
  const file = (kind: string, size: number, o: { path?: string; mime?: string; engagementId?: string; createdAt?: Date } = {}) =>
    db.Asset.create({ kind, size, mime: o.mime ?? "image/png", sha256: "0".repeat(64), path: o.path ?? `${kind}/${Math.random()}.png`, engagementId: o.engagementId ?? null, ...(o.createdAt && { createdAt: o.createdAt }) });
  const part = async (key: StoragePart) => there((await storageUse(db)).parts.find((p) => p.key === key));
  const inside = async (key: StoragePart) => Object.fromEntries((await part(key)).inside.map((i) => [i.key, i.size]));

  async function host() {
    const customerId = (await db.Customer.create({ key: "ASTER", name: "Aster AS" })).id;
    await takeIn(db, { source: await byHand(db), customerId, assets: [{ type: "ip", value: "192.0.2.10" }], byId: null, held: true });
    return there(await db.InventoryAsset.where({ customerId, key: "192.0.2.10" }).first());
  }

  it("counts a file once, however many times it was uploaded, and says what it is for", async () => {
    const engagementId = (await db.Engagement.create({ code: "NORD-26-001", title: "Portal", type: "web", status: "active" })).id;
    await file("evidence", 5 * MB, { path: "evidence/a.png" });
    await file("evidence", 5 * MB, { path: "evidence/a.png" });
    await file("evidence", 2 * MB, { mime: "application/pdf" });
    // Pasted into a text of an engagement. Without one, it is a picture of a theme.
    await file("image", MB, { engagementId });
    await file("image", 3 * MB);
    await file("pdf", 4 * MB, { mime: "application/pdf" });
    await file("locked", 7 * MB, { mime: "application/octet-stream" });
    await db.LightCopy.create({ path: "evidence/a.png", status: "made", size: MB });
    await db.LightCopy.create({ path: "evidence/b.png", status: "waiting", size: 0 });

    expect(await inside("evidence")).toEqual({ pictures: 6 * MB, files: 2 * MB, copies: MB });
    expect(await part("evidence")).toMatchObject({ size: 9 * MB });
    expect((await part("reports")).size).toBe(4 * MB);
    expect((await inside("work")).locked).toBe(7 * MB);
    expect((await part("extras")).size).toBeGreaterThan(3 * MB);
    expect((await storageUse(db)).counts).toMatchObject({ pictures: 2, files: 1, backups: 0, reports: 0 });
  });

  it("tells the pictures of assets apart from their originals", async () => {
    const asset = await host();
    const [plain, original, copy] = [await file("inventory", 2 * MB), await file("inventory", 5 * MB), await file("inventory", 3 * MB)];
    await db.InventoryImage.create({ assetId: asset.id, fileId: plain.id });
    await db.InventoryImage.create({ assetId: asset.id, fileId: original.id, redactedId: copy.id });
    await db.LightCopy.create({ path: `inventory/x.png`, status: "made", size: MB });
    const got = await part("inventory");
    expect(got.inside).toEqual(expect.arrayContaining([{ key: "pictures", size: 6 * MB, count: 2 }, { key: "originals", size: 5 * MB, count: 1 }]));
    // The largest first, and all of it adds up.
    expect(got.inside.map((i) => i.size)).toEqual(got.inside.map((i) => i.size).sort((a, b) => b - a));
    expect(got.inside.reduce((sum, i) => sum + i.size, 0)).toBe(got.size);
  });

  it("adds up every table once", async () => {
    const [all] = await db.rows(sql`SELECT sum(pg_total_relation_size(c.oid))::bigint AS size FROM pg_class c WHERE c.relkind = 'r' AND c.relnamespace = current_schema()::regnamespace`, { size: "bigint" });
    const { parts } = await storageUse(db);
    expect(parts.reduce((sum, p) => sum + p.size, 0)).toBe(Number(all!.size));
  });

  it("knows the backups from the latest that worked, and says so when it doesn't", async () => {
    const plan = (kind: "folder" | "bucket") => db.BackupPlan.upsert({ create: { id: "backup", plan: json({ place: { kind, label: "x" }, problem: null, time: "02:00", zone: "UTC", days: 7, weeks: 4, uploadsElsewhere: false, sameBucket: false }), seenAt: new Date() }, update: { plan: json({ place: { kind, label: "x" }, days: 7, weeks: 4 }) }, conflictOn: ["id"] });
    await plan("folder");
    await db.Backup.create({ status: "done", finishedAt: daysAgo(3) });
    expect((await storageUse(db)).counts.backups).toBeNull();
    await db.Backup.create({ status: "done", finishedAt: daysAgo(1), placeBytes: BigInt(900 * MB), kept: 11 });
    await db.Backup.create({ status: "failed", finishedAt: new Date() });
    const use = await storageUse(db);
    expect(use.counts.backups).toBe(11);
    expect(use.parts.find((p) => p.key === "backups")).toEqual({ key: "backups", size: 900 * MB, inside: [] });
    expect(use.tips).toEqual([{ key: "backups", count: 11, size: 900 * MB, days: 7, weeks: 4 }]);
    // In a bucket its own rules remove old ones, so there is nothing to change here.
    await plan("bucket");
    expect((await storageUse(db)).tips).toEqual([]);
  });

  it("says how full the disk with the uploads is, and nothing about one for a bucket", async () => {
    const { disk } = await storageUse(db);
    expect(disk!.total).toBeGreaterThan(disk!.free);
    expect(disk!.free).toBeGreaterThan(0);
    for (const [k, v] of Object.entries({ S3_ENDPOINT: "https://s3.example.com", S3_REGION: "eu-1", S3_BUCKET: "files", S3_ACCESS_KEY_ID: "id", S3_SECRET_ACCESS_KEY: "secret" })) vi.stubEnv(k, v);
    expect((await storageUse(db)).disk).toBeNull();
    vi.unstubAllEnvs();
  });

  it("only gives a tip that is worth it, the best one first", async () => {
    const asset = await host();
    const originals = async (size: number, days: number) => {
      const [f, r] = [await file("inventory", size, { createdAt: daysAgo(days) }), await file("inventory", MB, { createdAt: daysAgo(days) })];
      await db.InventoryImage.create({ assetId: asset.id, fileId: f.id, redactedId: r.id });
    };
    await originals(60 * MB, 100);
    await originals(300 * MB, 10);
    expect((await storageUse(db)).tips).toEqual([]);
    await originals(60 * MB, 120);
    expect((await storageUse(db)).tips).toEqual([{ key: "originals", count: 2, size: 120 * MB }]);
  });

  it("deletes originals after so many days, and keeps the blacked-out picture", async () => {
    const asset = await host();
    const by = { byId: null, sourceId: (await byHand(db)).id };
    /** What it shows doesn't matter: only the beginning says that it is one. */
    const picture = () => Buffer.concat([Buffer.from("89504e470d0a1a0a0000000d494844520000000100000001", "hex"), randomBytes(200)]);
    const add = async (days: number) => {
      const { id } = await addImage(asset, { file: picture(), name: "login.png" }, by, null);
      const image = there(await db.InventoryImage.first({ id }));
      const copy = await storeAsset(picture(), { kind: "inventory", originalName: "login.png", userId: null });
      expect(await setRedacted(image, asset, copy.id, by)).toBe(true);
      await db.Asset.where({ id: copy.id }).updateAndCount({ createdAt: daysAgo(days) });
      return { id, original: image.fileId, path: there(await db.Asset.first({ id: image.fileId })).path, copy: copy.id };
    };
    const [old, recent] = [await add(100), await add(20)];
    await tidyInventory(db);
    expect(await db.InventoryImage.first({ id: old.id })).toMatchObject({ fileId: old.original, redactedId: old.copy });

    const images = { ...(partOf(await inventoryPolicy(db, null), "images") as object), originalDays: 90 };
    expect(await policyImpact(db, { customerId: null, set: { images } })).toMatchObject({ originals: 1, images: 0 });
    await savePolicy(db, { customerId: null, set: { images } });
    expect(await tidyInventory(db)).toMatchObject({ originals: 1, images: 0 });
    expect(await db.InventoryImage.first({ id: old.id })).toMatchObject({ fileId: old.copy, redactedId: null });
    expect(await db.InventoryImage.first({ id: recent.id })).toMatchObject({ fileId: recent.original, redactedId: recent.copy });
    expect(await db.Asset.first({ id: old.original })).toBeNull();
    await expect(readAssetFile(old.path)).rejects.toThrow("any more");
    expect(await count(db.InventoryChange.where({ assetId: asset.id, what: "originalDeleted" }))).toBe(1);
    expect(await tidyInventory(db)).toMatchObject({ originals: 0 });
  });
});
