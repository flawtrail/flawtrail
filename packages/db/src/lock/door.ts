import { PASSPHRASE_MINUTES, READING_HOURS, canBeLockedAway, type LockState } from "@flawtrail/core";
import type { Db, Row } from "../client";
import type { Stretch } from "../password";
import { always, json, there } from "../query";
import { decryptSecret, encryptSecret } from "../secrets";
import { sql, type Sql } from "../sql";
import { newKeys, newPassphrase, openBox, rightKeys } from "./crypt";
import { LockError } from "./error";

// What people do at the door: get a passphrase, prove that they have it, and open up again.
// The worker does the rest. Who may do it is up to whoever calls this.

const MINUTE = 60_000;
/** How long to wait after each failed attempt: four attempts in about an hour and a quarter. */
export const LOCK_PAUSES = [MINUTE, 10 * MINUTE, 60 * MINUTE];
/** Whoever is typing has their text saved in this time, and what is on its way arrives. */
const SETTLE_MS = 10_000;

export interface LockJob {
  engagementId: string;
}
export interface UnlockJob extends LockJob {
  /** The key of this one file, encrypted. It is taken out again as soon as it was used. */
  key?: string;
  reading: boolean;
  by: string | null;
}

/** Not through Prisma, which would also say that somebody changed the engagement just now. */
export async function setLock(tx: Db, engagementId: string, to: LockState): Promise<void> {
  await tx.run(sql`UPDATE "Engagement" SET lock = ${to} WHERE id = ${engagementId}`);
}

export async function queueLock(db: Db, engagementId: string, inMs = 0): Promise<void> {
  await db.Job.create({ type: "lock", payload: { engagementId } satisfies LockJob, maxAttempts: LOCK_PAUSES.length + 1, runAfter: new Date(Date.now() + inMs) });
}

/** Makes a passphrase for an engagement. It is returned once and kept nowhere. */
export async function newLock(db: Db, o: { engagementId: string; userId: string; reason: string }): Promise<string> {
  const passphrase = newPassphrase();
  const { stretch, publicKey } = await newKeys(passphrase);
  const row = { stretch: json(stretch), publicKey, reason: o.reason, lockedById: o.userId, madeAt: new Date(), confirmedAt: null, error: "" };
  await db.transaction(async (tx) => {
    await openOnly(tx, o.engagementId);
    await tx.EngagementLock.upsert({ create: { engagementId: o.engagementId, ...row }, update: row, conflictOn: ["engagementId"] });
  });
  return passphrase;
}

/** Only one that is as usual, and delivered. Holds it until the transaction ends. */
async function openOnly(tx: Db, engagementId: string): Promise<void> {
  const e = await tx.Engagement.where({ id: engagementId }).select("lock", "status").forUpdate().first();
  if (!e || e.lock) throw new LockError("This engagement is already locked, or is being locked right now.");
  if (!canBeLockedAway(e.status)) throw new LockError("You can only lock an engagement after its report is delivered.");
}

/** They typed it back: from here on nobody can change the engagement, and the worker locks it. False when it isn't the right one. */
export async function confirmLock(db: Db, o: { engagementId: string; userId: string; passphrase: string }): Promise<boolean> {
  const row = await db.EngagementLock.first({ engagementId: o.engagementId });
  if (!row || row.confirmedAt || row.lockedById !== o.userId || Date.now() - row.madeAt.getTime() > PASSPHRASE_MINUTES * MINUTE) throw new LockError("This passphrase is no longer valid. Start again to get a new one.");
  if (!(await rightKeys(o.passphrase, { stretch: row.stretch as unknown as Stretch, publicKey: row.publicKey }))) return false;
  await db.transaction(async (tx) => {
    await openOnly(tx, o.engagementId);
    // The one that was typed back, not another that was made in the meantime.
    const confirmed = await tx.EngagementLock.where({ engagementId: o.engagementId, publicKey: row.publicKey, confirmedAt: null }).updateAndCount({ confirmedAt: new Date() });
    if (!confirmed) throw new LockError("This passphrase is no longer valid. Start again to get a new one.");
    await setLock(tx, o.engagementId, "locking");
    await queueLock(tx, o.engagementId, SETTLE_MS);
  });
  return true;
}

