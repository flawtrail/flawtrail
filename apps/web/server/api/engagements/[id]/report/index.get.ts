import { z } from "zod";

// The report workspace: its sections (edited live in the report:<id> room),
// the data its components render (findings, scope, team) and the theme.
// ?drafts=1 shows findings that haven't passed QA yet.
const query = z.object({ drafts: z.enum(["1", "0"]).optional() });

export default defineEventHandler(async (event) => {
  const id = param(event);
  const a = await requireEngagement(event, id, "full");
  const q = queryValid(event, query);
  const [r, lib, versions, threads] = await Promise.all([
    liveReport(id, { drafts: q.drafts === "1" }),
    renderingLibrary(),
    reportVersions(id),
    prisma.commentThread.groupBy({ by: ["field"], where: { engagementId: id, findingId: null, resolved: false }, _count: true }),
  ]);
  const unread = await unreadSections(id);
  const sections = await prisma.reportSection.findMany({ where: { engagementId: id }, orderBy: { order: "asc" }, select: { id: true, title: true, order: true, content: true, updatedAt: true } });
  return {
    sections: sections.map((s) => ({ ...s, changedByAgent: unread.get(s.id) ?? null, updatedAt: s.updatedAt.toISOString(), openThreads: threads.find((t) => t.field === s.id)?._count ?? 0 })),
    content: r.content,
    data: r.data,
    meta: r.meta,
    tokens: r.tokens,
    ...lib,
    versions,
    pictures: await pictureSizes(r.data),
    presence: collabRooms.presence(`report:${id}`),
    access: { canWrite: a.canWrite, canDeliver: a.canDeliver, canManage: a.canManage, canSendLetter: a.canSendLetter && (await orgSettings()).customerLetter },
  };
});
