import { findingRef } from "@flawtrail/core";
import { findingFieldsFor } from "@flawtrail/db";

export default defineEventHandler(async (event) => {
  const id = param(event);
  const a = await requireFinding(event, id);
  const f = await prisma.finding.findUniqueOrThrow({ where: { id }, include: findingInclude });
  const agents = await prisma.user.findMany({ where: { kind: "agent", id: { in: f.evidence.flatMap((e) => e.createdById ?? []) } }, select: { id: true, name: true } });
  const out = serializeFinding(f, a, new Map(agents.map((u) => [u.id, u.name])));

  // Neighbours in the engagement, for moving through findings with the keyboard.
  const siblings = await prisma.finding.findMany({
    where: { AND: [{ engagementId: f.engagementId }, a.view === "full" ? { state: f.state === "triage" ? "triage" : { notIn: ["triage", "dismissed"] } } : { releasedAt: { not: null } }, await findingScope(a.user)] },
    select: { id: true, number: true, title: true, severity: true, createdAt: true },
    orderBy: [{ number: "asc" }, { createdAt: "asc" }],
  });
  const i = siblings.findIndex((s) => s.id === id);
  const near = (s: (typeof siblings)[number] | undefined) => (s ? { id: s.id, ref: s.number ? findingRef(s.number) : null, title: s.title } : null);
  const [attackPaths, more, changes] = await Promise.all([a.view === "full" ? attackPathsWith(id) : [], findingFieldsFor(prisma, a.engagement.engagement), a.view === "full" ? agentChanges({ id }) : null]);
  return { ...out, fieldDefs: more.fields, theme: a.view === "full" ? more.theme : "", attackPaths, changedByAgent: changes?.get(id) ?? null, plugins: !f.engagement.pluginsExcluded, prev: near(siblings[i - 1]), next: near(siblings[i + 1]), presence: a.view === "full" ? collabRooms.presence(`finding:${id}`) : [] };
});
