import { asField, changeField, fieldImpact, readFieldInput } from "@flawtrail/db/inventory";
import { z } from "zod";
import { orSay } from "../../../../../utils/inventory/settings";

const body = z.object({
  field: z.record(z.string(), z.unknown()),
  /** Says what it does to the values that are there, and saves nothing. */
  preview: z.boolean().default(false),
});

/** The key stays: assets, saved views and rules name a field by it. Everything else can be changed, as far as its values allow. */
export default defineEventHandler(async (event) => {
  const user = await requireInventory(event, "manage");
  const before = await db.FieldDefinition.where({ id: param(event), entity: "asset" }).first();
  if (!before) throw sayError(404, "missing.field");
  const b = await readValid(event, body);
  const read = readFieldInput({ ...b.field, key: before.key });
  if ("error" in read) throw createError({ statusCode: 400, statusMessage: read.error });
  if (b.preview) return { impact: await fieldImpact(db, asField(before), read.field) };
  const { impact } = await orSay(changeField(db, before.id, read.field));
  await recordActivity(event, { actor: user, action: "updated_field", entityType: "field", entityId: before.id, metadata: { entity: "asset", key: before.key, label: read.field.label, ...(before.type !== read.field.type && { from: before.type, to: read.field.type }) } });
  return { impact };
});