/** Opens a locked engagement, for good or for reading. False when the passphrase isn't the right one. */
export async function askToUnlock(db: Db, o: { engagementId: string; userId: string; passphrase: string; reading: boolean }): Promise<boolean> {
  const row = await db.EngagementLock.where({ engagementId: o.engagementId }).include("engagement", (e) => always(e.select("lock"))).first();
  if (!row?.header || !["locked", "reading"].includes(row.engagement.lock)) throw new LockError("This engagement isn't locked.");
  const keys = await rightKeys(o.passphrase, { stretch: row.stretch as unknown as Stretch, publicKey: row.publicKey });
  if (!keys) return false;
  const key = openBox(Buffer.from(row.header), keys);
  await db.transaction(async (tx) => {
    const e = await tx.Engagement.where({ id: o.engagementId }).select("lock").forUpdate().first();
    const theLock = tx.EngagementLock.where({ engagementId: o.engagementId });
    if (e?.lock === "reading") {
      // Everything is there already. Only the locked file has to go, or its time starts again.
      if (o.reading) there(await theLock.updateFirst({ readUntil: new Date(Date.now() + READING_HOURS * 60 * MINUTE), openedById: o.userId }));
      else {
        await setLock(tx, o.engagementId, "");
        await dropLock((query) => tx.run(query), o.engagementId);
      }
      return;
    }
    if (e?.lock !== "locked") throw new LockError("This engagement is no longer locked.");
    await setLock(tx, o.engagementId, "unlocking");
    there(await theLock.updateFirst({ error: "" }));
    await tx.Job.create({ type: "unlock", payload: { engagementId: o.engagementId, key: encryptSecret(key.toString("base64")), reading: o.reading, by: o.userId } satisfies UnlockJob, maxAttempts: LOCK_PAUSES.length + 1, createdById: o.userId });
  });
  return true;
}
export const keyOf = (job: UnlockJob): Buffer | null => (job.key ? Buffer.from(decryptSecret(job.key), "base64") : null);

/**
 * An attempt that won't be repeated. An engagement that was being locked for the first
 * time is as it was before; one that was open for reading waits for the clock in the
 * worker to try again; and one that couldn't be unlocked stays locked. Returns the line
 * for the audit log, or null when it says nothing new.
 */
export async function giveUp(db: Db, engagementId: string, why: string, jobId: string): Promise<Row<"ActivityEvent"> | null> {
  return db.transaction(async (tx) => {
    const e = await tx.Engagement.where({ id: engagementId }).select("lock", "code").forUpdate().first();
    // It keeps no key, whatever became of it.
    await tx.run(sql`UPDATE "Job" SET payload = payload - 'key' WHERE id = ${jobId}`);
    const row = await tx.EngagementLock.first({ engagementId });
    if (!row || (e?.lock !== "locking" && e?.lock !== "unlocking")) return null;
    const opening = e.lock === "unlocking";
    const first = !opening && !row.lockedAt;
    if (opening) await setLock(tx, engagementId, "locked");
    else if (first) await setLock(tx, engagementId, "");
    await tx.EngagementLock.where({ engagementId }).updateFirst({ error: why, ...(first && { confirmedAt: null }) });
    if (row.error === why && !first) return null;
    return tx.ActivityEvent.create({ action: opening ? "unlock_failed" : "lock_failed", entityType: "engagement", entityId: engagementId, engagementId, metadata: { code: e.code, reason: why } });
  });
}

/** The locked file is needed no more: its records go now, and its parts right after. */
export async function dropLock(run: (query: Sql) => Promise<unknown>, engagementId: string): Promise<void> {
  await run(sql`WITH old AS (DELETE FROM "Asset" WHERE kind = 'locked' AND "engagementId" = ${engagementId} RETURNING path) INSERT INTO "RemovedFile" (path) SELECT DISTINCT path FROM old ON CONFLICT DO NOTHING`);
  await run(sql`DELETE FROM "EngagementLock" WHERE "engagementId" = ${engagementId}`);
}

/** Ends the reading now rather than tomorrow. */
export async function lockAgain(db: Db, engagementId: string): Promise<boolean> {
  const changed = await db.run(sql`UPDATE "Engagement" SET lock = 'locking' WHERE id = ${engagementId} AND lock = 'reading'`);
  if (changed) await queueLock(db, engagementId, SETTLE_MS);
  return changed > 0;
}
