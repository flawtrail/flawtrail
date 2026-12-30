import { and } from "@prisma/orm-postgres/orm-client";
import type { Policy } from "@flawtrail/core/inventory";
import { db, type Db, type Row } from "../client";
import { removeUnneededFile, storeAsset } from "../storage";
import { sql } from "../sql";
import { newId } from "../ids";
import { logChange, writeChanges, type By } from "./edit";
import { inventoryPolicy } from "./policy";
import { oldOriginal } from "./settings";

// Screenshots of assets. A new one never takes the place of an older one. Of a picture with something blacked out there are
// two files: the original, for few, and the copy that everybody else sees. No file is ever shared with a finding: it gets
// a copy of its own (apps/web/server/utils/inventory/images.ts).

export interface NewImage {
  file: Buffer;
  name: string;
  caption?: string;
  /** What was open. */
  url?: string;
  serviceId?: string | null;
  endpointId?: string | null;
  capturedAt?: Date | null;
  /** The evidence it was copied from. */
  evidenceId?: string | null;
}

/** Keeps a picture with an asset. The very same one, of the same place, is there already the second time. Check it first (`imageProblem`). */
export async function addImage(asset: Pick<Row<"InventoryAsset">, "id" | "customerId">, o: NewImage, by: By, userId: string | null): Promise<{ id: string; already: boolean }> {
  const file = await storeAsset(o.file, { kind: "inventory", originalName: o.name, userId });
  const place = { serviceId: o.serviceId ?? null, endpointId: o.endpointId ?? null };
  return db.transaction(async (tx) => {
    await tx.run(sql`SELECT pg_advisory_xact_lock(hashtext(${`pictures of ${asset.id}`}))`);
    const same = await tx.InventoryImage.where({ assetId: asset.id, ...place }).where((i) => i.file.some({ sha256: file.sha256 })).select("id").first();
    if (same) return { id: same.id, already: true };
    const image = await tx.InventoryImage.create({ assetId: asset.id, ...place, fileId: file.id, caption: o.caption ?? "", url: o.url ?? "", sourceId: by.sourceId, addedById: by.byId, evidenceId: o.evidenceId ?? null, capturedAt: o.capturedAt ?? null });
    await logChange(tx, asset, by, "image", "added", null, image.caption || null);
    return { id: image.id, already: false };
  });
}

/** Deletes these files if no picture uses them any more. The same picture on another asset is another record, or uses the same one. */
export async function removeImageFiles(ids: readonly (string | null | undefined)[]): Promise<number> {
  let gone = 0;
  for (const id of new Set(ids)) {
    if (!id) continue;
    await db.transaction(
      async (tx) => {
        const file = await tx.Asset.where({ id, kind: "inventory" }).where((a) => and(a.screenshots.none(), a.blackedOut.none())).select("path").first();
        if (!file || !(await tx.Asset.where({ id }).where((a) => and(a.screenshots.none(), a.blackedOut.none())).deleteAndCount())) return;
        await removeUnneededFile(tx, file.path);
        gone++;
      },
      { timeout: 60_000 },
    );
  }
  return gone;
}

const AT_ONCE = 200;

/** Deletes the picture from before something was blacked out, for good. The other one stays. Without `by`: the settings say so. False when somebody changed it meanwhile. */
export async function dropOriginal(image: { id: string; fileId: string; redactedId: string }, asset: Pick<Row<"InventoryAsset">, "id" | "customerId">, by?: By): Promise<boolean> {
  const { id, fileId, redactedId } = image;
  const done = await db.transaction(async (tx) => {
    if (!(await tx.InventoryImage.where({ id, fileId, redactedId }).updateAndCount({ fileId: redactedId, redactedId: null }))) return false;
    const at = new Date().toISOString();
    await writeChanges(tx, [{ id: newId(), assetId: asset.id, customerId: asset.customerId, kind: "image", what: "originalDeleted", before: null, after: null, ...by, observedAt: at, at }]);
    return true;
  });
  if (done) await removeImageFiles([fileId]);
  return done;
}

async function dropOldOriginals(customerId: string | null, days: number): Promise<number> {
  const old = await db.rows(
    sql`SELECT i.id, i."fileId" AS file, i."redactedId" AS copy, a.id AS asset FROM "InventoryImage" i JOIN "InventoryAsset" a ON a.id = i."assetId" WHERE a."customerId" IS NOT DISTINCT FROM ${customerId} AND ${oldOriginal(days)}`,
    { id: "text", file: "text", copy: "text", asset: "text" },
  );
  let gone = 0;
  for (const i of old) if (await dropOriginal({ id: i.id, fileId: i.file, redactedId: i.copy }, { id: i.asset, customerId })) gone++;
  return gone;
}

/**
 * Once a day: the pictures that are older than the settings keep them, and the files that no picture has any more, because
 * the asset or the customer was deleted or an upload stopped half way.
 */
export async function tidyInventoryImages(): Promise<{ images: number; originals: number; files: number }> {
  let images = 0;
  let originals = 0;
  const customers = await db.rows(sql`SELECT DISTINCT a."customerId" AS id FROM "InventoryImage" i JOIN "InventoryAsset" a ON a.id = i."assetId"`, { id: "text?" });
  const policies = new Map<string, Policy>();
  for (const { id } of customers) {
    const policy = await inventoryPolicy(db, id);
    policies.set(id ?? "", policy);
    if (policy.images.months) images += await db.run(sql`
      DELETE FROM "InventoryImage" i USING "InventoryAsset" a
      WHERE a.id = i."assetId" AND a."customerId" IS NOT DISTINCT FROM ${id} AND i."createdAt" < (now() AT TIME ZONE 'UTC') - make_interval(months => ${policy.images.months}::int)`);
    if (policy.images.originalDays) originals += await dropOldOriginals(id, policy.images.originalDays);
  }
  let files = 0;
  // An upload is stored before its record is there.
  const before = new Date(Date.now() - 3_600_000);
  for (;;) {
    const left = await db.Asset.where((a) => and(a.kind.eq("inventory"), a.createdAt.lt(before), a.screenshots.none(), a.blackedOut.none())).select("id").limit(AT_ONCE).all();
    const gone = await removeImageFiles(left.map((a) => a.id));
    files += gone;
    if (left.length < AT_ONCE || !gone) return { images, originals, files };
  }
}

/** Puts another copy with parts blacked out in the place of the one before, or the first one. False when somebody else did meanwhile. */
export async function setRedacted(image: Pick<Row<"InventoryImage">, "id" | "redactedId">, asset: Pick<Row<"InventoryAsset">, "id" | "customerId">, fileId: string, by: By): Promise<boolean> {
  const done = await db.transaction(async (tx: Db) => {
    if (!(await tx.InventoryImage.where({ id: image.id, redactedId: image.redactedId }).updateAndCount({ redactedId: fileId }))) return false;
    await logChange(tx, asset, by, "image", "redacted", null, null);
    return true;
  });
  await removeImageFiles([done ? image.redactedId : fileId]);
  return done;
}
