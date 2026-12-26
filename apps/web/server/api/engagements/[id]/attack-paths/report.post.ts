import { FINDING_DETAILS, showsAttackPaths, type DocNode } from "@flawtrail/core";

// Gives the report a section with the attack paths, before the findings are
// written out: the reader sees where it leads before the details.
export default defineEventHandler(async (event) => {
  const id = param(event);
  const a = await requireEngagement(event, id, "write");
  // What someone is writing right now may already show them.
  await collabRooms.flush(`report:${id}`);
  const content = attackPathSection();
  const section = await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT 1 FROM "Engagement" WHERE id = ${id} FOR UPDATE`;
    const all = await tx.reportSection.findMany({ where: { engagementId: id }, orderBy: { order: "asc" }, select: { id: true, title: true, content: true } });
    const there = all.find((s) => showsAttackPaths(s.content as DocNode | null));
    if (there) return { id: there.id, title: there.title, added: false };
    if (all.length >= 60) throw createError({ statusCode: 409, statusMessage: "A report can have at most 60 sections." });
    const details = all.findIndex((s) => (s.content as DocNode | null)?.content?.some((b) => b.type === "componentBlock" && b.attrs?.name === FINDING_DETAILS));
    const at = details < 0 ? all.length : details;
    const created = await tx.reportSection.create({ data: { engagementId: id, title: "Attack paths", content: content as object, order: at } });
    for (const [i, s] of all.entries()) if (i >= at) await tx.reportSection.update({ where: { id: s.id }, data: { order: i + 1 } });
    return { id: created.id, title: created.title, added: true };
  });
  if (section.added) {
    // An open report gets it in its live document as well.
    await replaceFragment(`report:${id}`, section.id, content, a.user.id);
    await recordActivity(event, { actor: a.user, action: "edited_report", entityType: "engagement", entityId: id, engagementId: id, metadata: { added: section.title } });
  }
  return { id: section.id, title: section.title };
});
