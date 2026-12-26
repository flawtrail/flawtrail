import { z } from "zod";

const body = systemPatchSchema.extend({ archived: z.boolean().optional() });

export default defineEventHandler(async (event) => {
  const id = param(event);
  const user = await requirePermission(event, "systems.manage");
  const s = await prisma.system.findFirst({ where: { AND: [{ id }, systemScope(user)] } });
  if (!s) notFound("That system");
  const b = await readValid(event, body);
  if (b.key && b.key !== s.key && (await prisma.system.findUnique({ where: { key: b.key } }))) throw createError({ statusCode: 409, statusMessage: `A system with the key ${b.key} already exists.` });
  const { fields: sent, ...data } = b;
  const defs = await ownFieldsOf("system");
  const fields = sent && mergeFields(defs, s.fields, sent);
  if (fields) assertRequiredFields(defs, { fields }, "saving");
  await prisma.system.update({ where: { id }, data: { ...data, ...(fields ? { fields: fields as object } : {}) } });
  await recordActivity(event, { actor: user, action: "updated_system", entityType: "system", entityId: id, systemId: id, metadata: { key: b.key ?? s.key, changed: Object.keys(b) } });
  return { ok: true };
});
