import type { Client } from "pg";
import { escapeIdentifier as quoted, escapeLiteral } from "pg";
import type { ActivityAction, LockedContents } from "@flawtrail/core";
import { AssetError } from "../files/error";
import { and } from "@prisma/orm-postgres/orm-client";
import { db as tables } from "../client";
import type { Stretch } from "../password";
import { sql } from "../sql";
import { readAssetFile, removeUnneededFiles, storeLockedPart } from "../storage";
import { decrypted, encrypted, newFile } from "./crypt";
import { LockError } from "./error";
import { inPieces, packed, readRecords, record, unpacked, type Pointer, type TableEnd, type Tail } from "./file";
import { Scratch, connected, contentsOf, copyOut, counting, digestOf, mustMatch, pointersInto, rowsOf, selectionOf, shapeOf, transaction, undo, type Known, type Selection } from "./rows";
import { deleted } from "./tables";

// Locks one engagement away: steps 3 to 6 of "Locking away" in docs/ARCHITECTURE.md. Until
// the transaction in `remove` commits, nothing is gone. It can be stopped anywhere and
// started again.

const PART_BYTES = 32 * 1024 * 1024;
/** Somebody can still have been writing when it was stopped. After so many tries something else is wrong. */
const TRIES = 3;

/** One at a time, whatever it is: locking, unlocking or tidying up after either. */
export const ONE_AT_A_TIME = "SELECT pg_advisory_lock(hashtext('flawtrail-lock'))";

export type Step = "stored part" | "written" | "checked" | "deleting" | "deleted" | "removed file" | "put file" | "files are back" | "opening" | "opened";
export interface Options {
  /** Of Flawtrail, for the file. */
  version?: string;
  partBytes?: number;
  /** Tests stop it here. */
  at?: (step: Step) => void | Promise<void>;
  known?: Known;
}

interface Written {
  parts: string[];
  header: Buffer;
  key: Buffer;
  bytes: number;
  contents: LockedContents;
  tables: Map<string, TableEnd>;
  own: Selection["own"];
  pointers: Pointer[];
}

export async function lockAway(engagementId: string, o: Options = {}): Promise<{ event: string | null; contents: LockedContents | null }> {
  return connected(async (db) => {
    await db.query(ONE_AT_A_TIME);
    const { rows } = await db.query<{ lock: string; code: string; stretch: Stretch | null; publicKey: string | null; confirmedAt: Date | null }>(
      `SELECT e.lock, e.code, l.stretch, l."publicKey", l."confirmedAt" FROM "Engagement" e LEFT JOIN "EngagementLock" l ON l."engagementId" = e.id WHERE e.id = $1`,
      [engagementId],
    );
    const e = rows[0];
    let event: string | null = null;
    let contents: LockedContents | null = null;
    // Done already, by a job that was stopped before it could say so.
    if (e?.lock === "locking") {
      if (!e.stretch || !e.publicKey || !e.confirmedAt) throw new LockError("The passphrase hasn't been confirmed yet.");
      const migrations = await mustMatch(db, o.known?.names);
      for (let n = 1; !event; n++) {
        if (n > TRIES) throw new LockError("Something in this engagement keeps changing, so it can't be locked right now.", true);
        await removeLeftovers(db, engagementId);
        const written = await write(db, { ...e, stretch: e.stretch, publicKey: e.publicKey, id: engagementId, migrations }, o);
        await o.at?.("written");
        await check(db, engagementId, written, o);
        await o.at?.("checked");
        event = await remove(db, engagementId, written, o);
        contents = written.contents;
      }
      await o.at?.("deleted");
    }
    await deleteRemovedFiles(o);
    return { event, contents };
  });
}

/** Parts that no lock knows of: what an attempt that was stopped has left. */
export async function removeLeftovers(db: Client, engagementId?: string): Promise<number> {
  const { rows } = await db.query<{ path: string }>(
    `WITH gone AS (
       DELETE FROM "Asset" a WHERE a.kind = 'locked' AND NOT EXISTS (SELECT 1 FROM "EngagementLock" l WHERE l."engagementId" = a."engagementId" AND a.id = ANY(l.parts))
         ${engagementId ? `AND a."engagementId" = ${escapeLiteral(engagementId)}` : ""} RETURNING a.path
     ) INSERT INTO "RemovedFile" (path) SELECT DISTINCT path FROM gone ON CONFLICT DO NOTHING RETURNING path`,
  );
  return rows.length;
}

