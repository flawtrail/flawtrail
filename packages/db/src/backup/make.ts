import { pipeline } from "node:stream/promises";
import { Readable } from "node:stream";
import { createGzip, gzipSync } from "node:zlib";
import { Client } from "pg";
import { to as copyTo } from "pg-copy-streams";
import { directUrl } from "../client";
import { ASSET_PATH, places, type Places } from "../files/places";
import { opened, seal, uploadsKeyId } from "../files/seal";
import { modelNames, type ModelName } from "../client";
import { cleanUp } from "./clean";
import { BackupError, backupWords } from "./error";
import { CONTENTS, UPLOADS, listBackups, newName, pathOf, placeSize, type BackupPlace, type BackupSettings, type Shelf } from "./place";
import { countRows, readRows, readUpload, type Contents, type Table } from "./read";

// Makes a backup while everybody goes on working. PostgreSQL gives the rows of
// every table as they were at one moment (a transaction of its own), so nothing
// but Flawtrail is needed, here or for a restore. They are compressed, cut into
// parts and encrypted before they leave this process.
//
//   weekly/2026-12-24-020004-9f3a/data.0001 …   the rows, table after table
//   weekly/2026-12-24-020004-9f3a/contents      what is in it; written last
//   uploads/<key>/evidence/ab/abcd….png         each upload once, for all backups

const PART_BYTES = 32 * 1024 * 1024;
const AT_ONCE = 4;

/** What stays out, and why. */
export const LEFT_OUT: Partial<Record<ModelName, string>> = {
  UserSession: "everybody signs in again, also whoever was signed out since",
  PasskeyChallenge: "counts for minutes",
  Counter: "counts for minutes",
  ReportLink: "a link that was ended since would work again",
  LiveTicket: "belongs to a session, and counts for a minute",
  LiveMessage: "what servers told each other a moment ago",
  AgentConnection: "people connect their apps again, also those that were ended since",
  AgentConnectionToken: "belongs to those connections",
  LightCopy: "is made again from the original when somebody looks",
  Job: "what was still to do then has been done since, or belongs to another server",
  ServiceCheck: "readings of a server that may be gone",
  Backup: "says what is in the place for backups, not what is in Flawtrail",
  BackupPlan: "the worker writes it when it starts",
  Demo: "a copy of a demo is an ordinary installation, which nothing may empty",
};

export interface Made {
  path: string;
  /** Of the rows, as stored. */
  bytes: number;
  files: number;
  newFiles: number;
  missing: number;
  /** What all backups together take up now, and how many there are. Null when the place doesn't say. */
  placeBytes: number | null;
  kept: number | null;
  /** Why old ones couldn't be removed, or null. The backup itself is fine. */
  error: string | null;
}

export async function makeBackup(settings: BackupSettings, o: { shelf?: Shelf; uploads?: Places; partBytes?: number } = {}): Promise<Made> {
  const { place } = settings;
  await place.ready();
  const db = new Client({ connectionString: directUrl(), connectionTimeoutMillis: 5000 });
  // An error on a connection that nothing waits for would end the whole process.
  db.on("error", () => undefined);
  await db.connect();
  try {
    // Two at a time would each count on files that the other one is cleaning up.
    const { rows } = await db.query("SELECT pg_try_advisory_lock(hashtext('backup')) AS mine");
    if (!rows[0].mine) throw new BackupError("Another backup is already running.");

    // First, so what is left of failed ones can't fill the disk until none fits.
    if (o.shelf !== "before-restore") await cleanUp(settings, true).catch(() => undefined);

    const now = new Date();
    const shelf = o.shelf ?? ((await hasThisWeek(place, now)) ? "daily" : "weekly");
    const name = newName(now);
    const path = pathOf({ shelf, name });
    try {
      return await write(db, settings, { now, shelf, name, path, uploads: o.uploads ?? places(), partBytes: o.partBytes ?? PART_BYTES });
    } catch (e) {
      // Half a backup is of no use to anybody. In a bucket its own rules remove it.
      if (place.tidy) for (const file of await place.list(path).catch(() => [])) await place.remove(file).catch(() => undefined);
      throw e;
    }
  } finally {
    await db.end().catch(() => undefined);
  }
}

async function write(db: Client, settings: BackupSettings, o: { now: Date; shelf: Shelf; name: string; path: string; uploads: Places; partBytes: number }): Promise<Made> {
  const { place } = settings;
  const { now, name, path } = o;

  await db.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
  const tables = await tablesOf(db);
  const migrations = (await db.query(`SELECT migration_name AS name FROM "_prisma_migrations" WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL ORDER BY migration_name`)).rows.map((r) => r.name as string);
  const { parts, bytes } = await writeRows(db, tables, place, path, name, o.partBytes);
  const wanted = (await db.query(`SELECT DISTINCT path FROM "Asset" ORDER BY path`)).rows.map((r) => r.path as string);
  await db.query("COMMIT");

  const copied = await copyUploads(db, place, wanted, o.uploads, o.shelf === "weekly" && place.kind === "folder");
  const contents: Contents = { format: 1, madeAt: now.toISOString(), migrations, tables, parts, uploads: copied.paths, missing: copied.missing, elsewhere: copied.elsewhere };
  // Read back before it counts as a backup.
  await readRows(place, path, contents);
  const sealed = seal(`${name}/${CONTENTS}`, gzipSync(JSON.stringify(contents)), "backups");
  await place.write(`${path}/${CONTENTS}`, sealed, (stored) => {
    if (!stored?.equals(sealed)) throw new BackupError("The backup didn't come back as it was written.");
  });

  let error: string | null = null;
  if (o.shelf !== "before-restore") {
    await cleanUp(settings, copied.missing > 0).catch((e) => {
      error = `Old backups couldn't be removed. ${backupWords(e) ?? "The worker's log has the details."}`;
      if (!backupWords(e)) console.error("backup clean-up", (e as Error).message);
    });
  }
  // For the overview of what takes up space. The backup counts without it.
  const [placeBytes, kept] = await Promise.all([placeSize(place), listBackups(place).then((all) => all.filter((b) => b.finished).length)]).catch(() => [null, null]);
  return { path, bytes, files: copied.paths.length, newFiles: copied.newFiles, missing: copied.missing, placeBytes, kept, error };
}

