import type { Client } from "pg";
import { escapeIdentifier as quoted } from "pg";
import { CLEAN_UP_NOTICE_DAYS, CLEAN_UP_REMINDER_DAYS, type CleanUp } from "@flawtrail/core";
import { getPrisma } from "../client";
import { NOT_ANNOUNCED, cleanUpSelect, cleanUpSettings, daysAfter, wantedFor, type CleanUpRow } from "./coming-up";
import { deleteRemovedFiles, say } from "./lock";
import { contentsOf, rowsOf, selectionOf, shapeOf, transaction } from "./rows";
import { deleted, inFile } from "./tables";
import { whenIdle } from "./watch";

// Deleting evidence, comments or whole engagements after a time: "Deleting after a time" in
// docs/ARCHITECTURE.md. Each one is announced 30 days before and once more 7 days before, and
// asked about again at the last moment: whether it is still wanted, and whether it can be done.

/** One round. Returns the lines for the audit log that somebody has to hear about. */
export async function lookAfterCleanUps(now = new Date()): Promise<string[]> {
  const prisma = getPrisma();
  const org = await cleanUpSettings(prisma);
  const waiting = await prisma.engagementCleanUp.count({ where: { dueAt: { not: null } } });
  if (!waiting && !org.cleanUpMonths && !(await prisma.customer.count({ where: { cleanUpMonths: { gt: 0 } } }))) return [];
  const events: string[] = [];
  // When somebody's engagement is being locked away right now, the next round does it.
  await whenIdle(async (db) => {
    const ids = await prisma.engagement.findMany({ where: { OR: [{ deliveredAt: { not: null } }, { cleanUp: { dueAt: { not: null } } }] }, select: { id: true }, orderBy: { deliveredAt: "asc" } });
    for (const { id } of ids) {
      try {
        const event = await lookAfterOne(db, id, now);
        if (event) events.push(event);
      } catch (e) {
        // One that can't be done holds up nobody else's.
        console.error("[clean-up] engagement", id, e);
      }
    }
    await deleteRemovedFiles();
  });
  return events;
}

async function lookAfterOne(db: Client, id: string, now: Date): Promise<string | null> {
  const prisma = getPrisma();
  const e = await prisma.engagement.findUnique({ where: { id }, select: cleanUpSelect });
  // While it is being locked, unlocked or read, everything about it waits.
  if (!e || (e.lock && e.lock !== "locked")) return null;
  const next = wantedFor(e, await cleanUpSettings(prisma));
  const row = e.cleanUp;
  const pending = row?.dueAt ? { ...row, dueAt: row.dueAt } : null;
  const where = { engagementId: id };

  if (!next || (pending && next.from > daysAfter(now, CLEAN_UP_NOTICE_DAYS) && next.from > pending.dueAt)) {
    // Not wanted any more, or not for a long time: it is announced again when it is.
    if (pending) await prisma.engagementCleanUp.update({ where, data: NOT_ANNOUNCED });
    return null;
  }
  if (next.what.every((w) => w === "remind")) {
    // Deletes nothing, so there is nothing to announce.
    if (now < next.from) return null;
    return write(db, e, "announced_clean_up", { what: next.what }, `what = '{}', "dueAt" = NULL, "announcedAt" = NULL, "remindedAt" = NULL, waits = '', done = $2, "doneAt" = $3`, [[...doneSince(e), "remind"], now]);
  }
  if (!pending || next.what.some((w) => !pending.what.includes(w))) {
    if (now < daysAfter(next.from, -CLEAN_UP_NOTICE_DAYS)) return null;
    const due = latest(next.from, daysAfter(now, CLEAN_UP_NOTICE_DAYS));
    return write(db, e, "announced_clean_up", { what: next.what, due: due.toISOString() }, `what = $2, "dueAt" = $3, "announcedAt" = $4, "remindedAt" = NULL, waits = ''`, [next.what, due, now]);
  }

  // It can become less, or later, without telling everybody again.
  const due = latest(pending.dueAt, next.from);
  const again = pending.remindedAt && now < daysAfter(due, -CLEAN_UP_REMINDER_DAYS);
  if (due > pending.dueAt || next.what.length < pending.what.length) await prisma.engagementCleanUp.update({ where, data: { dueAt: due, what: next.what, ...(again && { remindedAt: null }) } });
  if (!pending.remindedAt || again) {
    if (now < daysAfter(due, -CLEAN_UP_REMINDER_DAYS)) return null;
    // The worker may have been off for a while: the seven days count from now.
    const then = latest(due, daysAfter(now, CLEAN_UP_REMINDER_DAYS));
    return write(db, e, "announced_clean_up", { what: next.what, due: then.toISOString(), again: true }, `"dueAt" = $2, "remindedAt" = $3`, [then, now]);
  }
  if (now < latest(due, daysAfter(pending.remindedAt, CLEAN_UP_REMINDER_DAYS))) return null;
  return cleanUp(db, id, now);
}

