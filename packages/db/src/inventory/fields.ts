import { assetFieldInputSchema, canBecome, isNothing, isWho, readField, type AssetField, type AssetFieldInput, type Finder } from "@flawtrail/core/inventory";
import { and } from "@prisma/orm-postgres/orm-client";
import type { Db } from "../client";
import { json } from "../query";
import { sql } from "../sql";
import { lockInventory } from "./edit";
import { asField } from "./policy";
import { change } from "./put";
import { SettingsError } from "./settings";

// The fields of assets, changed while assets have values in them. A value is never lost by that: a field becomes another
// kind only when each of its values can, and one that nobody needs goes to the archive with everything in it.

/** Something is in it. A person can also have said that there is nothing. */
const filled = sql`value NOT IN ('null'::jsonb, '""'::jsonb, '[]'::jsonb)`;
/** How many assets have a value for each of these fields. */
export async function fieldUse(db: Db, keys: readonly string[]): Promise<Map<string, number>> {
  const rows = await db.rows(sql`SELECT field, count(*)::int AS n FROM (SELECT DISTINCT field, "assetId" FROM "InventoryFact" WHERE field = ANY(${[...keys]}::text[]) AND ${filled}) x GROUP BY 1`, { field: "text", n: "int" });
  return new Map(rows.map((r) => [r.field, r.n]));
}

/** What a change to a field does to what is in it. */
export interface FieldImpact {
  /** Assets with a value. */
  used: number;
  /** Its values become another kind of value. */
  converts: boolean;
  /** Assets with a value that doesn't fit, and some of those values. With `converts` that stops the change; otherwise they keep what they have. */
  misfits: number;
  examples: string[];
  /** Assets of kinds that won't have the field any more. Their values are kept and not shown. */
  hidden: number;
}
/** What is stored was looked up when it came in: an id is the id. */
const asStored: Finder = { who: (id) => id, system: (id) => id, asset: (id) => id };

/** A value as the changed field would keep it. */
function turned(value: unknown, before: AssetField, after: AssetFieldInput): { value: unknown } | { error: string } {
  if (isNothing(value)) return { value };
  if (isWho(before.type)) return isWho(after.type) && (after.multiple || !Array.isArray(value) || value.length < 2) ? { value } : { error: "" };
  const words = after.type === "text" || after.type === "longtext" || after.type === "select";
  const read = readField(after, words && typeof value === "boolean" ? (value ? "Yes" : "No") : value, asStored);
  return "error" in read || isNothing(read.value) ? { error: "" } : { value: read.value };
}

const AT_ONCE = 2000;
async function* facts(db: Db, key: string) {
  for (let last = ""; ; ) {
    const some = await db.rows(sql`SELECT f.id, f."assetId" AS asset, a.type, f.value FROM "InventoryFact" f JOIN "InventoryAsset" a ON a.id = f."assetId" WHERE f.field = ${key} AND f.id > ${last} ORDER BY f.id LIMIT ${AT_ONCE}`, { id: "text", asset: "text", type: "text", value: "json?" });
    if (some.length) yield some;
    if (some.length < AT_ONCE) return;
    last = some.at(-1)!.id;
  }
}
const otherShape = (before: AssetField, after: AssetFieldInput) => before.type !== after.type || before.multiple !== after.multiple;

export async function fieldImpact(db: Db, before: AssetField, after: AssetFieldInput): Promise<FieldImpact> {
  const [used, misfits, hidden] = [new Set<string>(), new Set<string>(), new Set<string>()];
  const examples = new Set<string>();
  const possible = canBecome(before.type, after.type);
  for await (const some of facts(db, before.key))
    for (const f of some) {
      if (isNothing(f.value)) continue;
      used.add(f.asset);
      if (after.appliesTo.length && !after.appliesTo.includes(f.type as "ip")) hidden.add(f.asset);
      if (possible && !("error" in turned(f.value, before, after))) continue;
      misfits.add(f.asset);
      if (examples.size < 5 && !isWho(before.type)) examples.add([f.value].flat().join(", ").slice(0, 80));
    }
  return { used: used.size, converts: otherShape(before, after), misfits: misfits.size, examples: [...examples], hidden: hidden.size };
}

/** Changes a field, and the values in it when it becomes another kind. Refuses when one of them can't be turned. */
export async function changeField(db: Db, id: string, input: AssetFieldInput): Promise<{ before: AssetField; impact: FieldImpact }> {
  return db.transaction(
    async (tx) => {
      // Nothing comes in while values are turned, for whichever customer. Everybody else takes one of these at a time.
      for (const { id: customer } of await tx.rows(sql`SELECT DISTINCT "customerId" AS id FROM "InventorySpace" ORDER BY 1`, { id: "text?" })) await lockInventory(tx, customer);
      const row = await tx.FieldDefinition.where({ id, entity: "asset" }).first();
      if (!row) throw new SettingsError("That field is gone.", "fieldGone");
      const before = asField(row);
      if (before.builtIn && otherShape(before, input)) throw new SettingsError("This field comes with Flawtrail, so its type stays the same.", "typeStays");
      const impact = await fieldImpact(tx, before, input);
      if (impact.converts && impact.misfits) throw new SettingsError(`${impact.misfits === 1 ? "1 asset has" : `${impact.misfits} assets have`} a value that can't become the new type.`, "cantBecome", impact.misfits);
      if (impact.converts) {
        for await (const some of facts(tx, before.key)) await change(tx, "InventoryFact", { value: "jsonb" }, some.map((f) => ({ id: f.id, value: valueOf(turned(f.value, before, input)) })));
        const assets = await tx.rows(sql`SELECT id, fields -> ${before.key}::text AS value FROM "InventoryAsset" WHERE jsonb_exists(fields, ${before.key})`, { id: "text", value: "json?" });
        for (let i = 0; i < assets.length; i += AT_ONCE)
          await tx.run(sql`UPDATE "InventoryAsset" a SET fields = a.fields || jsonb_build_object(${before.key}::text, x.value) FROM jsonb_to_recordset(${JSON.stringify(assets.slice(i, i + AT_ONCE).map((a) => ({ id: a.id, value: valueOf(turned(a.value, before, input)) })))}::jsonb) AS x(id text, value jsonb) WHERE a.id = x.id`);
      }
      const { key: _, order: _o, ...changing } = input;
      await tx.FieldDefinition.where({ id }).updateFirst({ ...changing, preset: json((input.preset ?? null) as never), rules: json(input.rules) });
      return { before, impact };
    },
    { timeout: 300_000 },
  );
}
const valueOf = (r: { value: unknown } | { error: string }): unknown => ("value" in r ? r.value : null);

