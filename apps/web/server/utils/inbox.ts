import { OPEN_ENGAGEMENTS, cweName, findingRef, matchPlaces, owaspName, type DocNode, type Place } from "@flawtrail/core";
import type { InboxItem, Prisma } from "@flawtrail/db";
import type { H3Event } from "h3";
import { z } from "zod";
import type { SessionUser } from "./auth";
import { FILE_FACTS, type EvidenceInput } from "./evidence";
import { pluginOf } from "./plugins/inbox";

// The shared inbox: findings that nobody could place yet. Testers, agents and
// plugins report here without choosing an engagement or a system; people with
// inbox.triage put each report where it belongs, or dismiss it. A report is
// not a finding: lists, statistics, reports and plugins don't see it until it
// is accepted. Then it becomes one, in an engagement.
//
// People who may not sort see only what they reported themselves, and what
// came of it. Where it went they learn only when they can open it there.

/** How many reports one account can have waiting, so that nobody fills the inbox. */
export const INBOX_WAITING_MAX = 200;
export const INBOX_EVIDENCE_MAX = 50;

export const maySortInbox = (user: SessionUser) => can(user, "inbox.triage");
/** Agents report through their own API (reportToInbox), and plugins through theirs (plugins/inbox.ts). */
export const mayReport = (user: SessionUser) => can(user, "findings.write") || maySortInbox(user);

export async function requireInboxItem(event: H3Event, id: string): Promise<{ user: SessionUser; item: InboxItem }> {
  const user = await requireUser(event);
  const item = await prisma.inboxItem.findFirst({ where: { AND: [{ id }, inboxScope(user)] } });
  if (!item) notFound("That report");
  return { user, item };
}

export async function assertRoomInInbox(reporterId: string): Promise<void> {
  if ((await prisma.inboxItem.count({ where: { reporterId, state: "waiting" } })) >= INBOX_WAITING_MAX) {
    throw createError({ statusCode: 409, statusMessage: `${INBOX_WAITING_MAX} of your reports are already waiting in the inbox. Wait until some of them are triaged.` });
  }
}

// ---------------------------------------------------------------------------
// Output

export const inboxListSelect = {
  id: true,
  title: true,
  severity: true,
  state: true,
  source: true,
  reason: true,
  findingId: true,
  revision: true,
  changedAt: true,
  createdAt: true,
  decidedAt: true,
  reporter: { select: { id: true, name: true, kind: true } },
  decidedBy: { select: { id: true, name: true } },
  system: { select: { id: true, key: true, name: true } },
  _count: { select: { evidence: true } },
} satisfies Prisma.InboxItemSelect;
type InboxListRow = Prisma.InboxItemGetPayload<{ select: typeof inboxListSelect }>;

export interface InboxOutcome {
  id: string;
  ref: string | null;
  title: string;
  engagementId: string;
}

/** What reports became, as far as this person can open it. */
export async function inboxOutcomes(user: SessionUser, findingIds: (string | null)[]): Promise<Map<string, InboxOutcome>> {
  const ids = findingIds.filter((id): id is string => !!id);
  if (!ids.length) return new Map();
  const rows = await prisma.finding.findMany({ where: { AND: [{ id: { in: ids } }, await findingScope(user)] }, select: { id: true, number: true, title: true, engagement: { select: { id: true, code: true } } } });
  return new Map(rows.map((f) => [f.id, { id: f.id, ref: f.number ? findingRef(f.number, f.engagement.code) : null, title: f.title, engagementId: f.engagement.id }]));
}

export function inboxListItem(i: InboxListRow, outcomes: Map<string, InboxOutcome>) {
  return {
    id: i.id,
    title: i.title,
    severity: i.severity,
    state: i.state as "waiting" | "accepted" | "dismissed",
    source: i.source as "manual" | "agent" | "plugin",
    reason: i.reason,
    /** Goes up with each change by whoever reported it. */
    revision: i.revision,
    changedAt: i.changedAt?.toISOString() ?? null,
    createdAt: i.createdAt.toISOString(),
    decidedAt: i.decidedAt?.toISOString() ?? null,
    reporter: i.reporter,
    decidedBy: i.decidedBy,
    system: i.system,
    evidenceCount: i._count.evidence,
    finding: i.findingId ? (outcomes.get(i.findingId) ?? null) : null,
  };
}

const inboxInclude = {
  reporter: inboxListSelect.reporter,
  decidedBy: inboxListSelect.decidedBy,
  system: inboxListSelect.system,
  _count: inboxListSelect._count,
  evidence: { orderBy: [{ order: "asc" }, { createdAt: "asc" }], include: { asset: { select: FILE_FACTS } } },
} satisfies Prisma.InboxItemInclude;

/** Who may take a decision back: whoever sorts, and people who withdrew their own report. Never while its finding is there. */
function mayRestore(user: SessionUser, i: Pick<InboxItem, "state" | "decidedById" | "findingId">): boolean {
  if (i.state === "waiting" || (i.state === "accepted" && i.findingId)) return false;
  return maySortInbox(user) || (i.state === "dismissed" && i.decidedById === user.id);
}

export function assertMayRestore(user: SessionUser, item: InboxItem): void {
  if (item.state === "waiting") throw createError({ statusCode: 409, statusMessage: "This report is already waiting in the inbox." });
  if (item.state === "accepted" && item.findingId) throw createError({ statusCode: 409, statusMessage: "This report is already a finding. Dismiss the finding instead." });
  if (!mayRestore(user, item)) deny("Only people who triage the inbox can move this back.");
}

