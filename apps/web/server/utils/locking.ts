import { NOTHING_LOCKED, canBeLockedAway, isAway, passphraseProblem, type LockedContents, type LockState } from "@flawtrail/core";
import { LockError, backupPlan, comingUp, demoOn } from "@flawtrail/db";
import type { H3Event } from "h3";
import type { EngagementAccess } from "./access";
import type { SessionUser } from "./auth";

// Locking an engagement away and deleting after a time, for the pages. What happens is in
// packages/db/src/lock, and the worker does it.

/** Whoever may lock and unlock this one, whatever state it is in. */
export async function requireLocker(event: H3Event): Promise<EngagementAccess & { user: SessionUser }> {
  const a = await requireEngagementEvenLocked(event, param(event));
  if (a.view !== "full") notFound("That engagement");
  if (!a.canLock) deny("Only the engagement lead or a security lead can lock an engagement away, with a role that allows it.");
  return a;
}

/** Guessing is hopeless, but each try costs the server some work. */
export const throttlePassphrase = async (event: H3Event, user: SessionUser, engagementId: string) => {
  const limits = { limit: 10, windowMs: 15 * 60_000, lockMs: 15 * 60_000 };
  await throttle(event, `passphrase:${user.id}`, limits);
  await throttleKey(`passphrase-of:${engagementId}`, { ...limits, limit: 20 });
};

/** A slip of the pen is told as one, and costs nobody an attempt. */
export function assertPassphrase(typed: string): void {
  const problem = passphraseProblem(typed);
  if (problem) throw createError({ statusCode: 400, statusMessage: problem });
}

/** What the lock refuses, in its own words. */
export async function orConflict<T>(work: Promise<T>): Promise<T> {
  try {
    return await work;
  } catch (e) {
    if (e instanceof LockError) throw createError({ statusCode: 409, statusMessage: e.message });
    throw e;
  }
}

/** What somebody has to know before they lock it away. */
export async function beforeLocking(id: string) {
  const [org, findings, links, plan] = await Promise.all([
    orgSettings(),
    prisma.finding.findMany({ where: { engagementId: id, state: { not: "dismissed" } }, select: { releasedAt: true, status: true, dueAt: true } }),
    prisma.reportLink.count({ where: { version: { engagementId: id }, endedAt: null, expiresAt: { gt: new Date() } } }),
    backupPlan(prisma),
  ]);
  const released = findings.filter((f) => f.releasedAt);
  return {
    /** Nobody can see or fix these while it is locked away, and nobody is reminded of them. */
    open: released.filter((f) => f.status && OPEN_REMEDIATION.includes(f.status as (typeof OPEN_REMEDIATION)[number])).length,
    accepted: released.filter((f) => f.status === "risk_accepted").length,
    unreleased: findings.length - released.length,
    links: org.reportLinks ? links : 0,
    backups: plan?.plan.place ? { kind: plan.plan.place.kind, days: plan.plan.days, weeks: plan.plan.weeks } : null,
  };
}

const iso = (d: Date | null | undefined) => d?.toISOString() ?? null;

/** For the engagement's own page: how it is locked, and what is going to be deleted. Whoever sees only the report hears that it is locked, and no more. */
export async function lockOf(a: EngagementAccess & { user: SessionUser }) {
  const { id, lock, status } = a.engagement;
  const state = lock as LockState;
  const row = lock || a.canLock ? await prisma.engagementLock.findUnique({ where: { engagementId: id }, select: { reason: true, lockedAt: true, readUntil: true, error: true, contents: true, bytes: true, lockedBy: { select: { id: true, name: true } } } }) : null;
  const full = a.view === "full";
  const locks = a.canLock && !demoOn();
  return {
    state,
    away: isAway(lock),
    /** They may start with it now. */
    canLock: locks && !lock && canBeLockedAway(status),
    canUnlock: locks && (lock === "locked" || lock === "reading"),
    at: iso(row?.lockedAt),
    by: full ? (row?.lockedBy ?? null) : null,
    reason: full ? (row?.reason ?? "") : "",
    readUntil: iso(row?.readUntil),
    error: a.canLock ? (row?.error ?? "") : "",
    contents: full && row?.lockedAt ? { ...NOTHING_LOCKED, ...(row.contents as Partial<LockedContents>) } : null,
    bytes: full ? Number(row?.bytes ?? 0) : 0,
  };
}

/** Its lead, whoever manages everything, and administrators, who set the time. */
export const mayKeep = (a: EngagementAccess & { user: SessionUser }) => a.role === "lead" || managesAll(a.user) || can(a.user, "settings.manage");

export async function cleanUpOf(a: EngagementAccess & { user: SessionUser }) {
  if (a.view !== "full") return null;
  const [next] = await comingUp(prisma, { id: a.engagement.id });
  const row = await prisma.engagementCleanUp.findUnique({ where: { engagementId: a.engagement.id }, select: { done: true, doneAt: true } });
  const { keepUntil, keepReason } = a.engagement;
  if (!next && !row?.doneAt && !keepUntil) return null;
  return {
    next: next ? { what: next.what, dueAt: next.dueAt.toISOString(), announced: next.announced, waits: next.waits } : null,
    done: row?.doneAt ? { what: row.done, at: row.doneAt.toISOString() } : null,
    keepUntil: iso(keepUntil),
    keepReason,
    canKeep: mayKeep(a) && !demoOn(),
  };
}