/** What has to be true of a file in the storage before its engagement can go. */
async function contentOf(path: string): Promise<Buffer | null> {
  try {
    return await readAssetFile(path);
  } catch (e) {
    if (!(e instanceof AssetError)) throw e;
    // Lost before, so there is nothing to lose now.
    if (e.status === 404) return null;
    if (e.status === 503) throw new LockError("The file storage isn't responding.", true, { cause: e });
    throw new LockError("An upload in this engagement can't be opened: it is damaged, or it was encrypted with another SECRETS_KEY. Locking would lose it permanently. See Settings, Status.", false, { cause: e });
  }
}

async function write(db: Client, e: { id: string; code: string; stretch: Stretch; publicKey: string; migrations: string[] }, o: Options): Promise<Written> {
  return transaction(db, "ISOLATION LEVEL REPEATABLE READ READ ONLY", async () => {
    const shape = await shapeOf(db);
    const s = await selectionOf(db, e.id);
    const pointers = await pointersInto(db, s, shape);
    const contents: LockedContents = { ...(await contentsOf(db, s)), files: 0, fileBytes: 0, missing: 0 };
    const tables = new Map<string, TableEnd>();
    const assets = s.tables.find((t) => t.name === "Asset")!;
    const files = (await db.query<{ path: string; sha256: string; size: number }>(`SELECT DISTINCT path, sha256, size FROM "Asset" WHERE ${assets.where} ORDER BY path`)).rows;
    const madeAt = new Date();

    async function* records(): AsyncGenerator<Buffer> {
      yield record("H", { format: 1, version: o.version ?? "", madeAt: madeAt.toISOString(), engagement: { id: e.id, code: e.code }, migrations: e.migrations });
      for (const t of s.tables) {
        const columns = shape.columns.get(t.name)!.map((c) => c.name);
        yield record("T", { name: t.name, columns });
        const c = counting();
        for await (const chunk of copyOut(db, quoted(t.name), columns, shape.keys.get(t.name)!, t.where)) {
          c.add(chunk);
          for (const piece of inPieces(chunk)) yield record("D", piece);
        }
        const end = c.end();
        tables.set(t.name, end);
        yield record("E", end);
      }
      for (const f of files) {
        const content = await contentOf(f.path);
        yield record("F", f);
        if (content) {
          contents.files++;
          contents.fileBytes += content.length;
          for (const piece of inPieces(content)) yield record("D", piece);
        } else contents.missing++;
        yield record("E", { missing: !content });
      }
      yield record("Z", { contents, tables: s.tables.length, pointers } satisfies Tail);
    }

    const file = newFile({ engagement: e.id, stretch: e.stretch, publicKey: e.publicKey, madeAt });
    const parts: string[] = [];
    let bytes = 0;
    let waiting: Buffer[] = [];
    let size = 0;
    const flush = async () => {
      parts.push(await storeLockedPart(Buffer.concat(waiting), { engagementId: e.id, name: `${e.code} locked ${parts.length + 1}` }));
      waiting = [];
      size = 0;
      await o.at?.("stored part");
    };
    for await (const chunk of encrypted(file, packed(records()))) {
      waiting.push(chunk);
      size += chunk.length;
      bytes += chunk.length;
      if (size >= (o.partBytes ?? PART_BYTES)) await flush();
    }
    if (size) await flush();
    return { parts, header: file.header, key: file.key, bytes, contents, tables, own: s.own, pointers };
  });
}

/** The parts of a file from the storage, in their order. */
export async function* partsOf(ids: string[]): AsyncGenerator<Buffer> {
  const rows = await tables.Asset.where((a) => and(a.id.in(ids), a.kind.eq("locked"))).select("id", "path").all();
  for (const id of ids) {
    const row = rows.find((r) => r.id === id);
    if (!row) throw new LockError("Part of the locked file is missing. Ask your server administrator to look for it in a backup.");
    try {
      yield await readAssetFile(row.path);
    } catch (e) {
      if (!(e instanceof AssetError)) throw e;
      throw new LockError(e.status === 503 ? "The file storage isn't responding." : "Part of the locked file can't be read from storage. Ask your server administrator to look for it in a backup.", e.status === 503, { cause: e });
    }
  }
}

