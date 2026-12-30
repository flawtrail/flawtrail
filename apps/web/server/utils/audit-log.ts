import { ACTIVITY, ACTIVITY_GROUPS, ACTIVITY_ACTIONS, findingRef, isActivityAction } from "@flawtrail/core";
import { allOf, always, and, everything, type CollectionRowOf, or, type Where } from "@flawtrail/db";
import { z } from "zod";

// The audit log (ActivityEvent) for people with audit.view: filters, cursor
// pagination and the row shape shared by the page and the CSV export.

export const auditQuery = z.object({
  actor: z.string().max(64).optional(),
  /** One action key, or several separated by commas. */
  action: z.string().max(2000).optional(),
  group: z.string().max(40).optional(),
  engagement: z.string().max(64).optional(),
  finding: z.string().max(64).optional(),
  system: z.string().max(64).optional(),
  /** Inclusive, ISO date or date-time. */
  from: z.string().max(40).optional(),
  /** Inclusive (a bare date covers that whole day). */
  to: z.string().max(40).optional(),
  cursor: z.string().max(200).optional(),
  limit: z.coerce.number().int().min(1).max(200).default(50),
});
export type AuditQuery = z.infer<typeof auditQuery>;

function date(v: string | undefined, endOfDay: boolean): Date | undefined {
  if (!v) return undefined;
  const d = new Date(/^\d{4}-\d{2}-\d{2}$/.test(v) && endOfDay ? `${v}T23:59:59.999Z` : v);
  if (Number.isNaN(d.getTime())) throw createError({ statusCode: 400, statusMessage: "Use dates like 2026-12-01." });
  return d;
}

export function encodeCursor(row: { createdAt: Date; id: string }): string {
  return Buffer.from(`${row.createdAt.toISOString()}|${row.id}`).toString("base64url");
}

export function decodeCursor(c: string): { t: Date; id: string } {
  const [t, id] = Buffer.from(c, "base64url").toString("utf8").split("|");
  const d = new Date(t ?? "");
  if (!id || Number.isNaN(d.getTime())) throw createError({ statusCode: 400, statusMessage: "The list has changed. Reload it." });
  return { t: d, id };
}

export function auditWhere(q: AuditQuery): Where<"ActivityEvent"> {
  const rules: Where<"ActivityEvent">[] = [];
  const actions = new Set<string>();
  if (q.action) for (const a of q.action.split(",").map((s) => s.trim())) if (isActivityAction(a)) actions.add(a);
  if (q.group) {
    if (!(q.group in ACTIVITY_GROUPS)) throw createError({ statusCode: 400, statusMessage: "Unknown activity group." });
    const inGroup = ACTIVITY_ACTIONS.filter((a) => ACTIVITY[a].group === q.group);
    rules.push((a) => a.action.in(inGroup));
  }
  if (q.action) rules.push((a) => a.action.in([...actions]));
  if (q.actor) rules.push((a) => a.actorId.eq(q.actor!));
  if (q.engagement) rules.push((a) => a.engagementId.eq(q.engagement!));
  if (q.finding) rules.push((a) => a.findingId.eq(q.finding!));
  if (q.system) rules.push((a) => a.systemId.eq(q.system!));
  const from = date(q.from, false);
  const to = date(q.to, true);
  if (from) rules.push((a) => a.createdAt.gte(from));
  if (to) rules.push((a) => a.createdAt.lte(to));
  if (q.cursor) {
    const c = decodeCursor(q.cursor);
    rules.push((a) => or(a.createdAt.lt(c.t), and(a.createdAt.eq(c.t), a.id.lt(c.id))));
  }
  return allOf(...rules);
}

export const auditInclude = db.ActivityEvent.fragment((a) =>
  a
    .include("actor", (u) => u.select("id", "name", "kind"))
    .include("engagement", (e) => e.select("id", "code", "title"))
    .include("finding", (f) => f.select("id", "number", "title").include("engagement", (e) => always(e.select("code"))))
    .include("system", (s) => s.select("id", "key", "name")),
);

type AuditRow = CollectionRowOf<ReturnType<typeof auditInclude>>;

export interface UsedToken {
  id: string;
  name: string;
  prefix: string;
  /** An app that somebody connected, instead of an API key. */
  app: boolean;
}

/** What agents and scripts came in with, as far as the rows name it: API keys and connected apps. */
export async function tokensFor(rows: { tokenId: string | null }[]): Promise<Map<string, UsedToken>> {
  const ids = [...new Set(rows.map((r) => r.tokenId).filter((x): x is string => !!x))];
  if (!ids.length) return new Map();
  const [tokens, apps] = await Promise.all([
    db.ApiToken.where((t) => t.id.in(ids)).select("id", "name", "prefix").all(),
    db.AgentConnection.where((c) => c.id.in(ids)).select("id", "clientName").all(),
  ]);
  return new Map([...tokens.map((t) => ({ ...t, app: false })), ...apps.map((c) => ({ id: c.id, name: c.clientName, prefix: "", app: true }))].map((t) => [t.id, t]));
}

export async function auditRows(rows: AuditRow[]) {
  // The log names whatever something was done with, as it does for changes in the inventory itself.
  const [tokens, asset] = await Promise.all([tokensFor(rows), assetNames(rows, everything)]);
  return rows.map((r) => auditRow(r, tokens, asset(r.metadata)));
}
function auditRow(r: AuditRow, tokens: Map<string, UsedToken>, about: { name?: string }) {
  const meta = isActivityAction(r.action) ? ACTIVITY[r.action] : null;
  return {
    id: r.id,
    createdAt: r.createdAt.toISOString(),
    action: r.action,
    label: meta?.label ?? r.action.replace(/_/g, " "),
    icon: meta?.icon ?? "dot",
    group: meta?.group ?? "system",
    actor: r.actor,
    token: r.tokenId ? (tokens.get(r.tokenId) ?? { id: r.tokenId, name: "", prefix: "", app: false }) : null,
    entityType: r.entityType,
    entityId: r.entityId,
    engagement: r.engagement,
    finding: r.finding ? { id: r.finding.id, ref: r.finding.number ? findingRef(r.finding.number, r.finding.engagement.code) : null, title: r.finding.title } : null,
    system: r.system,
    metadata: { ...activityMetadata(r.metadata), ...about },
    request: (r.metadata as { requestContext?: { method: string; device: string } } | null)?.requestContext ?? null,
    ip: r.ip,
  };
}

export const ACTIVITY_FILTERS = {
  groups: Object.entries(ACTIVITY_GROUPS).map(([key, label]) => ({ key, label })),
  actions: ACTIVITY_ACTIONS.map((key) => ({ key, label: ACTIVITY[key].label, group: ACTIVITY[key].group })),
};
