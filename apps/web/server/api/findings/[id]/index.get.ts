import { findingRef } from "@flawtrail/core";
import { findingFieldsFor, and, there } from "@flawtrail/db";

export default defineEventHandler(async (event) => {
  const id = param(event);
  const a = await requireFinding(event, id);
  const f = there(await db.Finding.where({ id }).with(findingInclude).first());
  const agents = await db.User.where((u) => and(u.kind.eq("agent"), u.id.in(f.evidence.flatMap((e) => e.createdById ?? [])))).select("id", "name").all();
  const out = serializeFinding(f, a, new Map(agents.map((u) => [u.id, u.name])));

  // Neighbours in the engagement, for moving through findings with the keyboard.
  const siblings = await db.Finding.where({ engagementId: f.engagementId })
    .where(a.view === "full" ? (fi) => (f.state === "triage" ? fi.state.eq("triage") : fi.state.notIn(["triage", "dismissed"])) : (f) => f.releasedAt.isNotNull())
    .where(await findingScope(a.user))
    .orderBy([(f) => f.number.asc(), (f) => f.createdAt.asc()])
    .select("id", "number", "title", "severity", "createdAt")
    .all();
  const i = siblings.findIndex((s) => s.id === id);
  const near = (s: (typeof siblings)[number] | undefined) => (s ? { id: s.id, ref: s.number ? findingRef(s.number) : null, title: s.title } : null);
  const [attackPaths, more, changes] = await Promise.all([a.view === "full" ? attackPathsWith(id) : [], findingFieldsFor(db, a.engagement.engagement), a.view === "full" ? agentChanges((f) => f.id.eq(id)) : null]);
  return { ...out, fieldDefs: more.fields, theme: a.view === "full" ? more.theme : "", attackPaths, changedByAgent: changes?.get(id) ?? null, plugins: !f.engagement.pluginsExcluded, prev: near(siblings[i - 1]), next: near(siblings[i + 1]), presence: a.view === "full" ? collabRooms.presence(`finding:${id}`) : [] };
});
