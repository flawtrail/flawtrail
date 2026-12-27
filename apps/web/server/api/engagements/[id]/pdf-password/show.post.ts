// What opens the PDFs of an engagement, for whoever can get those PDFs: the team, and
// those who can open the delivered report. A POST, because the audit log says who looked.
export default defineEventHandler(async (event) => {
  const id = param(event);
  const { user, engagement: e } = await requireEngagement(event, id);
  await throttle(event, `pdf-password:${user.id}`, { limit: 30, windowMs: 10 * 60_000, lockMs: 5 * 60_000 });
  const lock = await pdfLock(id);
  if (!lock) throw createError({ statusCode: 409, statusMessage: "The PDFs of this engagement have no password." });
  await recordActivity(event, { actor: user, action: "read_pdf_password", entityType: "engagement", entityId: id, engagementId: id, metadata: { code: e.code } });
  return { password: lock.password };
});
