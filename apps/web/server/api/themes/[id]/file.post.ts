import { z } from "zod";

// Whoever designs a theme sees its draft as the file that customers get. It is made of the
// draft as it is now: what they type meanwhile isn't in it.
const body = z.object({ format: z.enum(["pdf", "docx"]), /** Of the draft that was on their screen. */ revision: z.string().max(40) });

export default defineEventHandler(async (event) => {
  const user = await requireThemes(event);
  const t = await getTheme(param(event));
  const { format, revision } = await readValid(event, body);
  if (!mayHaveThemeFile(user, format)) throw sayError(403, "theme.noWord");
  assertSameDraft(t, revision);
  await requireWorkingCode(validTokens(t.draft));
  await throttle(event, `report-file:${user.id}`, { limit: 20, windowMs: 60_000, lockMs: 60_000 });
  const job = await askForThemeFile(t, format, user.id);
  await recordActivity(event, { actor: user.id, action: "exported_theme", entityType: "theme", entityId: t.id, metadata: { name: t.name, format } });
  return { jobId: job.id };
});
