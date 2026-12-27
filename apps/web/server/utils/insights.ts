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
import type { Prisma } from "@flawtrail/db";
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
/** Weight of an open finding when ranking systems by risk. */
export const RISK_WEIGHT: Record<Severity, number> = { critical: 10, high: 5, medium: 2, low: 1, info: 0 };

export async function rangeBounds(range: InsightsRange, scope: Prisma.FindingWhereInput, locked: Prisma.LockedFindingWhereInput = {}): Promise<{ since: Date; unit: "week" | "month" }> {
  const now = Date.now();
  if (range === "30d") return { since: new Date(now - 30 * DAY), unit: "week" };
  if (range === "90d") return { since: new Date(now - 90 * DAY), unit: "week" };
  if (range === "12m") {
    const d = new Date();
    return { since: new Date(Date.UTC(d.getUTCFullYear() - 1, d.getUTCMonth() + 1, 1)), unit: "month" };
  }
  const earliest = { orderBy: { releasedAt: "asc" }, select: { releasedAt: true } } as const;
  const firsts = await Promise.all([
    prisma.finding.findFirst({ where: { AND: [scope, { releasedAt: { not: null } }] }, ...earliest }),
    prisma.lockedFinding.findFirst({ where: { AND: [locked, { releasedAt: { not: null } }] }, ...earliest }),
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

export function sevCounts(rows: { severity: string; _count: { _all: number } }[]): SeverityCounts {
  const out = emptyCounts();
  for (const r of rows) if (isSeverity(r.severity)) out[r.severity] += r._count._all;
  return out;
}

export const countAll = (c: SeverityCounts) => SEVERITIES.reduce((n, s) => n + c[s], 0);

function median(xs: number[]): number | null {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
}

const round1 = (n: number | null) => (n === null ? null : Math.round(n * 10) / 10);

/** When the SLA clock stopped for a finding: fixed, or closed another way (risk accepted). */
function closedAt(f: { status: string | null; resolvedAt: Date | null; statusChangedAt: Date | null }): Date | null {
  if (f.resolvedAt) return f.resolvedAt;
  return f.status && isClosed(f.status) ? f.statusChangedAt : null;
}

/** Findings released per week or month, by severity. */
export function foundPer(unit: "week" | "month", since: Date, rows: { severity: string; releasedAt: Date | null }[]) {
  const series = buckets(since, unit).map((d) => ({ start: d.toISOString(), ...emptyCounts() }));
  const byStart = new Map(series.map((s) => [s.start, s]));
  for (const f of rows) {
    const b = byStart.get(bucketStart(f.releasedAt!, unit).toISOString());
    if (b && isSeverity(f.severity)) b[f.severity]++;
  }
  return series;
}

/** Mean and median time to remediate (released → resolved), in days. */
export function timeToFix(rows: { severity: string; releasedAt: Date | null; resolvedAt: Date | null }[]) {
  const days = new Map<Severity, number[]>(SEVERITIES.map((s) => [s, []]));
  for (const f of rows) if (isSeverity(f.severity) && f.releasedAt && f.resolvedAt) days.get(f.severity)!.push((f.resolvedAt.getTime() - f.releasedAt.getTime()) / DAY);
  const about = (xs: number[]) => ({ count: xs.length, meanDays: round1(xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null), medianDays: round1(median(xs)) });
  return { bySeverity: Object.fromEntries(SEVERITIES.map((s) => [s, about(days.get(s)!)])) as Record<Severity, ReturnType<typeof about>>, overall: about([...days.values()].flat()) };
}

/** The systems with the most of these findings: by how serious they are together, or by how many there are. */
export async function rankSystems(where: Prisma.FindingWhereInput, by: "risk" | "open", take: number) {
  const perSystem = new Map<string | null, SeverityCounts>();
  for (const r of await prisma.finding.groupBy({ by: ["systemId", "severity"], where, _count: { _all: true } })) {
    const c = perSystem.get(r.systemId) ?? emptyCounts();
    if (isSeverity(r.severity)) c[r.severity] += r._count._all;
    perSystem.set(r.systemId, c);
  }
  const ranked = [...perSystem.entries()]
    .map(([id, counts]) => ({ id, counts, risk: SEVERITIES.reduce((n, s) => n + counts[s] * RISK_WEIGHT[s], 0), open: countAll(counts) }))
    .sort((a, b) => b[by] - a[by] || b.risk - a.risk || b.open - a.open)
    .slice(0, take);
  const systems = await prisma.system.findMany({ where: { id: { in: ranked.map((r) => r.id).filter((x): x is string => !!x) } }, select: { id: true, key: true, name: true, criticality: true } });
  const byId = new Map(systems.map((s) => [s.id, s]));
  return ranked.map(({ id, ...r }) => ({ system: id ? (byId.get(id) ?? { id, key: "", name: "Unknown system", criticality: "medium" }) : null, ...r }));
}

const DATES = { severity: true, releasedAt: true, resolvedAt: true } as const;

/** Findings released since then, those that are locked away among them. */
export async function releasedSince(since: Date, seen: Prisma.FindingWhereInput, locked: Prisma.LockedFindingWhereInput) {
  const when = { releasedAt: { gte: since } };
  return (await Promise.all([prisma.finding.findMany({ where: { AND: [seen, when] }, select: DATES }), prisma.lockedFinding.findMany({ where: { AND: [locked, when] }, select: DATES })])).flat();
}

/** Findings fixed since then, those that are locked away among them. */
export async function fixedSince(since: Date, seen: Prisma.FindingWhereInput, locked: Prisma.LockedFindingWhereInput) {
  const when = { releasedAt: { not: null }, status: "resolved", resolvedAt: { gte: since } };
  return (await Promise.all([prisma.finding.findMany({ where: { AND: [seen, when] }, select: DATES }), prisma.lockedFinding.findMany({ where: { AND: [locked, when] }, select: DATES })])).flat();
}

export async function computeInsights(user: SessionUser, range: InsightsRange, customer?: string) {
  const only = customer ? ofCustomer(customer) : null;
  const scope: Prisma.FindingWhereInput = only ? { AND: [await findingScope(user), { engagement: only }] } : await findingScope(user);
  const locked: Prisma.LockedFindingWhereInput = { AND: [await lockedFindingScope(user), only ? { engagement: only } : {}] };
  const now = new Date();
  const { since, unit } = await rangeBounds(range, scope, locked);
  const released: Prisma.FindingWhereInput = { AND: [scope, { releasedAt: { not: null } }] };
  const openWhere: Prisma.FindingWhereInput = { AND: [released, { status: { in: OPEN_REMEDIATION } }] };
  const soon = new Date(now.getTime() + 30 * DAY);

  // The clock stopped, or ran out, in the range.
  const decided = {
    dueAt: { not: null },
    NOT: { status: "false_positive" },
    OR: [{ resolvedAt: { gte: since } }, { statusChangedAt: { gte: since }, status: { in: ["risk_accepted"] } }, { dueAt: { gte: since, lte: now } }],
  };
  const forSla = { severity: true, status: true, dueAt: true, resolvedAt: true, statusChangedAt: true } as const;

  const [open, overdue, topSystems, foundRows, resolvedRows, slaRows, slaLocked, riskActive, riskExpiring, engagements, sources, retests, retestsPending] = await Promise.all([
    prisma.finding.groupBy({ by: ["severity"], where: openWhere, _count: { _all: true } }),
    prisma.finding.groupBy({ by: ["severity"], where: { AND: [openWhere, { dueAt: { lt: now } }] }, _count: { _all: true } }),
    rankSystems(openWhere, "risk", 10),
    releasedSince(since, scope, locked),
    fixedSince(since, scope, locked),
    prisma.finding.findMany({ where: { AND: [released, decided] }, select: forSla }),
    // Those that were still open when they were locked away aren't late: nobody can fix them.
    prisma.lockedFinding.findMany({ where: { AND: [locked, { releasedAt: { not: null }, status: { notIn: OPEN_REMEDIATION } }, decided] }, select: forSla }),
    prisma.finding.count({ where: { AND: [released, { status: "risk_accepted" }, { OR: [{ riskUntil: null }, { riskUntil: { gt: now } }] }] } }),
    prisma.finding.findMany({
      where: { AND: [released, { status: "risk_accepted" }, { riskUntil: { gt: now, lte: soon } }] },
      orderBy: { riskUntil: "asc" },
      take: 20,
      select: { id: true, number: true, title: true, severity: true, riskUntil: true, engagement: { select: { code: true } }, system: { select: { id: true, key: true, name: true } } },
    }),
    prisma.engagement.groupBy({ by: ["status"], where: { AND: [await engagementScope(user), only ?? {}] }, _count: { _all: true } }),
    prisma.finding.groupBy({ by: ["source"], where: { AND: [scope, { state: "ready" }, { number: { not: null } }, { createdAt: { gte: since } }] }, _count: { _all: true } }),
    prisma.retest.groupBy({ by: ["result"], where: { finding: scope, performedAt: { gte: since } }, _count: { _all: true } }),
    prisma.retest.count({ where: { finding: scope, result: "pending" } }),
  ]);

  // SLA compliance: of the findings whose clock stopped or ran out in the
  // range, the share closed by their due date.
  const sla = Object.fromEntries(SEVERITIES.map((s) => [s, { met: 0, missed: 0, rate: null as number | null }])) as Record<Severity, { met: number; missed: number; rate: number | null }>;
  for (const f of [...slaRows, ...slaLocked]) {
    if (!isSeverity(f.severity) || !f.dueAt) continue;
    const c = closedAt(f);
    const inRange = (c && c >= since) || (f.dueAt >= since && f.dueAt <= now);
    if (!inRange) continue;
    if (c && c <= f.dueAt) sla[f.severity].met++;
    else if (c || f.dueAt <= now) sla[f.severity].missed++;
  }
  let met = 0;
  let missed = 0;
  for (const s of SEVERITIES) {
    const r = sla[s];
    r.rate = r.met + r.missed ? Math.round((r.met / (r.met + r.missed)) * 1000) / 10 : null;
    met += r.met;
    missed += r.missed;
  }

  const openCounts = sevCounts(open);
  const overdueCounts = sevCounts(overdue);
  const retestCounts = Object.fromEntries(retests.map((r) => [r.result, r._count._all]));

  return {
    range,
    unit,
    since: since.toISOString(),
    open: { ...openCounts, total: countAll(openCounts) },
    overdue: { ...overdueCounts, total: countAll(overdueCounts) },
    sla: { bySeverity: sla, overall: { met, missed, rate: met + missed ? Math.round((met / (met + missed)) * 1000) / 10 : null } },
    mttr: timeToFix(resolvedRows),
    found: foundPer(unit, since, foundRows),
    foundTotal: foundRows.length,
    resolvedTotal: resolvedRows.length,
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
    engagements: Object.fromEntries(ENGAGEMENT_STATUSES.map((s) => [s, engagements.find((e) => e.status === s)?._count._all ?? 0])) as Record<(typeof ENGAGEMENT_STATUSES)[number], number>,
    // How a finding was found is the team's business, as on the finding itself.
    sources: user.outside ? null : (Object.fromEntries(FINDING_SOURCES.map((s) => [s, sources.find((r) => r.source === s)?._count._all ?? 0])) as Record<(typeof FINDING_SOURCES)[number], number>),
    retests: { passed: retestCounts.passed ?? 0, failed: retestCounts.failed ?? 0, cancelled: retestCounts.cancelled ?? 0, pending: retestsPending },
  };
}

export type Insights = Awaited<ReturnType<typeof computeInsights>>;
