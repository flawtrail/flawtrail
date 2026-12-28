import { ENGAGEMENT_STATUS_META, isAway, pdfIsProtected, type EngagementStatus } from "@flawtrail/core";

// One engagement: the workspace header, the team, systems, scope and counts.
// Owners get the delivered view: what was released to them and nothing else.
export default defineEventHandler(async (event) => {
  const id = param(event);
  // Its page also says that it is locked away. What was in it isn't in the database then.
  const a = await requireEngagementEvenLocked(event, id);
  const full = a.view === "full";
  const e = await prisma.engagement.findUniqueOrThrow({
    where: { id },
    include: {
      vendor: { select: { id: true, name: true } },
      customer: customerSelect,
      theme: { select: { id: true, name: true } },
      members: { orderBy: { addedAt: "asc" }, include: { user: { select: { id: true, name: true, title: true, kind: true, vendor: { select: { name: true } } } } } },
      systems: { include: { system: { select: { id: true, key: true, name: true, criticality: true, ...ownersSelect } } } },
      scope: { orderBy: [{ inScope: "desc" }, { order: "asc" }, { createdAt: "asc" }], include: { system: { select: { id: true, key: true, name: true } } } },
      reports: { orderBy: { number: "desc" }, select: { id: true, number: true, kind: true, versionLabel: true, note: true, createdAt: true, pdfAssetId: true, createdBy: { select: { name: true } } } },
      checklists: { include: { items: { select: { status: true } } }, orderBy: { createdAt: "asc" } },
      _count: { select: { notes: true, imports: true, paths: true } },
    },
  });
  const tally = (await findingTallies([id], full ? {} : { releasedOnly: true, systemIds: a.systemIds })).get(id)!;
  if (full && !isAway(e.lock)) {
    await prisma.engagementView.upsert({ where: { userId_engagementId: { userId: a.user.id, engagementId: id } }, update: { openedAt: new Date() }, create: { userId: a.user.id, engagementId: id } });
  }
  // Whoever follows the fixes at a customer gets those without a system too.
  const followed = full && !!e.customer && !!tally.noSystem && (await prisma.user.count({ where: contactsAt(e.customer.id) })) > 0;
  const [leads, org, asked, lastTime, again] = await Promise.all([full ? openLeads(id) : 0, orgSettings(), full ? askedForIn(a.user, id) : null, full ? fromLastTime(a.user, e) : null, testAgainAfter(a.user, e)]);
  const iso = (d: Date | null) => (d ? d.toISOString() : null);
  const systems = e.systems.map((s) => s.system).filter((s) => full || !a.systemIds || a.systemIds.includes(s.id));
  return {
    id: e.id,
    code: e.code,
    title: e.title,
    type: e.type,
    status: e.status,
    statusLabel: ENGAGEMENT_STATUS_META[e.status as EngagementStatus]?.label ?? e.status,
    summary: e.summary,
    subtitle: e.subtitle,
    versionLabel: e.versionLabel,
    label: e.label,
    language: e.language,
    fields: e.fields,
    aiExcluded: e.aiExcluded,
    pluginsExcluded: e.pluginsExcluded,
    agentsInReport: e.agentsInReport,
    pdf: { mode: org.pdfPasswords, protected: pdfIsProtected(org.pdfPasswords, e.pdfProtected) },
    startDate: iso(e.startDate),
    endDate: iso(e.endDate),
    deliveredAt: iso(e.deliveredAt),
    closedAt: iso(e.closedAt),
    createdAt: iso(e.createdAt),
    updatedAt: iso(e.updatedAt),
    vendor: e.vendor,
    customer: customerOf(a.user, e.customer),
    theme: e.theme,
    /** The version of a theme its report stays on; null when it follows its theme. */
    keeps: full ? await keptTheme(e.themeVersionId) : null,
    team: e.members.map((m) => ({ id: m.user.id, name: m.user.name, title: m.user.title, kind: m.user.kind, vendor: m.user.vendor?.name ?? null, role: m.role })),
    systems: systems.map((s) => ({ id: s.id, key: s.key, name: s.name, criticality: s.criticality, owners: ownerList(s) })),
    scope: e.scope.map((s) => ({ id: s.id, kind: s.kind, value: s.value, notes: s.notes, inScope: s.inScope, system: s.system, order: s.order })),
    reports: e.reports.map((r) => ({ id: r.id, number: r.number, kind: r.kind, versionLabel: r.versionLabel, note: r.note, createdAt: iso(r.createdAt), hasPdf: !!r.pdfAssetId, author: r.createdBy?.name ?? "" })),
    checklists: full
      ? e.checklists.map((c) => ({ id: c.id, name: c.name, total: c.items.length, done: c.items.filter((i) => i.status !== "untested" && i.status !== "in_progress").length, failed: c.items.filter((i) => i.status === "fail").length }))
      : [],
    counts: { notes: full ? e._count.notes : 0, imports: full ? e._count.imports : 0, openLeads: leads, attackPaths: full ? e._count.paths : 0 },
    /** What somebody asked for when it was planned, and what was still open after the test before. For the team. */
    asked,
    lastTime,
    /** Whether they can ask for the next test from here, and which systems should have one. */
    again,
    findings: followed ? { ...tally, noSystem: 0 } : tally,
    access: { view: a.view, role: a.role, canWrite: a.canWrite, canReview: a.canReview, canManage: a.canManage, canDeliver: a.canDeliver, canShare: a.canSendLetter && org.reportLinks, canImport: a.canWrite && can(a.user, "imports.run") },
    lock: await lockOf(a),
    cleanUp: await cleanUpOf(a),
  };
});
