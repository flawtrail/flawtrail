import { z } from "zod";
import { plus } from "@flawtrail/db";

// Public: the PDF behind a link, for whoever has its password as well. That one file,
// and nothing else from here.
const body = z.object({ token: z.string().max(100), password: z.string().min(1).max(200) });

export default defineEventHandler(async (event) => {
  const b = await readValid(event, body);
  const link = await unlock(event, b.token, b.password);
  const { engagementId, number, pdfAsset } = link.version;
  if (!pdfAsset) {
    await askForPdf(engagementId, number, link.createdById);
    throw createError({ statusCode: 409, statusMessage: "The PDF is still being generated. Try again in a minute." });
  }
  await throttleKey(`shared-file:${link.id}`, { limit: 20, windowMs: 10 * 60_000, lockMs: 10 * 60_000 });
  const file = await readAsset(pdfAsset.path)
    .then((stored) => asItLeaves(stored, engagementId))
    .catch((e: Error) => {
      // What is wrong is for the team, not for somebody outside.
      console.error("[shared] a report by link could not be sent", e.message);
      throw createError({ statusCode: 503, statusMessage: "The report can't be downloaded right now. Contact the person who sent you the link." });
    });

  // Only now, so that nothing counts that nobody got. And not when somebody ended it in the meantime.
  const now = new Date();
  const count = await db.ReportLink.where({ id: link.id, endedAt: null }).updateAndCount((r) => ({ opened: plus(r.opened, 1), lastOpenedAt: now }));
  if (!count) throw linkGone();
  const first = !!(await db.ReportLink.where({ id: link.id, firstOpenedAt: null }).updateAndCount({ firstOpenedAt: now }));
  await recordActivity(event, { actor: null, action: "opened_report_link", entityType: "engagement", entityId: engagementId, engagementId, metadata: { ...aboutLink(link), first } });

  setResponseHeaders(event, {
    "Content-Type": "application/pdf",
    "Content-Length": String(file.length),
    "Content-Disposition": contentDisposition(pdfAsset.originalName || "report.pdf"),
    "Content-Security-Policy": "default-src 'none'; frame-ancestors 'none'",
  });
  return file;
});
