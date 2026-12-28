import { z } from "zod";
import { pdfIsProtected } from "@flawtrail/core";

// The report as a file: a PDF, or a Word file to go on writing in. Of a
// delivered version (anyone who can see the engagement) or of the live report
// (the team). A delivered version's PDF is made once and kept; everything else
// is made when somebody asks for it. Word has a permission of its own.
const body = z.object({ format: z.enum(["pdf", "docx"]), version: z.number().int().min(1).optional(), drafts: z.boolean().default(false) });

export default defineEventHandler(async (event) => {
  const id = param(event);
  const a = await requireEngagement(event, id);
  const { format, version, ...b } = await readValid(event, body);
  if (!version && a.view !== "full") notFound("That engagement");
  if (format === "docx" && !can(a.user, "reports.word")) deny("Your role can only download reports as PDF.");
  /** They hear that they need one to open it. */
  const hasPassword = async () => pdfIsProtected((await orgSettings()).pdfPasswords, a.engagement.pdfProtected);
  const action = format === "pdf" ? "exported_pdf" : "exported_word";
  if (version) {
    const v = await prisma.reportVersion.findUnique({ where: { engagementId_number: { engagementId: id, number: version } }, select: { pdfAssetId: true } });
    if (!v) notFound("That version");
    if (format === "pdf" && v.pdfAssetId) {
      await recordActivity(event, { actor: a.user, action, entityType: "engagement", entityId: id, engagementId: id, metadata: { version } });
      return { assetId: v.pdfAssetId, jobId: null, password: await hasPassword() };
    }
  }
  if (a.engagement.lock === "locking") deny(lockWords("locking")!);
  await throttle(event, `report-file:${a.user.id}`, { limit: 20, windowMs: 60_000, lockMs: 60_000 });
  const job = await enqueueJob(format, { engagementId: id, version: version ?? null, attach: format === "pdf" && !!version, drafts: !version && b.drafts }, a.user.id);
  await recordActivity(event, { actor: a.user, action, entityType: "engagement", entityId: id, engagementId: id, metadata: { version: version ?? null, drafts: b.drafts } });
  return { assetId: null, jobId: job.id, password: format === "pdf" && (await hasPassword()) };
});
