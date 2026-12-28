import { CLEAN_UP_NOTICE_DAYS, cleanUpFor, cleanUpRule, isCleanUp, type CleanUp } from "@flawtrail/core";
import { and, type CollectionRowOf } from "@prisma/orm-postgres/orm-client";
import { db, type Db } from "../client";
import { count, everything, type Where } from "../query";

// What is going to be deleted after its time. The worker (clean-up.ts) and the pages that
// show it ask the same question here. It says nothing about anybody's right to see it.

const DAY = 86_400_000;
export const daysAfter = (from: Date, days: number) => new Date(from.getTime() + days * DAY);
const later = (a: Date, b: Date) => (a > b ? a : b);

/** What counts for it, of an engagement: db.Engagement.where(…).with(forCleanUp). */
export const forCleanUp = db.Engagement.fragment((e) =>
  e
    .select("id", "code", "title", "status", "lock", "deliveredAt", "keepUntil", "keepReason")
    .include("customer", (c) => c.select("id", "name", "cleanUpMonths", "cleanUpWhat"))
    .include("cleanUp"),
);
export type CleanUpRow = CollectionRowOf<ReturnType<typeof forCleanUp>>;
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

export const cleanUpSettings = async (db: Db): Promise<CleanUpSettings> =>
  (await db.OrgSettings.where({ id: "org" }).select("cleanUpMonths", "cleanUpWhat").first()) ?? { cleanUpMonths: 0, cleanUpWhat: [] };

/**
 * After somebody changed a time, or keeps an engagement longer: what was announced and isn't
 * wanted any more, or not for a long time, counts for nothing. So when it is wanted again
 * later, it is announced again, with all of its 30 days.
 */
export async function forgetAnnounced(db: Db, where: Where<"Engagement"> = everything, now = new Date()): Promise<void> {
  const org = await cleanUpSettings(db);
  const announced = await db.Engagement.where(where).where((e) => e.cleanUp.some((c) => c.dueAt.isNotNull())).with(forCleanUp).all();
  const over = announced.filter((e) => {
    const next = wantedFor(e, org);
    return !next || (next.from > daysAfter(now, CLEAN_UP_NOTICE_DAYS) && next.from > e.cleanUp!.dueAt!);
  });
  if (over.length) await db.EngagementCleanUp.where((c) => c.engagementId.in(over.map((e) => e.id))).updateAndCount(NOT_ANNOUNCED);
}
export const NOT_ANNOUNCED = { what: [], dueAt: null, announcedAt: null, remindedAt: null, waits: "" };

/** Everything that has a time, whatever comes first. `where` is what whoever asks may see. */
export async function comingUp(db: Db, where: Where<"Engagement"> = everything, now = new Date()): Promise<ComingUp[]> {
  const org = await cleanUpSettings(db);
  if (!org.cleanUpMonths && !(await count(db.Customer.where((c) => c.cleanUpMonths.gt(0))))) return [];
  const rows = await db.Engagement.where(where).where((e) => and(e.deliveredAt.isNotNull(), e.status.in(["delivered", "closed"]))).with(forCleanUp).all();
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
