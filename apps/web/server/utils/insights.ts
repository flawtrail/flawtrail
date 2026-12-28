import {
  ENGAGEMENT_STATUSES,
  FINDING_SOURCES,
  REMEDIATION_STATUSES,
  SEVERITIES,
  emptyCounts,
  findingRef,
  isClosed,
  isSeverity,
  type Severity,
  type SeverityCounts,
} from "@flawtrail/core";
import { allOf, always, and, asIs, count, everything, joined, only, or, sql, type Sql, type Where } from "@flawtrail/db";
import { z } from "zod";
import { customerFilter } from "./customers";
import type { SessionUser } from "./auth";

// Remediation statistics for security management: what is open, what is
// late, how fast fixes land and where the risk sits. Everything is scoped to
// the findings the person may see (findingScope), so a viewer with
// systems.view_all sees the whole organisation and nobody sees drafts of
// engagements they're not on.
//
// Of a finding that is locked away its severity and dates are still there (LockedFinding).
// So what was found, what was fixed and how fast doesn't change when an engagement is locked.
// It isn't open or overdue any more, and no risk of a system: nobody can work on it.

export const INSIGHTS_RANGES = ["30d", "90d", "12m", "all"] as const;
export type InsightsRange = (typeof INSIGHTS_RANGES)[number];
export const insightsQuery = z.object({ range: z.enum(INSIGHTS_RANGES).default("12m"), customer: customerFilter });

const DAY = 86_400_000;
export const OPEN_REMEDIATION = REMEDIATION_STATUSES.filter((s) => !isClosed(s));
const CLOSED = REMEDIATION_STATUSES.filter(isClosed);
/** Weight of an open finding when ranking systems by risk. */
export const RISK_WEIGHT: Record<Severity, number> = { critical: 10, high: 5, medium: 2, low: 1, info: 0 };

export async function rangeBounds(range: InsightsRange, scope: Where<"Finding">, locked: Where<"LockedFinding"> = everything): Promise<{ since: Date; unit: "week" | "month" }> {
  const now = Date.now();
  if (range === "30d") return { since: new Date(now - 30 * DAY), unit: "week" };
  if (range === "90d") return { since: new Date(now - 90 * DAY), unit: "week" };
  if (range === "12m") {
    const d = new Date();
    return { since: new Date(Date.UTC(d.getUTCFullYear() - 1, d.getUTCMonth() + 1, 1)), unit: "month" };
  }
  const firsts = await Promise.all([
    db.Finding.where(scope).where((f) => f.releasedAt.isNotNull()).orderBy((f) => f.releasedAt.asc()).select("releasedAt").first(),
    db.LockedFinding.where(locked).where((f) => f.releasedAt.isNotNull()).orderBy((f) => f.releasedAt.asc()).select("releasedAt").first(),
  ]);
  const f = new Date(Math.min(now, ...firsts.flatMap((x) => (x?.releasedAt ? [x.releasedAt.getTime()] : []))));
  return { since: new Date(Date.UTC(f.getUTCFullYear(), f.getUTCMonth(), 1)), unit: "month" };
}

/** Every bucket start from `since` to now (UTC), so empty weeks/months show as zero. */
export function buckets(since: Date, unit: "week" | "month"): Date[] {
  const out: Date[] = [];
  let d = bucketStart(since, unit);
  const end = Date.now();
  while (d.getTime() <= end && out.length < 400) {
    out.push(d);
    d = unit === "month" ? new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1)) : new Date(d.getTime() + 7 * DAY);
  }
  return out;
}

/** The start of the week (Monday, like Postgres date_trunc('week')) or month a date falls in. */
export function bucketStart(at: Date, unit: "week" | "month"): Date {
  if (unit === "month") return new Date(Date.UTC(at.getUTCFullYear(), at.getUTCMonth(), 1));
  const day = (at.getUTCDay() + 6) % 7;
  return new Date(Date.UTC(at.getUTCFullYear(), at.getUTCMonth(), at.getUTCDate() - day));
}

export function sevCounts(rows: { severity: string; n: number }[]): SeverityCounts {
  const out = emptyCounts();
  for (const r of rows) if (isSeverity(r.severity)) out[r.severity] += r.n;
  return out;
}

export const countAll = (c: SeverityCounts) => SEVERITIES.reduce((n, s) => n + c[s], 0);

/** For SQL: a column for each severity, with how many findings of it there are that are also `that`. */
export const perSeverity = (that = sql`TRUE`): Sql => joined(SEVERITIES.map((s) => sql`count(*) FILTER (WHERE severity = ${s} AND ${that})::int AS ${asIs(s)}`), ", ");
export const PER_SEVERITY = { critical: "int", high: "int", medium: "int", low: "int", info: "int" } as const;

const round1 = (n: number | null) => (n === null ? null : Math.round(n * 10) / 10);

