import { z } from "zod";
import { pdfIsProtected, pdfPasswordProblem, PDF_PASSWORD_MAX } from "@flawtrail/core";
import { encryptSecret, there } from "@flawtrail/db";

// Whether the PDFs of an engagement have a password, and which. What the organisation
// decided for everybody stands above it.
const body = z.object({
  on: z.boolean().optional(),
  /** Their own words, or null for a new one that is made here. */
  password: z.string().max(PDF_PASSWORD_MAX * 2).nullable().optional(),
});

export default defineEventHandler(async (event) => {
  const id = param(event);
  const { user, engagement: e } = await requireEngagement(event, id, "manage");
  const b = await readValid(event, body);
  const { pdfPasswords: mode, orgName } = await orgSettings();
  if (mode === "never") throw createError({ statusCode: 409, statusMessage: "PDF passwords are turned off in Settings." });
  if (mode === "always" && b.on === false) throw createError({ statusCode: 409, statusMessage: "Your organisation requires a password on every PDF, so you can't turn it off here." });
  const on = pdfIsProtected(mode, b.on ?? e.pdfProtected);
  if (b.password !== undefined && !on) throw createError({ statusCode: 409, statusMessage: "Turn on the PDF password first." });
  // An empty one is a bad one, not a wish for a new one.
  if (typeof b.password === "string") {
    const customer = e.customerId ? await db.Customer.where({ id: e.customerId }).select("name").first() : null;
    const problem = pdfPasswordProblem(b.password, [e.code, e.title, orgName, customer?.name ?? ""]);
    if (problem) throw createError({ statusCode: 400, statusMessage: problem });
  }
  const switched = b.on !== undefined && b.on !== e.pdfProtected;
  const password = b.password === undefined ? undefined : encryptSecret(b.password ?? newPdfPassword());
  await db.transaction(async (tx) => {
    if (switched) there(await tx.Engagement.where({ id }).updateFirst({ pdfProtected: b.on }));
    if (password) await tx.PdfPassword.upsert({ create: { engagementId: id, password }, update: { password }, conflictOn: ["engagementId"] });
  });
  const said = { actor: user, entityType: "engagement", entityId: id, engagementId: id } as const;
  if (switched) await recordActivity(event, { ...said, action: b.on ? "turned_on_pdf_password" : "turned_off_pdf_password", metadata: { code: e.code } });
  if (password) await recordActivity(event, { ...said, action: "changed_pdf_password", metadata: { code: e.code, how: b.password ? "written" : "made" } });
  return { mode, on };
});