/** Reads all of it back, and unlocks it once in a schema that is thrown away again. */
async function check(db: Client, engagementId: string, w: Written, o: Options): Promise<void> {
  const differs = () => new LockError("The locked file couldn't be verified. Nothing was deleted.", true);
  await db.query("BEGIN");
  try {
    const scratch = new Scratch(db, o.known);
    let seen = 0;
    let files = 0;
    let fileBytes = 0;
    const tail = await readRecords(unpacked(decrypted(w.key, partsOf(w.parts))), {
      async head(h) {
        if (h.engagement.id !== engagementId) throw differs();
        await scratch.make(h.migrations);
      },
      async table(t, rows) {
        await scratch.fill(t.name, t.columns, rows);
        const wanted = w.tables.get(t.name);
        const shape = await shapeOf(db);
        const got = await digestOf(copyOut(db, quoted(t.name), t.columns, shape.keys.get(t.name)!, "true"));
        if (!wanted || got.rows !== wanted.rows || got.sha256 !== wanted.sha256) throw differs();
        seen++;
      },
      async file(_f, content) {
        files++;
        fileBytes += content.length;
      },
    });
    if (seen !== w.tables.size || files !== w.contents.files || fileBytes !== w.contents.fileBytes || JSON.stringify(tail?.contents) !== JSON.stringify(w.contents)) throw differs();
  } finally {
    await undo(db);
  }
}

/** The one step after which there is no way back but the passphrase. Null, and nothing changed, when anything is different from what is in the file. */
async function remove(db: Client, id: string, w: Written, o: Options): Promise<string | null> {
  const changed = new Error("changed");
  try {
    return await transaction(db, "ISOLATION LEVEL READ COMMITTED", async () => {
      // Whoever wants to add something to it waits from here on, and is refused after that.
      const e = (await db.query<{ lock: string; code: string }>(`SELECT lock, code FROM "Engagement" WHERE id = $1 FOR UPDATE`, [id])).rows[0];
      if (e?.lock !== "locking") throw new LockError("This engagement is no longer being locked.");
      const jobs = deleted.find((t) => t.name === "Job")!;
      if ((await db.query(`SELECT 1 FROM "Job" WHERE ${rowsOf(jobs.rows, id)} AND status = 'running' LIMIT 1`)).rowCount) throw new LockError("A file for this engagement, such as a PDF, is being generated right now.", true);

      for (const t of (await selectionOf(db, id)).tables) await db.query(`SELECT count(*) FROM (SELECT 1 FROM ${quoted(t.name)} WHERE ${t.where} FOR UPDATE) held`);
      // Once more, now that they are held: is each of them in the file as it is?
      const s = await selectionOf(db, id);
      const shape = await shapeOf(db);
      for (const t of s.tables) {
        const now = await digestOf(copyOut(db, quoted(t.name), shape.columns.get(t.name)!.map((c) => c.name), shape.keys.get(t.name)!, t.where));
        const then = w.tables.get(t.name);
        if (now.sha256 !== then?.sha256 || now.rows !== then.rows) throw changed;
      }
      if (s.tables.length !== w.tables.size || JSON.stringify(s.own) !== JSON.stringify(w.own) || JSON.stringify(await pointersInto(db, s, shape)) !== JSON.stringify(w.pointers)) throw changed;
      const there = await db.query(`SELECT 1 FROM "Asset" WHERE id = ANY($1) AND kind = 'locked' AND "engagementId" = $2`, [w.parts, id]);
      if (!w.parts.length || there.rowCount !== w.parts.length) throw changed;
      await o.at?.("deleting");

      await db.query(
        `INSERT INTO "LockedFinding" (id, "engagementId", number, severity, state, status, "systemId", "releasedAt", "dueAt", "resolvedAt", "statusChangedAt", "createdAt", "fixerIds", "groupIds")
         SELECT f.id, f."engagementId", f.number, f.severity, f.state, f.status, f."systemId", f."releasedAt", f."dueAt", f."resolvedAt", f."statusChangedAt", f."createdAt",
           ARRAY(SELECT x."userId" FROM "FindingFixer" x WHERE x."findingId" = f.id ORDER BY 1), ARRAY(SELECT x."groupId" FROM "FindingFixerGroup" x WHERE x."findingId" = f.id ORDER BY 1)
         FROM "Finding" f WHERE f."engagementId" = $1`,
        [id],
      );
      // The file of the last time, when it was open for reading.
      await db.query(`WITH old AS (DELETE FROM "Asset" WHERE id IN (SELECT unnest(parts) FROM "EngagementLock" WHERE "engagementId" = $1) RETURNING path) INSERT INTO "RemovedFile" (path) SELECT DISTINCT path FROM old ON CONFLICT DO NOTHING`, [id]);
      for (const t of deleted) if (shape.columns.has(t.name)) await db.query(`DELETE FROM ${quoted(t.name)} WHERE ${rowsOf(t.rows, id)}`);
      for (const t of [...s.tables].reverse()) {
        if (t.fate.fate === "cut") {
          const set = Object.entries(t.fate.empty).map(([c, value]) => `${quoted(c)} = ${value}`);
          await db.query(`UPDATE ${quoted(t.name)} SET ${set.join(", ")}${t.name === "Engagement" ? ", lock = 'locked'" : ""} WHERE ${t.where}`);
        } else if (t.name === "Asset") {
          await db.query(`DELETE FROM "Asset" WHERE id = ANY($1)`, [w.own.map((a) => a.id)]);
          await db.query(`INSERT INTO "RemovedFile" (path) SELECT DISTINCT unnest($1::text[]) ON CONFLICT DO NOTHING`, [w.own.map((a) => a.path)]);
        } else await db.query(`DELETE FROM ${quoted(t.name)} WHERE ${t.where}`);
      }
      const lock = await db.query<{ again: boolean; by: string | null }>(
        `UPDATE "EngagementLock" l SET header = $2, parts = $3, bytes = $4, contents = $5, "lockedAt" = now() AT TIME ZONE 'UTC', "readUntil" = NULL, "openedById" = NULL, error = ''
         FROM "EngagementLock" old WHERE l."engagementId" = $1 AND old."engagementId" = $1 RETURNING old."lockedAt" IS NOT NULL AS again, l."lockedById" AS by`,
        [id, w.header, w.parts, w.bytes, w.contents],
      );
      const { again, by } = lock.rows[0]!;
      return await say(db, { action: "locked_engagement", engagementId: id, actorId: again ? null : by, metadata: { code: e.code, ...w.contents, ...(again && { again: true }) } });
    });
  } catch (e) {
    if (e === changed) return null;
    throw e;
  }
}

