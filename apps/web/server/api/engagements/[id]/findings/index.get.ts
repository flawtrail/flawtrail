import { FINDING_STATES, SEVERITIES, bySeverity } from "@flawtrail/core";
import { allOf, and, contains, everything, has, or, type Where } from "@flawtrail/db";
import { z } from "zod";

const query = z.object({
  state: z.string().max(200).optional(),
  severity: z.string().max(100).optional(),
  status: z.string().max(200).optional(),
  system: z.string().max(64).optional(),
  source: z.string().max(40).optional(),
  q: z.string().trim().max(200).optional(),
});

const list = (v: string | undefined, allowed: readonly string[]) => (v ? v.split(",").filter((s) => allowed.includes(s)) : []);

export default defineEventHandler(async (event) => {
  const id = param(event);
  const a = await requireEngagement(event, id);
  const q = queryValid(event, query);
  const full = a.view === "full";
  // What they may see and what they ask for are separate: a filter never replaces the first.
  const { systemIds } = a;
  const may: Where<"Finding"> = (f) => and(f.engagementId.eq(id), full ? everything() : and(f.releasedAt.isNotNull(), systemIds ? f.systemId.in(systemIds) : everything()));
  const asked: Where<"Finding">[] = [];
  const states = list(q.state, FINDING_STATES);
  if (full && states.length) asked.push((f) => f.state.in(states));
  const sev = list(q.severity, SEVERITIES);
  if (sev.length) asked.push((f) => f.severity.in(sev));
  if (q.status) asked.push((f) => f.status.in(q.status!.split(",")));
  if (q.system) asked.push((f) => f.systemId.eq(q.system === "none" ? null : q.system!));
  if (full && q.source) asked.push((f) => f.source.eq(q.source!));
  if (q.q) {
    const words = await searchTerms(q.q);
    asked.push((f) => or(...words.flatMap((w) => [contains(f.title, w), contains(f.plainText, w)]), has(f.affected, q.q!)));
  }

  const rows = await withNames(await db.Finding.where(may).where(allOf(...asked)).limit(2000).with(findingListSelect).all());
  rows.sort((x, y) => bySeverity(x, y) || (x.number ?? 1e9) - (y.number ?? 1e9) || x.createdAt.getTime() - y.createdAt.getTime());

  const counts: Record<string, number> = {};
  if (full) {
    const g = await db.Finding.where({ engagementId: id }).groupBy("state").aggregate((all) => ({ n: all.count() }));
    for (const r of g) counts[r.state] = r.n;
  }
  const changes = full ? await agentChanges((f) => f.engagementId.eq(id)) : null;
  return { items: rows.map((f) => ({ ...findingListItem(f, a.view), changedByAgent: changes?.get(f.id) ?? null })), counts, view: a.view };
});
