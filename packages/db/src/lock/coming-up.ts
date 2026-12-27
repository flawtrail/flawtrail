import { CLEAN_UP_NOTICE_DAYS, cleanUpFor, cleanUpRule, isCleanUp, type CleanUp } from "@flawtrail/core";
import type { Prisma } from "../generated/client";

// What is going to be deleted after its time. The worker (clean-up.ts) and the pages that
// show it ask the same question here. It says nothing about anybody's right to see it.

const DAY = 86_400_000;
export const daysAfter = (from: Date, days: number) => new Date(from.getTime() + days * DAY);
const later = (a: Date, b: Date) => (a > b ? a : b);

export const cleanUpSelect = {
  id: true,
  code: true,
  title: true,
  status: true,
  lock: true,
  deliveredAt: true,
  keepUntil: true,
  keepReason: true,
  customer: { select: { id: true, name: true, cleanUpMonths: true, cleanUpWhat: true } },
  cleanUp: true,
} satisfies Prisma.EngagementSelect;
export type CleanUpRow = Prisma.EngagementGetPayload<{ select: typeof cleanUpSelect }>;
export type CleanUpSettings = { cleanUpMonths: number; cleanUpWhat: string[] };

/** What is wanted for one, with the time that counts for it now. */
export const wantedFor = (e: Omit<CleanUpRow, "title" | "keepReason">, org: CleanUpSettings) =>
  cleanUpFor({ ...e, done: e.cleanUp?.done ?? [], doneAt: e.cleanUp?.doneAt ?? null }, cleanUpRule(org, e.customer));

export interface ComingUp {
  engagement: CleanUpRow;
  what: CleanUp[];
  dueAt: Date;
  announced: boolean;
  waits: string;
}

export const cleanUpSettings = async (db: Prisma.TransactionClient): Promise<CleanUpSettings> =>
  (await db.orgSettings.findUnique({ where: { id: "org" }, select: { cleanUpMonths: true, cleanUpWhat: true } })) ?? { cleanUpMonths: 0, cleanUpWhat: [] };

/**
 * After somebody changed a time, or keeps an engagement longer: what was announced and isn't
 * wanted any more, or not for a long time, counts for nothing. So when it is wanted again
 * later, it is announced again, with all of its 30 days.
 */
export async function forgetAnnounced(db: Prisma.TransactionClient, where: Prisma.EngagementWhereInput = {}, now = new Date()): Promise<void> {
  const org = await cleanUpSettings(db);
  const announced = await db.engagement.findMany({ where: { AND: [where, { cleanUp: { dueAt: { not: null } } }] }, select: cleanUpSelect });
  const over = announced.filter((e) => {
    const next = wantedFor(e, org);
    return !next || (next.from > daysAfter(now, CLEAN_UP_NOTICE_DAYS) && next.from > e.cleanUp!.dueAt!);
  });
  if (over.length) await db.engagementCleanUp.updateMany({ where: { engagementId: { in: over.map((e) => e.id) } }, data: NOT_ANNOUNCED });
}
export const NOT_ANNOUNCED = { what: [], dueAt: null, announcedAt: null, remindedAt: null, waits: "" };

/** Everything that has a time, whatever comes first. `where` is what whoever asks may see. */
export async function comingUp(db: Prisma.TransactionClient, where: Prisma.EngagementWhereInput = {}, now = new Date()): Promise<ComingUp[]> {
  const org = await cleanUpSettings(db);
  if (!org.cleanUpMonths && !(await db.customer.count({ where: { cleanUpMonths: { gt: 0 } } }))) return [];
  const rows = await db.engagement.findMany({ where: { AND: [where, { deliveredAt: { not: null }, status: { in: ["delivered", "closed"] } }] }, select: cleanUpSelect });
  return rows
    .flatMap((engagement) => {
      const next = wantedFor(engagement, org);
      if (!next) return [];
      const { cleanUp } = engagement;
      const announced = !!cleanUp?.dueAt && next.what.every((w) => cleanUp.what.includes(w));
      const soonest = announced ? cleanUp.dueAt! : next.what.every((w) => w === "remind") ? now : daysAfter(now, CLEAN_UP_NOTICE_DAYS);
      return [{ engagement, what: next.what.filter(isCleanUp), dueAt: later(next.from, soonest), announced, waits: announced ? cleanUp.waits : "" }];
    })
    .sort((a, b) => a.dueAt.getTime() - b.dueAt.getTime());
}
