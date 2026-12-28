import { letterChoicesSchema, pdfIsProtected } from "@flawtrail/core";
import { z } from "zod";
import { there } from "@flawtrail/db";

// The customer letter as a file. The choices are kept for the next time, and the
// worker reads them there: it opens the same print view as for a report.
const body = letterChoicesSchema.extend({ format: z.enum(["pdf", "docx"]) });

export default defineEventHandler(async (event) => {
  const id = param(event);
  const { user, engagement } = await requireLetter(event, id);
  const { format, ...choices } = await readValid(event, body);
  if (format === "docx" && !can(user, "reports.word")) deny("Your role can only download reports as PDF.");
  await throttle(event, `report-file:${user.id}`, { limit: 20, windowMs: 60_000, lockMs: 60_000 });
  there(await db.Engagement.where({ id }).updateFirst({ letter: choices }));
  const job = await enqueueJob(format, { engagementId: id, letter: true }, user.id);
  await recordActivity(event, { actor: user, action: "made_letter", entityType: "engagement", entityId: id, engagementId: id, metadata: { format } });
  return { assetId: null, jobId: job.id, password: format === "pdf" && pdfIsProtected((await orgSettings()).pdfPasswords, engagement.pdfProtected) };
});
