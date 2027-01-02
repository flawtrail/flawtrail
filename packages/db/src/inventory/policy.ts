import { BY_HAND, effectivePolicy, readRules, reaches, usualRules, type AssetField, type AssetFieldType, type Policy, type SourceKind, type SourceRules, type ThingType } from "@flawtrail/core/inventory";
import type { Db, Row } from "../client";
import { newId } from "../ids";
import { addAll, count, json } from "../query";

export const ORG_POLICY = "org";

/** How the inventory of a customer works (null: the organisation's own). */
export async function inventoryPolicy(db: Db, customerId: string | null): Promise<Policy> {
  const rows = await db.InventoryPolicy.where((p) => p.id.in(customerId ? [ORG_POLICY, customerId] : [ORG_POLICY])).select("id", "data").all();
  return effectivePolicy(rows.find((r) => r.id === ORG_POLICY)?.data, customerId ? rows.find((r) => r.id === customerId)?.data : undefined);
}

export const asField = (f: Row<"FieldDefinition">): AssetField =>
  ({ ...f, preset: f.preset ?? undefined, rules: (f.rules ?? {}) as AssetField["rules"], appliesTo: f.appliesTo as ThingType[], sources: f.sources as SourceKind[], type: f.type as AssetFieldType }) as AssetField;
/** The fields of assets, in their order. Those in the archive keep what is in them, and nothing new comes in. */
export async function assetFields(db: Db, { archived = false } = {}): Promise<AssetField[]> {
  const rows = await db.FieldDefinition.where({ entity: "asset" }).orderBy([(f) => f.order.asc(), (f) => f.label.asc()]).all();
  return rows.filter((f) => archived || !f.archivedAt).map(asField);
}

export type Source = Row<"InventorySource"> & { may: SourceRules };
export const withRules = (s: Row<"InventorySource">): Source => ({ ...s, may: readRules(s.rules, s.kind as SourceKind) });
/** Whether it may say something about the inventory of this customer. Not while it is paused or disconnected. */
export const reachesCustomer = (s: Source, customerId: string | null): boolean => s.state === "active" && reaches(s.may.customers, customerId);

/** The source with this key. It is made with what a new one of its kind may do when it isn't there yet. */
export async function sourceFor(db: Db, kind: SourceKind, key: string, name: string, more: Partial<SourceRules> = {}): Promise<Source> {
  const found = await db.InventorySource.where({ key }).first();
  if (found) return withRules(found);
  await addAll(db, "InventorySource", [{ id: newId(), kind, key, name, rules: json({ ...usualRules(kind), ...more }) }], { skip: true });
  return withRules((await db.InventorySource.where({ key }).first())!);
}
export const byHand = (db: Db) => sourceFor(db, "manual", "manual", BY_HAND);

const FIELDS: { key: string; label: string; type: AssetFieldType; options?: string[]; filterable?: boolean; builtIn?: boolean; help?: string; multiple?: boolean }[] = [
  { key: "asset_owner", label: "Asset owner", type: "person", filterable: true, builtIn: true, help: "Who answers for it. It doesn't give them access." },
  { key: "support_team", label: "Support team", type: "group", filterable: true, builtIn: true },
  { key: "environment", label: "Environment", type: "select", options: ["Production", "Staging", "Test", "Development"], filterable: true, builtIn: true },
  { key: "criticality", label: "Business criticality", type: "select", options: ["Critical", "High", "Medium", "Low"], filterable: true },
  { key: "review_date", label: "Review date", type: "date" },
  { key: "cmdb_link", label: "CMDB link", type: "url" },
  { key: "data_classes", label: "Data classes", type: "multiselect", options: ["Public", "Internal", "Confidential", "Personal data", "Payment data"], filterable: true },
  { key: "managed", label: "Managed", type: "boolean" },
];
/** What the inventory starts with. The three built-in fields are always there; the others can be deleted, and don't come back. */
export async function addInventoryDefaults(db: Db): Promise<void> {
  const first = !(await count(db.InventoryPolicy.where({ id: ORG_POLICY })));
  if (first) await addAll(db, "InventoryPolicy", [{ id: ORG_POLICY }], { skip: true });
  await addAll(
    db,
    "FieldDefinition",
    FIELDS.flatMap((f, order) => (first || f.builtIn ? [{ entity: "asset", key: f.key, label: f.label, type: f.type, options: f.options ?? [], help: f.help ?? "", filterable: !!f.filterable, builtIn: !!f.builtIn, order: order + 1 }] : [])),
    { skip: true },
  );
}
