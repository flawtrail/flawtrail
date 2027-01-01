import { z } from "zod";

export default defineEventHandler(async (event) => {
  const { row, config, access } = await openBoard(event);
  const { since } = queryValid(event, z.object({ since: z.coerce.number().int().optional() }));
  // The common case while another person is drawing loads no image or scene.
  if (since === row.revision) return { unchanged: true as const, writable: access.writable };
  const scene = await db.PluginDocument.select("revision", "title", "author", "content").first({ id: row.id });
  if (!scene) throw sayError(404, "boards.missing");
  return { ...scene, id: row.id, unchanged: false as const, ...access, libraries: config.libraries };
});
