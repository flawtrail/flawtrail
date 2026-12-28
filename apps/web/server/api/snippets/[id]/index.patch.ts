import { z } from "zod";
import { json, there } from "@flawtrail/db";

const body = z.object({
  name: z.string().trim().min(1).max(120).optional(),
  description: z.string().max(400).optional(),
  tags: z.array(z.string().trim().min(1).max(40)).max(12).optional(),
  content: docContentSchema.optional(),
});

// Snippets are copied into findings and report sections when inserted, so
// editing one never changes text that already uses it.
export default defineEventHandler(async (event) => {
  const user = await requirePermission(event, "library.manage");
  const id = param(event);
  if (!(await db.Snippet.first({ id }))) notFound("That snippet");
  const b = await readValid(event, body);
  const row = there(await db.Snippet.where({ id }).updateFirst({ ...b, content: json(b.content) }));
  if (b.name || b.description !== undefined || b.tags) {
    await recordActivity(event, { actor: user.id, action: "updated_snippet", entityType: "snippet", entityId: id, metadata: { name: row.name } });
  }
  return row;
});
