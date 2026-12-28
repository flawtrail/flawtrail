export default defineEventHandler(async (event) => {
  const id = param(event);
  const a = await requireFinding(event, id);
  if (a.view !== "full") notFound("That finding");
  const rows = await db.FindingVersion.where({ findingId: id }).orderBy((f) => f.number.desc()).limit(200).select("number", "kind", "createdAt", "createdById", "via").all();
  const people = await db.User.where((u) => u.id.in([...new Set(rows.map((r) => r.createdById).filter((x): x is string => !!x))])).select("id", "name").all();
  const name = new Map(people.map((p) => [p.id, p.name]));
  return { items: rows.map((r) => ({ number: r.number, kind: r.kind, date: r.createdAt.toISOString(), author: r.createdById ? (name.get(r.createdById) ?? "") : "", /** The app or API key that did it in their name. */ via: r.via })), canRestore: a.canEdit };
});
