import { LOG_FILE_CHARS, isZone } from "@flawtrail/core";
import { z } from "zod";

// A log that was kept elsewhere, as CSV.
const body = z.object({
  text: z.string().min(1).max(LOG_FILE_CHARS, "This file is too large. Split it into several."),
  zone: z.string().max(60).refine(isZone, "Choose a time zone from the list.").default("UTC"),
  fileName: z.string().trim().max(200).default(""),
  /** Without what looks like passwords and tokens. */
  clean: z.boolean().default(false),
});

export default defineEventHandler(async (event) => {
  const id = param(event);
  const a = await requireEngagement(event, id, "write");
  const b = await readValid(event, body);
  const done = await importLog(id, a.user, b.text, b.zone, b.clean);
  if (done.added) await recordActivity(event, { actor: a.user, action: "imported_log", entityType: "engagement", entityId: id, engagementId: id, metadata: { fileName: b.fileName, entries: done.added } });
  return done;
});