export async function inboxDetail(user: SessionUser, id: string) {
  const i = await prisma.inboxItem.findUniqueOrThrow({ where: { id }, include: inboxInclude });
  const sorts = maySortInbox(user);
  return {
    ...inboxListItem(i, await inboxOutcomes(user, [i.findingId])),
    /** As it was first sent, when it was changed since. */
    original: i.original as Record<string, unknown> | null,
    hint: i.hint,
    /** The plugin that reported it. */
    plugin: i.source === "plugin" && i.fingerprint ? pluginOf(i.fingerprint) : null,
    cvss: cvssOf(i),
    cwe: i.cwe,
    cweName: cweName(i.cwe),
    owasp: i.owasp,
    owaspName: owaspName(i.owasp),
    affected: i.affected,
    references: i.references,
    description: i.description as DocNode | null,
    impact: i.impact as DocNode | null,
    steps: i.steps as DocNode | null,
    recommendation: i.recommendation as DocNode | null,
    evidence: i.evidence.map((e) => ({ id: e.id, kind: e.kind, caption: e.caption, assetId: e.assetId, width: e.asset?.width ?? null, height: e.asset?.height ?? null, file: fileOf(e.asset), request: e.request, response: e.response, body: e.body, internal: e.internal })),
    suggestion: sorts && i.state === "waiting" ? await suggestPlace(user, i) : null,
    access: {
      canSort: sorts,
      canWithdraw: !sorts && i.state === "waiting",
      canRestore: mayRestore(user, i),
    },
  };
}

// ---------------------------------------------------------------------------
// Where it belongs

/** Prisma filter: open engagements a report can be put in by this person. */
export async function sortScope(user: SessionUser): Promise<Prisma.EngagementWhereInput> {
  if (!maySortInbox(user)) return { id: { in: [] } };
  return { status: { in: OPEN_ENGAGEMENTS }, ...(can(user, "engagements.view_all") ? wall(user) : teamScope(user)) };
}

/** The best guess from its addresses and words, against every system and the scope of open engagements. */
async function suggestPlace(user: SessionUser, item: Pick<InboxItem, "affected" | "title" | "hint" | "systemId">) {
  const [systems, engagements] = await Promise.all([
    prisma.system.findMany({ where: { ...wall(user), archived: false }, orderBy: { name: "asc" }, select: { id: true, key: true, name: true, url: true } }),
    prisma.engagement.findMany({
      where: await sortScope(user),
      // active, planned, reporting
      orderBy: [{ status: "asc" }, { startDate: "desc" }],
      select: { id: true, code: true, title: true, scope: { where: { inScope: true }, select: { value: true } }, systems: { select: { systemId: true } } },
    }),
  ]);
  const report = { affected: item.affected, words: `${item.title}\n${item.hint}` };
  const named = systems.find((s) => s.id === item.systemId);
  const bySystem = named ? { id: named.id, because: "" } : matchPlaces(report, systems.map((s): Place => ({ id: s.id, targets: [s.url], names: [s.key, s.name] })))[0];
  const system = bySystem && systems.find((s) => s.id === bySystem.id);
  const covering = engagements.filter((e) => system && e.systems.some((s) => s.systemId === system.id));
  const byScope = matchPlaces(report, engagements.map((e): Place => ({ id: e.id, targets: e.scope.map((s) => s.value), names: [e.code] })));
  const best = byScope.find((m) => covering.some((e) => e.id === m.id)) ?? (covering[0] && { id: covering[0].id, because: system!.key }) ?? byScope[0];
  const engagement = best && engagements.find((e) => e.id === best.id);
  if (!system && !engagement) return null;
  return {
    system: system ? { id: system.id, key: system.key, name: system.name } : null,
    engagement: engagement ? { id: engagement.id, code: engagement.code, title: engagement.title } : null,
    /** The address or name it went by; empty when whoever reported it chose the system. */
    because: bySystem?.because || (system ? "" : (best?.because ?? "")),
  };
}

// ---------------------------------------------------------------------------
// Decisions

type Tx = Prisma.TransactionClient;

/** The revision that was on the screen of whoever decides. */
export const seenRevision = z.number().int().min(0).default(0);

/** Take the decision, unless somebody else just did, or the report was changed after it was opened. Until the transaction ends nobody can add to it either. */
export async function decideInboxItem(tx: Tx, id: string, seen: number, data: { state: "accepted" | "dismissed"; decidedById: string; reason?: string }): Promise<void> {
  const { count } = await tx.inboxItem.updateMany({ where: { id, state: "waiting", revision: seen }, data: { ...data, decidedAt: new Date() } });
  if (count) return;
  const now = await tx.inboxItem.findUnique({ where: { id }, select: { state: true } });
  if (now?.state === "waiting") throw sayError(409, "changed.report", undefined, { code: "changed" });
  throw createError({ statusCode: 409, statusMessage: "Somebody else just triaged this report. Reload the inbox." });
}

/** Its evidence, as a finding takes it. The files were checked when it was reported. */
export async function inboxEvidence(tx: Tx, itemId: string): Promise<EvidenceInput[]> {
  const rows = await tx.inboxEvidence.findMany({ where: { itemId }, orderBy: [{ order: "asc" }, { createdAt: "asc" }] });
  return rows.map((e) => ({ kind: e.kind as EvidenceInput["kind"], caption: e.caption, request: e.request, response: e.response, body: e.body, assetId: e.assetId, internal: e.internal }));
}
