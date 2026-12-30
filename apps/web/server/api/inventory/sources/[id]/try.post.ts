import { ASSET_TYPES, INVENTORY_FORMAT, applyMapping, assetSchema, clean, mappingSchema, pathsIn, sourceRulesSchema, type AssetReport } from "@flawtrail/core/inventory";
import { assetFields, takeIn } from "@flawtrail/db/inventory";
import { z } from "zod";
import { valueNames, orSay, rulesFor, sourceToSet } from "../../../../utils/inventory/settings";

const MOST = 5;
const KB = 512;
const body = z.object({
  customer: z.string().min(1).max(64),
  /** What it sent, as JSON: a report, one asset of one, or a record as the other system has it. Without it, the newest that is kept. */
  record: z.string().max(KB * 1024).optional(),
  /** Which asset a record is about, when it doesn't say so in a way that is understood here. */
  about: z.object({ type: z.enum(ASSET_TYPES), value: z.string().trim().min(1).max(500) }).optional(),
  /** As they stand in the form, before anything is saved. */
  rules: sourceRulesSchema,
  mapping: z.object({ fields: mappingSchema.shape.fields }),
});

/** What would happen with one record, and saves nothing. */
export default defineEventHandler(async (event) => {
  const user = await requireInventory(event, "manage");
  const source = await sourceToSet(param(event));
  const b = await readValid(event, body);
  const customerId = await requireInventoryOf(user, b.customer);
  const { assets, record } = b.record === undefined ? await newest() : pasted(b.record);
  const [rules, people] = [await rulesFor(b.rules), mappingSchema.safeParse(source.mapping).data?.people ?? []];
  const mapping = { fields: b.mapping.fields, people };
  // One that is paused can still be tried.
  const { results, would } = await orSay(takeIn(db, { source: { ...source, state: "active", mapping, may: rules }, customerId, assets, preview: true, explain: true }));
  const defs = await assetFields(db, { archived: true });
  const isSystem = (field: string) => field === "system" || defs.find((d) => d.key === field)?.type === "system";
  const names = await valueNames(user, would.flatMap((w) => [...w.values.flatMap((v) => [v.says, v.before, v.after].map((value) => ({ value, system: isSystem(v.field) }))), ...w.waits.map((x) => ({ value: x.says, system: isSystem(x.what) }))]));
  const word = (field: string, v: unknown) => names(v, isSystem(field));
  const kept = clean(record).value;
  return {
    results: results.map((r) => ({ what: r.what, result: r.result, why: r.why })),
    would: would.map((w) => ({
      ...w,
      values: w.values.map((v) => ({ field: v.field, says: word(v.field, v.says), before: word(v.field, v.before), after: word(v.field, v.after) })),
      waits: w.waits.map((x) => ({ ...x, says: x.kind === "value" ? word(x.what, x.says) : "" })),
    })),
    /** What the mapping found, before it was read as a field. */
    mapped: applyMapping(assets[0]?.fields ?? {}, kept, mapping).mapped.map((m) => ({ from: m.from, to: m.to, value: [m.value].flat().map((v) => (v && typeof v === "object" ? JSON.stringify(v) : String(v))).join(", ").slice(0, 200) })),
    /** What there is to choose from. */
    paths: [...Object.entries(assets[0]?.fields ?? {}).map(([path, v]) => ({ path, sample: String(v).slice(0, 80) })), ...pathsIn(kept)].slice(0, 300),
  };

  async function newest(): Promise<{ assets: AssetReport[]; record: unknown }> {
    if (!inventoryMay(user).originals) throw sayError(403, "role");
    const last = await db.InventoryRecord.where({ sourceId: source.id })
      .where((r) => r.asset.some((a) => a.customerId.eq(customerId)))
      .where((r) => r.asset.some(inventoryScope(user)))
      .orderBy((r) => r.receivedAt.desc())
      .include("asset", (a) => a.select("type", "key").include("space", (s) => s.select("name", "kind")))
      .first();
    if (!last?.asset) throw sayError(404, "inventory.noRecord");
    let data: unknown;
    try {
      data = JSON.parse(last.body);
    } catch {
      data = last.body;
    }
    const { type, key, space } = last.asset;
    return { assets: [{ type: type as "ip", value: key, ...(space && space.kind !== "public" && { network: space.name }), record: { format: last.format, data } }], record: data };
  }
  function pasted(text: string): { assets: AssetReport[]; record: unknown } {
    let given: unknown;
    try {
      given = JSON.parse(text);
    } catch {
      throw sayError(400, "inventory.notJson");
    }
    const o = (Array.isArray(given) ? given[0] : given) as Record<string, unknown> | null;
    if (!o || typeof o !== "object") throw sayError(400, "inventory.notJson");
    if (o.format === INVENTORY_FORMAT || Array.isArray(o.assets)) {
      const assets = (Array.isArray(o.assets) ? o.assets : []).slice(0, MOST) as AssetReport[];
      if (!assets.length) throw sayError(400, "inventory.nothingToTry");
      return { assets, record: assets[0]?.record?.data ?? null };
    }
    if (!b.about && assetSchema.safeParse(o).success) return { assets: [o as AssetReport], record: (o as AssetReport).record?.data ?? null };
    if (!b.about) throw sayError(400, "inventory.whichAsset");
    return { assets: [{ ...b.about, record: { format: "", data: o } }], record: o };
  }
});
