import { z } from "zod";

export default defineEventHandler(async (event) => {
  const { user, access, row } = await openBoard(event, true);
  const { revision } = queryValid(event, z.object({ revision: z.coerce.number().int().positive() }));
  if (!await db.PluginDocument.where({ id: row.id, revision }).deleteAndCount()) throw boardConflict();
  await boardActivity(event, user, access, row.id, "deleted");
  return { ok: true };
});
