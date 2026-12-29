import { FINDING_DETAILS, showsAttackPaths, type DocNode } from "@flawtrail/core";
import { sql } from "@flawtrail/db";

// Gives the report a section with the attack paths, before the findings are
// written out: the reader sees where it leads before the details.
export default defineEventHandler(async (event) => {
  const id = param(event);
  const a = await requireEngagement(event, id, "write");
  // What someone is writing right now may already show them.
  await collabRooms.flush(`report:${id}`);
  const content = attackPathSection();
  const section = await db.transaction(async (tx) => {
    await tx.run(sql`SELECT 1 FROM "Engagement" WHERE id = ${id} FOR NO KEY UPDATE`);
    const all = await tx.ReportSection.where({ engagementId: id }).orderBy((r) => r.order.asc()).select("id", "title", "content").all();
    const there = all.find((s) => showsAttackPaths(s.content as DocNode | null));
    if (there) return { id: there.id, title: there.title, added: false };
    const details = all.findIndex((s) => (s.content as DocNode | null)?.content?.some((b) => b.type === "componentBlock" && b.attrs?.name === FINDING_DETAILS));
    const created = await insertSection(tx, id, { title: "Attack paths", content }, () => (details < 0 ? all.length : details));
    return { id: created.id, title: created.title, added: true };
  });
  if (section.added) {
    // An open report gets it in its live document as well.
    await replaceFragment(`report:${id}`, section.id, content, a.user.id);
    await recordActivity(event, { actor: a.user, action: "edited_report", entityType: "engagement", entityId: id, engagementId: id, metadata: { added: section.title } });
  }
  return { id: section.id, title: section.title };
});
