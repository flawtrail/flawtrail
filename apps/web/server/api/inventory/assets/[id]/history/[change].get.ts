import { isNothing } from "@flawtrail/core/inventory";
import { and } from "@flawtrail/db";
import { assetFields, COLUMN_FACTS, partsOf, sameAnswer, valueOf } from "@flawtrail/db/inventory";
import { changesOnPage } from "../../../../../utils/inventory/changes";

/** One change in full, the delivery that it came with, and what the source itself said then. */
export default defineEventHandler(async (event) => {
  const { user, asset } = await requireAsset(event, param(event), "inside");
  const parts = await partsOf(db, [asset.id]);
  const row = await db.InventoryChange.where({ id: param(event, "change") }).where((c) => c.assetId.in(parts)).first();
  if (!row) throw sayError(404, "missing.change");
  const may = inventoryMay(user);
  const [[change], run, record, defs, contacts] = await Promise.all([
    changesOnPage(user, [row]),
    row.runId ? db.InventoryRun.where({ id: row.runId }).select("id", "fileName", "format", "createdAt").first() : null,
    may.originals ? recordOf(parts, row) : null,
    assetFields(db),
    db.InventoryContact.where({ assetId: asset.id }).all(),
  ]);
  const isField = ["changed", "filled"].includes(row.kind) && !["asn", "asnName"].includes(row.what) && (defs.some((d) => d.key === row.what) || COLUMN_FACTS.includes(row.what));
  const now = valueOf(asset, row.what, contacts, new Map(defs.map((d) => [d.key, d])));
  /** It can be put back to what it was before or after, where that isn't what it is now. */
  const back = (v: unknown) => isField && may.edit && !isNothing(v) && !sameAnswer(v, now);
  return {
    ...change!,
    run: run && { ...run, createdAt: run.createdAt.toISOString() },
    record: record && { id: record.id, format: record.format, externalId: record.externalId, size: record.size, removed: record.removed, cut: record.cut, observedAt: record.observedAt.toISOString() },
    back: { before: back(row.before), after: back(row.after) },
  };
});

type Change = { sourceId: string | null; runId: string | null; observedAt: Date };
/** The record is kept apart from the change, as long as the settings say. It came from the same source, at the same time. */
async function recordOf(parts: string[], c: Change) {
  if (!c.sourceId) return null;
  const from = () => db.InventoryRecord.where({ sourceId: c.sourceId! }).where((r) => r.assetId.in(parts)).select("id", "format", "externalId", "size", "removed", "cut", "observedAt", "runId");
  return (c.runId && (await from().where({ runId: c.runId }).orderBy((r) => r.observedAt.desc()).first())) || (await from().where((r) => and(r.observedAt.eq(c.observedAt))).first()) || null;
}
