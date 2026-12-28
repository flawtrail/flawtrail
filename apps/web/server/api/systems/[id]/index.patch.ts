import { z } from "zod";
import { json, there } from "@flawtrail/db";

const body = systemPatchSchema.extend({ archived: z.boolean().optional() });

export default defineEventHandler(async (event) => {
  const id = param(event);
  const user = await requirePermission(event, "systems.manage");
  const s = await db.System.where({ id }).where(systemScope(user)).first();
  if (!s) notFound("That system");
  const b = await readValid(event, body);
  if (b.key && b.key !== s.key && (await db.System.first({ key: b.key }))) throw createError({ statusCode: 409, statusMessage: `A system with the key ${b.key} already exists.` });
  const { fields: sent, ...data } = b;
  const defs = await ownFieldsOf("system");
  const fields = sent && mergeFields(defs, s.fields, sent);
  if (fields) assertRequiredFields(defs, { fields }, "saving");
  there(await db.System.where({ id }).updateFirst({ ...data, ...(fields ? { fields: json(fields) } : {}) }));
  await recordActivity(event, { actor: user, action: "updated_system", entityType: "system", entityId: id, systemId: id, metadata: { key: b.key ?? s.key, changed: Object.keys(b) } });
  return { ok: true };
});