const latest = (a: Date, b: Date) => (a > b ? a : b);
const doneSince = (e: CleanUpRow) => (e.cleanUp?.doneAt && e.deliveredAt && e.cleanUp.doneAt > e.deliveredAt ? e.cleanUp.done : []);

/** Changes the row and says so in the audit log, both or neither. */
const write = (db: Client, e: CleanUpRow, action: "announced_clean_up", metadata: object, set: string, values: unknown[]) =>
  transaction(db, "", async () => {
    await db.query(`INSERT INTO "EngagementCleanUp" ("engagementId") VALUES ($1) ON CONFLICT DO NOTHING`, [e.id]);
    await db.query(`UPDATE "EngagementCleanUp" SET ${set} WHERE "engagementId" = $1`, [e.id, ...values.map((v) => (v instanceof Date ? v.toISOString() : v))]);
    return say(db, { action, engagementId: e.id, actorId: null, metadata: { code: e.code, ...metadata } });
  });

/** Why it can't be done now, although its time has come. */
async function waitsFor(db: Client, id: string, what: CleanUp[]): Promise<string> {
  const one = async (sql: string) => (await db.query<{ n: number }>(rowsOf(sql, id))).rows[0]!.n;
  if (what.includes("engagement")) {
    const open = await one(`SELECT count(*)::int AS n FROM (SELECT status FROM "Finding" WHERE "engagementId" = :id AND "releasedAt" IS NOT NULL UNION ALL SELECT status FROM "LockedFinding" WHERE "engagementId" = :id AND "releasedAt" IS NOT NULL) f WHERE status IN ('open', 'in_progress', 'ready_for_retest')`);
    if (open) return `${open} ${open === 1 ? "finding is" : "findings are"} still open.`;
  }
  // Until its PDF is made, what is printed in a delivered report is only here.
  if ((what.includes("evidence") || what.includes("log")) && (await one(`SELECT count(*)::int AS n FROM "ReportVersion" WHERE "engagementId" = :id AND kind = 'delivery' AND "pdfAssetId" IS NULL`))) return "The PDF of a delivered report hasn't been generated yet. Download it once.";
  const jobs = deleted.find((t) => t.name === "Job")!;
  if (await one(`SELECT count(*)::int AS n FROM "Job" WHERE ${jobs.rows} AND status = 'running'`)) return "A file for this engagement is being generated right now.";
  return "";
}

