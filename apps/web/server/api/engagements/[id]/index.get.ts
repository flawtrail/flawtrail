import { ENGAGEMENT_STATUS_META, isAway, pdfIsProtected, type EngagementStatus } from "@flawtrail/core";
import { always, count, there, yesFirst } from "@flawtrail/db";
import { iconSource } from "@flawtrail/plugin-kit/icon";
import { isKept, scopeKeepers } from "../../../utils/plugins/scope";

// One engagement: the workspace header, the team, systems, scope and counts.
// Owners get the delivered view: what was released to them and nothing else.
export default defineEventHandler(async (event) => {
  const id = param(event);
  // Its page also says that it is locked away. What was in it isn't in the database then.
  const a = await requireEngagementEvenLocked(event, id);
  const full = a.view === "full";
  const e = there(await db.Engagement.where({ id })
    .include("vendor", (v) => v.select("id", "name"))
    .include("customer", (c) => c.with(customerSelect))
    .include("theme", (t) => t.select("id", "name"))
    .include("members", (e) => e.orderBy((en) => en.addedAt.asc()).include("user", (u) => always(u.select("id", "name", "title", "kind").include("vendor", (v) => v.select("name")))))
    .include("systems", (e) => e.include("system", (s) => always(s.with(ownersSelect).select("id", "key", "name", "criticality"))))
    .include("scope", (s) => s.orderBy([yesFirst((sc) => sc.inScope), (sc) => sc.order.asc(), (sc) => sc.createdAt.asc()]).include("system", (sy) => sy.select("id", "key", "name")))
    .include("reports", (r) => r.orderBy((re) => re.number.desc()).select("id", "number", "kind", "versionLabel", "note", "createdAt", "pdfAssetId").include("createdBy", (u) => u.select("name")))
    .include("checklists", (e) => e.orderBy((en) => en.createdAt.asc()).include("items", (c) => c.select("status")))
    .include("notes", (e) => e.count())
    .include("imports", (i) => i.count())
    .include("paths", (a) => a.count())
    .first());
  const tally = (await findingTallies([id], full ? {} : { releasedOnly: true, systemIds: a.systemIds })).get(id)!;
  if (full && !isAway(e.lock)) {
    await db.EngagementView.upsert({ create: { userId: a.user.id, engagementId: id }, update: { openedAt: new Date() }, conflictOn: ["userId", "engagementId"] });
  }
  // Whoever follows the fixes at a customer gets those without a system too.
  const followed = full && !!e.customer && !!(tally.noSystem || tally.unseen) && (await count(db.User.where(contactsAt(e.customer.id)))) > 0;
  const [leads, org, asked, lastTime, again] = await Promise.all([full ? openLeads(id) : 0, orgSettings(), full ? askedForIn(a.user, id) : null, full ? fromLastTime(a.user, e) : null, testAgainAfter(a.user, e)]);
  const keepers = full && e.scope.some(isKept) ? [...(await scopeKeepers(e)).values()].filter((p) => e.scope.some((s) => isKept(s) && s.pluginId === p.id)) : [];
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
    scope: e.scope.map((s) => ({ id: s.id, kind: s.kind, value: s.value, notes: s.notes, inScope: s.inScope, system: s.system, order: s.order, from: (isKept(s) && keepers.find((p) => p.id === s.pluginId)?.id) || null })),
    /** The plugins that keep targets of the scope up to date. */
    scopeFrom: keepers.map(({ id, repository, package: { manifest, iconSvg } }) => ({ id, repository, name: manifest.name, icon: manifest.icon, iconImage: iconSource(iconSvg) })),
    reports: e.reports.map((r) => ({ id: r.id, number: r.number, kind: r.kind, versionLabel: r.versionLabel, note: r.note, createdAt: iso(r.createdAt), hasPdf: !!r.pdfAssetId, author: r.createdBy?.name ?? "" })),
    checklists: full
      ? e.checklists.map((c) => ({ id: c.id, name: c.name, total: c.items.length, done: c.items.filter((i) => i.status !== "untested" && i.status !== "in_progress").length, failed: c.items.filter((i) => i.status === "fail").length }))
      : [],
    counts: { notes: full ? e.notes : 0, imports: full ? e.imports : 0, openLeads: leads, attackPaths: full ? e.paths : 0 },
    /** What somebody asked for when it was planned, and what was still open after the test before. For the team. */
    asked,
    lastTime,
    /** Whether they can ask for the next test from here, and which systems should have one. */
    again,
    findings: followed ? { ...tally, noSystem: 0, unseen: 0 } : tally,
    access: { view: a.view, role: a.role, canWrite: a.canWrite, canReview: a.canReview, canManage: a.canManage, canDeliver: a.canDeliver, canShare: a.canSendLetter && org.reportLinks, canImport: a.canWrite && can(a.user, "imports.run") },
    lock: await lockOf(a),
    cleanUp: await cleanUpOf(a),
  };
});