/** Findings, those that are locked away among them, as one table to count in. */
const findingsOf = (seen: Where<"Finding">, locked: Where<"LockedFinding">) => {
  const columns = asIs(`severity, status, "releasedAt", "dueAt", "resolvedAt", "statusChangedAt"`);
  return sql`(SELECT ${columns} FROM ${only("Finding", seen)} UNION ALL SELECT ${columns} FROM ${only("LockedFinding", locked)}) AS f`;
};

/** Findings released since then, per week or month and by severity. */
export async function foundPer(unit: "week" | "month", since: Date, seen: Where<"Finding">, locked: Where<"LockedFinding">) {
  const rows = await db.rows(
    sql`SELECT date_trunc(${unit}, "releasedAt") AS start, ${perSeverity()} FROM ${findingsOf(seen, locked)} WHERE "releasedAt" >= ${since} GROUP BY 1`,
    { start: "date", ...PER_SEVERITY },
  );
  const byStart = new Map(rows.map(({ start, ...counts }) => [start.getTime(), counts]));
  return buckets(since, unit).map((d) => ({ start: d.toISOString(), ...emptyCounts(), ...byStart.get(d.getTime()) }));
}

/** Findings fixed since then: how many, and the mean and median time from released to resolved, in days. */
export async function timeToFix(since: Date, seen: Where<"Finding">, locked: Where<"LockedFinding">) {
  const rows = await db.rows(
    sql`
      SELECT severity, count(*)::int AS n, avg(days)::float AS mean, percentile_cont(0.5) WITHIN GROUP (ORDER BY days) AS median
      FROM (
        SELECT severity, extract(epoch FROM "resolvedAt" - "releasedAt")::float / 86400 AS days
        FROM ${findingsOf(seen, locked)} WHERE "releasedAt" IS NOT NULL AND status = 'resolved' AND "resolvedAt" >= ${since}
      ) AS fixed
      GROUP BY GROUPING SETS ((severity), ())`,
    { severity: "text?", n: "int", mean: "float?", median: "float?" },
  );
  const about = (severity: Severity | null) => {
    const r = rows.find((x) => x.severity === severity);
    return { count: r?.n ?? 0, meanDays: round1(r?.mean ?? null), medianDays: round1(r?.median ?? null) };
  };
  return { bySeverity: Object.fromEntries(SEVERITIES.map((s) => [s, about(s)])) as Record<Severity, ReturnType<typeof about>>, overall: about(null) };
}

const percent = (met: number, of: number) => (of ? Math.round((met / of) * 1000) / 10 : null);

/** Of the findings whose clock stopped or ran out since then: how many were closed by their due date, how many weren't, and the share. */
async function slaSince(since: Date, now: Date, seen: Where<"Finding">, locked: Where<"LockedFinding">) {
  // Those that were still open when they were locked away aren't late: nobody can fix them.
  const findings = findingsOf(seen, allOf(locked, (f) => f.status.notIn(OPEN_REMEDIATION)));
  // The clock stops when a finding is fixed, or closed another way (risk accepted).
  const stopped = sql`COALESCE("resolvedAt", CASE WHEN status = ANY(${CLOSED}::text[]) THEN "statusChangedAt" END)`;
  const rows = await db.rows(
    sql`
      SELECT severity, count(*)::int AS n, count(*) FILTER (WHERE ${stopped} <= "dueAt")::int AS met
      FROM ${findings}
      WHERE "releasedAt" IS NOT NULL AND status <> 'false_positive' AND ("dueAt" BETWEEN ${since} AND ${now}
        OR "dueAt" IS NOT NULL AND ("resolvedAt" >= ${since} OR "resolvedAt" IS NULL AND status = 'risk_accepted' AND "statusChangedAt" >= ${since}))
      GROUP BY 1`,
    { severity: "text", n: "int", met: "int" },
  );
  const about = (rows: { n: number; met: number }[]) => {
    const [n, met] = [rows.reduce((sum, r) => sum + r.n, 0), rows.reduce((sum, r) => sum + r.met, 0)];
    return { met, missed: n - met, rate: percent(met, n) };
  };
  return { bySeverity: Object.fromEntries(SEVERITIES.map((s) => [s, about(rows.filter((r) => r.severity === s))])) as Record<Severity, ReturnType<typeof about>>, overall: about(rows) };
}

/** The systems with the most of these findings: by how serious they are together, or by how many there are. */
export async function rankSystems(where: Where<"Finding">, by: "risk" | "open", take: number) {
  const perSystem = new Map<string | null, SeverityCounts>();
  for (const r of await db.Finding.where(where).groupBy("systemId", "severity").aggregate((all) => ({ n: all.count() }))) {
    const c = perSystem.get(r.systemId) ?? emptyCounts();
    if (isSeverity(r.severity)) c[r.severity] += r.n;
    perSystem.set(r.systemId, c);
  }
  const ranked = [...perSystem.entries()]
    .map(([id, counts]) => ({ id, counts, risk: SEVERITIES.reduce((n, s) => n + counts[s] * RISK_WEIGHT[s], 0), open: countAll(counts) }))
    .sort((a, b) => b[by] - a[by] || b.risk - a.risk || b.open - a.open)
    .slice(0, take);
  const systems = await db.System.where((s) => s.id.in(ranked.map((r) => r.id).filter((x): x is string => !!x))).select("id", "key", "name", "criticality").all();
  const byId = new Map(systems.map((s) => [s.id, s]));
  return ranked.map(({ id, ...r }) => ({ system: id ? (byId.get(id) ?? { id, key: "", name: "Unknown system", criticality: "medium" }) : null, ...r }));
}

