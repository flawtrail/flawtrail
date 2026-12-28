import { z } from "zod";
import { json, there } from "@flawtrail/db";

const body = z.object({
  name: z.string().trim().min(1).max(120).optional(),
  description: z.string().max(500).optional(),
  draft: z.unknown().optional(),
  /** Leave what a shared theme wanted filled in empty, and stop asking. */
  settled: z.literal(true).optional(),
});

// Save the draft (the designer autosaves). Nothing a report shows changes
// until the draft is published.
export default defineEventHandler(async (event) => {
  const user = await requireThemes(event);
  const t = await getTheme(param(event));
  if (t.archived) throw createError({ statusCode: 409, statusMessage: "Restore the theme before editing it." });
  const b = await readValid(event, body);
  const draft = b.draft === undefined ? undefined : validTokens(b.draft);
  there(await db.Theme.where({ id: t.id }).updateFirst({ name: b.name, description: b.description, draft: json(draft), origin: b.settled ? withoutTodo(t.origin) : undefined }));
  if (b.name && b.name !== t.name) {
    await recordActivity(event, { actor: user.id, action: "updated_theme", entityType: "theme", entityId: t.id, metadata: { name: b.name, renamedFrom: t.name } });
  }
  return themeSummary(t.id, user);
});
