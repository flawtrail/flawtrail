import type { Client } from "pg";
import { PASSPHRASE_MINUTES } from "@flawtrail/core";
import { and } from "@prisma/orm-postgres/orm-client";
import { db } from "../client";
import { count, holds } from "../query";
import { sql } from "../sql";
import { lockAgain, queueLock, setLock } from "./door";
import { deleteRemovedFiles, removeLeftovers } from "./lock";
import { connected } from "./rows";

// The clock in the worker for engagements that are locked away: ends the reading, finishes
// what was stopped in the middle, and deletes files the storage didn't let go of before.

/** Nobody works on it, so this can. False when somebody does. */
export const whenIdle = (work: (db: Client) => Promise<void>): Promise<boolean> =>
  connected(async (db) => {
    if (!(await db.query("SELECT pg_try_advisory_lock(hashtext('flawtrail-lock')) AS mine")).rows[0].mine) return false;
    await work(db);
    return true;
  });

export async function lookAfterLocks(now = new Date()): Promise<void> {
  await db.EngagementLock.where((l) => and(l.confirmedAt.isNull(), l.error.eq(""), l.madeAt.lt(new Date(now.getTime() - PASSPHRASE_MINUTES * 60_000)))).deleteAndCount();
  for (const l of await db.EngagementLock.where((l) => and(l.readUntil.lt(now), l.engagement.some({ lock: "reading" }))).select("engagementId").all()) await db.transaction((tx) => lockAgain(tx, l.engagementId));

  // Their job is gone: after a restore, which doesn't bring jobs back, or because every attempt failed.
  const stuck = await db.rows(
    sql`
    SELECT e.id, e.lock, coalesce(l.error, '') AS error FROM "Engagement" e LEFT JOIN "EngagementLock" l ON l."engagementId" = e.id
    WHERE e.lock IN ('locking', 'unlocking') AND NOT EXISTS (
      SELECT 1 FROM "Job" j WHERE j.type IN ('lock', 'unlock') AND j.status IN ('queued', 'running') AND j.payload->>'engagementId' = e.id
    )`,
    { id: "text", lock: "text", error: "text" },
  );
  for (const e of stuck) {
    await db.transaction(async (tx) => {
      // Whoever looks at the same time finds it done.
      const still = await tx.Engagement.where({ id: e.id }).select("lock").forUpdate().first();
      if (still?.lock !== e.lock || (await count(tx.Job.where((j) => and(j.type.in(["lock", "unlock"]), j.status.in(["queued", "running"]), holds(j.payload, { engagementId: e.id })))))) return;
      if (e.lock === "locking") await queueLock(tx, e.id, e.error ? 60 * 60_000 : 0);
      else {
        // The key went with the job. Nothing had changed yet.
        await setLock(tx, e.id, "locked");
        await tx.EngagementLock.where({ engagementId: e.id }).updateAndCount({ error: "Unlocking was interrupted. Enter the passphrase again." });
      }
    });
  }

  await whenIdle(async (db) => {
    await removeLeftovers(db);
    await deleteRemovedFiles();
  });
  await db.Job.where((j) => and(j.type.in(["lock", "unlock"]), j.status.in(["done", "failed"]), j.finishedAt.lt(new Date(now.getTime() - 14 * 86_400_000)))).deleteAndCount();
}