/** A line in the audit log, in the same transaction as what it is about. Returns its id. */
export async function say(db: Client, a: { action: ActivityAction; engagementId: string; actorId: string | null; metadata: object }): Promise<string> {
  const { rows } = await db.query<{ id: string }>(
    `INSERT INTO "ActivityEvent" (id, "actorId", action, "entityType", "entityId", "engagementId", metadata, "createdAt")
     VALUES ('c' || substr(md5(random()::text || clock_timestamp()::text), 1, 24), $1, $2, 'engagement', $3, $3, $4, clock_timestamp() AT TIME ZONE 'UTC') RETURNING id`,
    [a.actorId, a.action, a.engagementId, a.metadata],
  );
  return rows[0]!.id;
}

/** Deletes what `RemovedFile` lists, unless a record has the same file again. What the storage doesn't let go of stays on the list. */
export async function deleteRemovedFiles(o: Pick<Options, "at"> = {}): Promise<{ removed: number; left: number }> {
  const result = { removed: 0, left: 0 };
  for (const { path } of await tables.RemovedFile.orderBy((f) => f.path.asc()).all()) {
    try {
      await removeUnneededFiles([path]);
    } catch (e) {
      if (!(e instanceof AssetError)) throw e;
      result.left++;
      continue;
    }
    await tables.RemovedFile.where({ path }).deleteAndCount();
    result.removed++;
    await o.at?.("removed file");
  }
  // Pieces of a report that web servers told each other. They tidy up too, unless they were stopped.
  await tables.run(sql`DELETE FROM "LiveMessage" WHERE "createdAt" < now() AT TIME ZONE 'UTC' - interval '1 minute'`);
  return result;
}
