import { TEMPLATE_FILES_MAX } from "@flawtrail/core";
import { z } from "zod";
import { addAll } from "@flawtrail/db";

const MAX_BYTES = 30 * 1024 * 1024;

// A library people have elsewhere. As with findings, the browser reads the
// files and shows what is in them first (ImportTemplatesDialog), so this
// gets templates, not files. All or nothing.
const body = z.object({ templates: z.array(findingTemplateSchema).min(1).max(TEMPLATE_FILES_MAX) });

export default defineEventHandler(async (event) => {
  const user = await requireLibraryWrite(event);
  await throttle(event, `import-templates:${user.id}`, { limit: 20, windowMs: 10 * 60_000, lockMs: 60_000 });
  if (Number(getHeader(event, "content-length") ?? 0) > MAX_BYTES) throw createError({ statusCode: 413, statusMessage: "The import is too large. Import fewer templates at a time." });
  const { templates } = await readValid(event, body);
  const count = await addAll(db, "FindingTemplate", templates.map((t) => ({ ...templateData(t), createdById: user.id })));
  await recordActivity(event, { actor: user, action: "imported_templates", entityType: "template", metadata: { created: count } });
  return { created: count };
});