/** Weeks start on Monday, in UTC like the names. */
async function hasThisWeek(place: BackupPlace, now: Date): Promise<boolean> {
  const monday = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - ((now.getUTCDay() + 6) % 7))).toISOString().slice(0, 10);
  return (await listBackups(place)).some((b) => b.shelf === "weekly" && b.finished && b.name >= monday);
}

/** The tables of this version that are there, with their columns. Others in the same database aren't ours. */
async function tablesOf(db: Client): Promise<Table[]> {
  const ours = ["_prisma_migrations", ...modelNames.filter((m) => !(m in LEFT_OUT))];
  const { rows } = await db.query<{ name: string; columns: string[] }>(
    `SELECT c.relname AS name, array_agg(a.attname::text ORDER BY a.attnum) AS columns
     FROM pg_class c JOIN pg_attribute a ON a.attrelid = c.oid AND a.attnum > 0 AND NOT a.attisdropped AND a.attgenerated = ''
     WHERE c.relkind = 'r' AND c.relnamespace = current_schema()::regnamespace AND c.relname = ANY($1)
     GROUP BY c.relname ORDER BY c.relname`,
    [ours],
  );
  const there = new Set(rows.map((r) => r.name));
  if (ours.some((t) => !there.has(t))) throw new BackupError("The database isn't up to date with this version. Run db:setup first.");
  return rows.map((r) => ({ name: r.name, columns: r.columns, rows: 0, bytes: 0 }));
}

export const quoted = (name: string) => `"${name.replaceAll('"', '""')}"`;
export const copySql = (t: Pick<Table, "name" | "columns">, rest: string) => `COPY ${quoted(t.name)} (${t.columns.map(quoted).join(", ")}) ${rest}`;

/** Fills in how many rows and bytes each table has: that is also where the next one begins. */
async function writeRows(db: Client, tables: Table[], place: BackupPlace, path: string, name: string, partBytes: number): Promise<{ parts: number; bytes: number }> {
  async function* rows() {
    for (const t of tables) {
      for await (const chunk of db.query(copyTo(copySql(t, "TO STDOUT"))) as AsyncIterable<Buffer>) {
        t.bytes += chunk.length;
        t.rows += countRows(chunk);
        yield chunk;
      }
    }
  }
  let parts = 0;
  let bytes = 0;
  let waiting: Buffer[] = [];
  let size = 0;
  async function flush() {
    const file = `data.${String(++parts).padStart(4, "0")}`;
    const part = seal(`${name}/${file}`, Buffer.concat(waiting), "backups");
    waiting = [];
    size = 0;
    await place.write(`${path}/${file}`, part);
    bytes += part.length;
  }
  await pipeline(Readable.from(rows()), createGzip(), async (packed: AsyncIterable<Buffer>) => {
    for await (const chunk of packed) {
      waiting.push(chunk);
      size += chunk.length;
      if (size >= partBytes) await flush();
    }
  });
  if (size) await flush();
  return { parts, bytes };
}

/** Copies what isn't there yet. An upload never changes, so once is enough, as long as the copy stays good: `again` reads them all and replaces what went bad. */
async function copyUploads(db: Client, place: BackupPlace, wanted: string[], from: Places, again: boolean) {
  const root = `${UPLOADS}/${uploadsKeyId()}`;
  const there = new Set((await place.list(root)).map((p) => p.slice(root.length + 1)));
  const result = { paths: [] as string[], newFiles: 0, missing: 0, elsewhere: !!from.before };

  async function one(path: string) {
    if (there.has(path) && (!again || (await readUpload(place, path)))) return void result.paths.push(path);
    const stored = ASSET_PATH.test(path) ? await from.folder.read(path) : null;
    if (!stored) {
      // In the bucket, or deleted a moment ago, or lost.
      if (from.before || !(await db.query(`SELECT 1 FROM "Asset" WHERE path = $1 LIMIT 1`, [path])).rowCount) return;
      return void result.missing++;
    }
    if (!opened(path, stored)) return void result.missing++;
    await place.write(`${root}/${path}`, stored, (written) => {
      if (!written?.equals(stored)) throw new BackupError("An uploaded file didn't come back as it was written.");
    });
    result.paths.push(path);
    result.newFiles++;
  }

  const todo = wanted.values();
  const work = async () => {
    for (const path of todo) await one(path);
  };
  await Promise.all(Array.from({ length: AT_ONCE }, work));
  result.paths.sort();
  return result;
}
