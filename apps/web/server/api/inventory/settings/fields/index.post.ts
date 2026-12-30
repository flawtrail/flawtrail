import { count, isTaken, json } from "@flawtrail/db";
import { readFieldInput } from "@flawtrail/db/inventory";

const MOST = 200;

export default defineEventHandler(async (event) => {
  const user = await requireInventory(event, "manage");
  const read = readFieldInput(await readBody(event));
  if ("error" in read) throw createError({ statusCode: 400, statusMessage: read.error });
  const { preset, rules, ...f } = read.field;
  const there = await count(db.FieldDefinition.where({ entity: "asset" }));
  if (there >= MOST) throw sayError(400, "inventory.tooManyFields", { count: MOST });
  const row = await db.FieldDefinition.create({ entity: "asset", ...f, preset: json((preset ?? null) as never), rules: json(rules), order: there + 1 }).catch((e: unknown) => {
    if (isTaken(e)) throw sayError(409, "inventory.fieldKeyTaken", { key: f.key });
    throw e;
  });
  await recordActivity(event, { actor: user, action: "created_field", entityType: "field", entityId: row.id, metadata: { entity: "asset", key: row.key, label: row.label } });
  return { id: row.id };
});
