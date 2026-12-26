import { SPELLING_MAX_CHARS, spellingRequestSchema } from "@flawtrail/core";

// Up to three bytes a character in UTF-8, and some room for the JSON around it.
const MAX_BODY_BYTES = SPELLING_MAX_CHARS * 3 + 1024;

// Check a passage for spelling and grammar, for people who write findings.
// The text goes to the operator's own LanguageTool server and is neither
// stored nor logged.
export default defineEventHandler(async (event) => {
  const user = await requirePermission(event, "findings.write");
  await throttle(event, `spelling:${user.id}`, { limit: 240, windowMs: 60_000, lockMs: 30_000 });
  // A request that doesn't say how long it is could be any length.
  const declared = Number(getHeader(event, "content-length"));
  if (!(declared <= MAX_BODY_BYTES)) throw createError({ statusCode: 413, statusMessage: "That text is too long to check at once." });
  const { text, language } = await readValid(event, spellingRequestSchema);
  return { issues: await checkSpelling(text, language) };
});
