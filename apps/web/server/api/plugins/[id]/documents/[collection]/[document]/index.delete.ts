import { z } from "zod";

export default defineEventHandler(async (event) => {
  const ctx = await openDocument(event, true);
  const { access, row } = ctx;
  const { revision } = queryValid(event, z.object({ revision: z.coerce.number().int().positive() }));
  if (!await db.PluginDocument.where({ id: row.id, revision }).deleteAndCount()) throw documentConflict();
  await documentActivity(event, ctx, access, row.id, "deleted");
  return { ok: true };
});
