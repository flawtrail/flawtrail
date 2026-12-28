import { z } from "zod";
import { EMPTY_DOC } from "@flawtrail/core";
import { json } from "@flawtrail/db";

const body = z.object({
  name: z.string().trim().min(1).max(120),
  description: z.string().max(400).default(""),
  tags: z.array(z.string().trim().min(1).max(40)).max(12).default([]),
  content: docContentSchema.optional(),
});

export default defineEventHandler(async (event) => {
  const user = await requirePermission(event, "library.manage");
  const b = await readValid(event, body);
  const row = await db.Snippet.create({ name: b.name, description: b.description, tags: b.tags, content: json(b.content ?? EMPTY_DOC), createdById: user.id });
  await recordActivity(event, { actor: user.id, action: "created_snippet", entityType: "snippet", entityId: row.id, metadata: { name: row.name } });
  return row;
});