export async function computeInsights(user: SessionUser, range: InsightsRange, customer?: string) {
  const of = customer ? ofCustomer(customer) : null;
  const [seen, seenLocked] = await Promise.all([findingScope(user), lockedFindingScope(user)]);
  const scope: Where<"Finding"> = of ? (f) => and(seen(f), f.engagement.some(of)) : seen;
  const locked: Where<"LockedFinding"> = of ? (f) => and(seenLocked(f), f.engagement.some(of)) : seenLocked;
  const now = new Date();
  const { since, unit } = await rangeBounds(range, scope, locked);
  const released: Where<"Finding"> = (f) => and(scope(f), f.releasedAt.isNotNull());
  const openWhere: Where<"Finding"> = (f) => and(released(f), f.status.in(OPEN_REMEDIATION));
  const soon = new Date(now.getTime() + 30 * DAY);

  const [open, overdue, topSystems, found, mttr, sla, riskActive, riskExpiring, engagements, sources, retests, retestsPending] = await Promise.all([
    db.Finding.where(openWhere).groupBy("severity").aggregate((all) => ({ n: all.count() })),
    db.Finding.where(openWhere).where((f) => f.dueAt.lt(now)).groupBy("severity").aggregate((all) => ({ n: all.count() })),
    rankSystems(openWhere, "risk", 10),
    foundPer(unit, since, scope, locked),
    timeToFix(since, scope, locked),
    slaSince(since, now, scope, locked),
    count(db.Finding.where(released).where({ status: "risk_accepted" }).where((f) => or(f.riskUntil.isNull(), f.riskUntil.gt(now)))),
    db.Finding.where(released)
      .where({ status: "risk_accepted" })
      .where((f) => and(f.riskUntil.gt(now), f.riskUntil.lte(soon)))
      .orderBy((f) => f.riskUntil.asc())
      .limit(20)
      .select("id", "number", "title", "severity", "riskUntil")
      .include("engagement", (e) => always(e.select("code")))
      .include("system", (s) => s.select("id", "key", "name"))
      .all(),
    db.Engagement.where(await engagementScope(user)).where(of ?? {}).groupBy("status").aggregate((all) => ({ n: all.count() })),
    db.Finding.where(scope).where({ state: "ready" }).where((f) => f.number.isNotNull()).where((f) => f.createdAt.gte(since)).groupBy("source").aggregate((all) => ({ n: all.count() })),
    db.Retest.where((r) => and(r.finding.some(scope), r.performedAt.gte(since))).groupBy("result").aggregate((all) => ({ n: all.count() })),
    count(db.Retest.where((r) => and(r.finding.some(scope), r.result.eq("pending")))),
  ]);

  const openCounts = sevCounts(open);
  const overdueCounts = sevCounts(overdue);
  const retestCounts = Object.fromEntries(retests.map((r) => [r.result, r.n]));

  return {
    range,
    unit,
    since: since.toISOString(),
    open: { ...openCounts, total: countAll(openCounts) },
    overdue: { ...overdueCounts, total: countAll(overdueCounts) },
    sla,
    mttr,
    found,
    foundTotal: found.reduce((n, f) => n + countAll(f), 0),
    resolvedTotal: mttr.overall.count,
    topSystems,
    riskAcceptances: {
      active: riskActive,
      expiringSoon: riskExpiring.map((f) => ({
        id: f.id,
        ref: f.number ? findingRef(f.number, f.engagement.code) : null,
        title: f.title,
        severity: f.severity,
        riskUntil: f.riskUntil!.toISOString(),
        system: f.system,
      })),
    },
    engagements: Object.fromEntries(ENGAGEMENT_STATUSES.map((s) => [s, engagements.find((e) => e.status === s)?.n ?? 0])) as Record<(typeof ENGAGEMENT_STATUSES)[number], number>,
    // How a finding was found is the team's business, as on the finding itself.
    sources: user.outside ? null : (Object.fromEntries(FINDING_SOURCES.map((s) => [s, sources.find((r) => r.source === s)?.n ?? 0])) as Record<(typeof FINDING_SOURCES)[number], number>),
    retests: { passed: retestCounts.passed ?? 0, failed: retestCounts.failed ?? 0, cancelled: retestCounts.cancelled ?? 0, pending: retestsPending },
  };
}

export type Insights = Awaited<ReturnType<typeof computeInsights>>;