/** A field that nothing is in, gone for good: also from the lists, rules and mappings that name it. */
export async function deleteField(db: Db, id: string): Promise<AssetField> {
  return db.transaction(async (tx) => {
    const row = await tx.FieldDefinition.where({ id, entity: "asset" }).first();
    if (!row) throw new SettingsError("That field is gone.", "fieldGone");
    const f = asField(row);
    if (f.builtIn) throw new SettingsError("This field comes with Flawtrail, so it can't be deleted.", "fieldStays");
    const used = (await fieldUse(tx, [f.key])).get(f.key) ?? 0;
    if (used) throw new SettingsError(`${used === 1 ? "1 asset has" : `${used} assets have`} a value in this field. Archive it instead.`, "fieldInUse", used);
    await tx.InventoryFact.where({ field: f.key }).deleteAndCount();
    await tx.InventoryContact.where({ field: f.key }).deleteAndCount();
    await tx.FieldDefinition.where({ id }).deleteAndCount();
    for (const p of await tx.InventoryPolicy.select("id", "data").all()) await tx.InventoryPolicy.where({ id: p.id }).updateAndCount({ data: json(policyWithout(p.data, f.key)) });
    for (const s of await tx.InventorySource.select("id", "rules", "mapping").all()) {
      const rules = s.rules as { fields?: Record<string, unknown>; leads?: unknown };
      const mapping = s.mapping as { fields?: { to: string }[] };
      await tx.InventorySource.where({ id: s.id }).updateAndCount({
        rules: json({ ...rules, ...(rules.leads !== undefined && { leads: except(rules.leads, f.key) }), ...(rules.fields && { fields: Object.fromEntries(Object.entries(rules.fields).filter(([k]) => k !== f.key)) }) }),
        mapping: json({ ...mapping, ...(mapping.fields && { fields: mapping.fields.filter((m) => m.to !== f.key) }) }),
      });
    }
    return f;
  });
}

const except = (list: unknown, ...names: string[]): unknown => (Array.isArray(list) ? list.filter((x) => !names.includes(x as string)) : list);
/** Settings that don't name this field any more, in the lists and on the pages, nor in what findings and engagements give. */
function policyWithout(data: unknown, key: string): object {
  const { types, findings, engagements, ...rest } = (data ?? {}) as Record<string, Record<string, unknown> | undefined>;
  const gives = (g: Record<string, unknown>) => ({ ...g, fields: except(g.fields, key) });
  return {
    ...rest,
    ...(types && { types: Object.fromEntries((Object.entries(types) as [string, Record<string, unknown>][]).map(([t, p]) => [t, { ...p, columns: except(p.columns, `field:${key}`), details: except(p.details, key) }])) }),
    ...(findings && { findings: gives(findings) }),
    ...(engagements && { engagements: gives(engagements) }),
  };
}

/** Names that an asset has besides its fields: a field can't be called that. */
const TAKEN = ["name", "names", "hostname", "system", "provider", "region", "asn", "asnname", "country", "os", "tags", "exposure", "owner", "team", "type", "value", "network"];
/** A field as somebody filled it in, or what is wrong with it. */
export function readFieldInput(raw: unknown): { field: AssetFieldInput } | { error: string } {
  const read = assetFieldInputSchema.safeParse(raw);
  if (!read.success) return { error: read.error.issues.slice(0, 2).map((i) => i.message).join(". ") };
  const field = { ...read.data, label: read.data.label.trim() };
  if (!field.label) return { error: "Give the field a name" };
  if (TAKEN.includes(field.key)) return { error: `Every asset has “${field.key}” already. Choose another key` };
  // Who and which system is different for every customer.
  if (isNothing(field.preset) || isWho(field.type) || field.type === "system" || field.type === "asset") return { field: { ...field, preset: undefined } };
  const preset = readField(field, field.preset, asStored);
  return "error" in preset ? { error: `The default: ${preset.error}` } : { field: { ...field, preset: preset.value } };
}

/** The fields in the order they are given. Those that aren't named stay behind them, as they were. */
export async function orderFields(db: Db, ids: readonly string[]): Promise<void> {
  await db.transaction(async (tx) => {
    const all = await tx.FieldDefinition.where({ entity: "asset" }).orderBy([(f) => f.order.asc(), (f) => f.label.asc()]).select("id").all();
    const known = new Set(all.map((f) => f.id));
    const named = [...new Set(ids)].filter((id) => known.has(id));
    const order = [...named, ...all.map((f) => f.id).filter((id) => !named.includes(id))];
    for (const [i, id] of order.entries()) await tx.FieldDefinition.where((f) => and(f.id.eq(id), f.order.neq(i + 1))).updateAndCount({ order: i + 1 });
  });
}