/** Deletes it, all or nothing. What the storage has of it goes right after, and again until it is gone. */
async function cleanUp(db: Client, id: string, now: Date): Promise<string | null> {
  const prisma = getPrisma();
  return transaction(db, "ISOLATION LEVEL READ COMMITTED", async () => {
    // Settings and engagement stay as they are until this is done.
    await db.query(`SELECT 1 FROM "OrgSettings" WHERE id = 'org' FOR SHARE`);
    await db.query(`SELECT 1 FROM "Customer" WHERE id = (SELECT "customerId" FROM "Engagement" WHERE id = $1) FOR SHARE`, [id]);
    await db.query(`SELECT 1 FROM "Engagement" WHERE id = $1 FOR UPDATE`, [id]);
    const e = await prisma.engagement.findUnique({ where: { id }, select: cleanUpSelect });
    const next = e && (!e.lock || e.lock === "locked") ? wantedFor(e, await cleanUpSettings(prisma)) : null;
    if (!e || !next || next.from > now || next.what.some((w) => !e.cleanUp?.what.includes(w))) return null;
    const { what } = next;
    const waits = await waitsFor(db, id, what);
    if (waits || e.cleanUp!.waits) await db.query(`UPDATE "EngagementCleanUp" SET waits = $2 WHERE "engagementId" = $1`, [id, waits]);
    if (waits) return null;

    const shape = await shapeOf(db);
    const s = await selectionOf(db, id);
    const before = await contentsOf(db, s);
    const goes = (group: CleanUp) => what.includes("engagement") || what.includes(group);
    const metadata = { code: e.code, what };
    const removeFiles = async (condition: string, values: unknown[]) =>
      (await db.query(`WITH gone AS (DELETE FROM "Asset" WHERE ${condition} RETURNING path), listed AS (INSERT INTO "RemovedFile" (path) SELECT DISTINCT path FROM gone ON CONFLICT DO NOTHING) SELECT path FROM gone`, values)).rowCount ?? 0;

    if (what.includes("engagement")) {
      const locked = (await db.query<{ contents: object }>(`SELECT contents FROM "EngagementLock" WHERE "engagementId" = $1 AND "lockedAt" IS NOT NULL`, [id])).rows[0];
      for (const t of deleted) if (shape.columns.has(t.name)) await db.query(`DELETE FROM ${quoted(t.name)} WHERE ${rowsOf(t.rows, id)}`);
      for (const t of [...s.tables].reverse()) {
        if (t.name === "Engagement" || t.name === "Asset") continue;
        if (t.fate.fate === "cut") await db.query(`UPDATE ${quoted(t.name)} SET ${emptied(t.fate.empty)} WHERE ${t.where}`);
        else await db.query(`DELETE FROM ${quoted(t.name)} WHERE ${t.where}`);
      }
      // A picture somebody copied from here into another engagement's text goes too: only who could open this one was allowed to see it.
      const files = await removeFiles(`id = ANY($1) OR "engagementId" = $2`, [s.own.map((a) => a.id), id]);
      const event = await say(db, { action: "cleaned_up", engagementId: id, actorId: null, metadata: { ...metadata, title: e.title, ...before, files, ...locked?.contents } });
      await db.query(`DELETE FROM "Email" WHERE "engagementId" = $1`, [id]);
      await db.query(`DELETE FROM "Engagement" WHERE id = $1`, [id]);
      return event;
    }

    // Its files are those that nothing outside this engagement has. A report says which it was delivered with.
    const evidence = goes("evidence") && s.own.length ? (await db.query<{ id: string }>(`SELECT id FROM "Asset" WHERE id = ANY($1) AND kind = 'evidence'`, [s.own.map((a) => a.id)])).rows.map((r) => r.id) : [];
    let events = 0;
    for (const t of [...inFile].reverse()) {
      if (!t.cleanUp || !what.includes(t.cleanUp) || !shape.columns.has(t.name)) continue;
      const where = rowsOf(t.rows, id);
      if (t.fate === "cut") events += (await db.query(`UPDATE ${quoted(t.name)} SET ${emptied(t.empty)} WHERE ${where}`)).rowCount ?? 0;
      else await db.query(`DELETE FROM ${quoted(t.name)} WHERE ${where}`);
    }
    if (goes("evidence")) {
      await db.query(
        `UPDATE "ReportVersion" SET data = jsonb_set(data, '{findings}', (SELECT coalesce(jsonb_agg(f || '{"evidence": []}' ORDER BY n), '[]') FROM jsonb_array_elements(data->'findings') WITH ORDINALITY AS x(f, n)))
         WHERE "engagementId" = $1 AND jsonb_typeof(data->'findings') = 'array'`,
        [id],
      );
    }
    if (goes("log")) await db.query(`UPDATE "ReportVersion" SET data = data - 'activity' WHERE "engagementId" = $1 AND jsonb_typeof(data) = 'object'`, [id]);
    const files = await removeFiles(`id = ANY($1)`, [evidence]);
    const counts = {
      ...(goes("evidence") && { evidence: before.evidence, files }),
      ...(goes("comments") && { comments: before.comments, notes: before.notes, versions: before.versions }),
      ...(goes("log") && { log: before.log }),
      ...(goes("activity") && { events }),
    };
    await db.query(`UPDATE "EngagementCleanUp" SET what = '{}', "dueAt" = NULL, "announcedAt" = NULL, "remindedAt" = NULL, waits = '', done = $2, "doneAt" = $3 WHERE "engagementId" = $1`, [id, [...new Set([...doneSince(e), ...what])], now.toISOString()]);
    return say(db, { action: "cleaned_up", engagementId: id, actorId: null, metadata: { ...metadata, ...counts } });
  });
}

const emptied = (empty: Record<string, string>) => Object.entries(empty).map(([c, value]) => `${quoted(c)} = ${value}`).join(", ");
