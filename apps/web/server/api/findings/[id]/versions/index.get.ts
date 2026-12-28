export default defineEventHandler(async (event) => {
  const id = param(event);
  const a = await requireFinding(event, id);
  if (a.view !== "full") notFound("That finding");
  const rows = await prisma.findingVersion.findMany({ where: { findingId: id }, orderBy: { number: "desc" }, take: 200, select: { number: true, kind: true, createdAt: true, createdById: true, via: true } });
  const people = await prisma.user.findMany({ where: { id: { in: [...new Set(rows.map((r) => r.createdById).filter((x): x is string => !!x))] } }, select: { id: true, name: true } });
  const name = new Map(people.map((p) => [p.id, p.name]));
  return { items: rows.map((r) => ({ number: r.number, kind: r.kind, date: r.createdAt.toISOString(), author: r.createdById ? (name.get(r.createdById) ?? "") : "", /** The app or API key that did it in their name. */ via: r.via })), canRestore: a.canEdit };
});
