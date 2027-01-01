import { z } from "zod";

export default defineEventHandler(async (event) => {
  const { row, access } = await openDocument(event);
  const { since } = queryValid(event, z.object({ since: z.coerce.number().int().optional() }));
  // The common case when another editor has made no changes avoids loading the document.
  if (since === row.revision) return { unchanged: true as const, writable: access.writable };
  const content = await db.PluginDocument.select("revision", "title", "author", "content").first({ id: row.id });
  if (!content) throw sayError(404, "documents.missing");
  return { ...content, id: row.id, unchanged: false as const, ...access };
});
