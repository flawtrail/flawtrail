import { createHash } from "node:crypto";
import { pipeline } from "node:stream/promises";
import { Readable } from "node:stream";
import { Client, escapeIdentifier as quoted, escapeLiteral } from "pg";
import { from as copyFrom, to as copyTo } from "pg-copy-streams";
import type { LockedContents } from "@flawtrail/core";
import { countRows } from "../backup/read";
import { directUrl } from "../client";
import { migrationSql, migrations } from "../setup/migration-files";
import { LockError } from "./error";
import type { Pointer, TableEnd } from "./file";
import { OWN_ACTIONS, inFile, type Fate } from "./tables";

// The rows of one engagement: which ones they are, reading them out, and putting them back.
// Everything is one transaction of whoever calls this, on a connection of its own.

export async function connected<T>(work: (db: Client) => Promise<T>): Promise<T> {
  const db = new Client({ connectionString: directUrl(), connectionTimeoutMillis: 5000, application_name: "flawtrail lock" });
  // An error on a connection that nothing waits for would end the whole process.
  db.on("error", () => undefined);
  await db.connect();
  try {
    // The same row has to read the same each time, whatever the database is set to.
    await db.query("SET TimeZone = 'UTC'; SET DateStyle = 'ISO, YMD'; SET IntervalStyle = 'postgres'; SET extra_float_digits = 1; SET bytea_output = 'hex'");
    return await work(db);
  } finally {
    await db.end().catch(() => undefined);
  }
}

/** Undoes a transaction. A copy that was stopped in the middle can keep the connection busy; closing it undoes everything too. */
export const undo = (db: Client): Promise<unknown> => Promise.race([db.query("ROLLBACK").catch(() => undefined), new Promise((r) => setTimeout(r, 2000).unref())]);

/** Runs it whole or not at all. */
export async function transaction<T>(db: Client, how: string, work: () => Promise<T>): Promise<T> {
  await db.query(`BEGIN ${how}`);
  try {
    const result = await work();
    await db.query("COMMIT");
    return result;
  } catch (e) {
    await undo(db);
    throw e;
  }
}

// ── What a database looks like ──

export interface Column {
  name: string;
  nullable: boolean;
}
export interface Reference {
  table: string;
  column: string;
  nullable: boolean;
  to: string;
  toColumn: string;
}
export interface Shape {
  schema: string;
  columns: Map<string, Column[]>;
  keys: Map<string, string[]>;
  references: Reference[];
}

/** Tables, columns and references of the schema that is in use, from the database itself: it can be older or newer than the code. */
export async function shapeOf(db: Client): Promise<Shape> {
  const schema = (await db.query("SELECT current_schema() AS s")).rows[0].s as string;
  const cols = await db.query<{ t: string; c: string; nullable: boolean; key: number | null }>(
    `SELECT c.relname AS t, a.attname AS c, NOT a.attnotnull AS nullable, array_position(i.indkey::int2[], a.attnum) AS key
     FROM pg_class c JOIN pg_attribute a ON a.attrelid = c.oid AND a.attnum > 0 AND NOT a.attisdropped AND a.attgenerated = ''
     LEFT JOIN pg_index i ON i.indrelid = c.oid AND i.indisprimary
     WHERE c.relkind = 'r' AND c.relnamespace = $1::regnamespace ORDER BY c.relname, a.attnum`,
    [quoted(schema)],
  );
  const columns = new Map<string, Column[]>();
  const keys = new Map<string, string[]>();
  for (const r of cols.rows) {
    columns.set(r.t, [...(columns.get(r.t) ?? []), { name: r.c, nullable: r.nullable }]);
    if (r.key !== null) keys.set(r.t, [...(keys.get(r.t) ?? []), r.c]);
  }
  const refs = await db.query<{ t: string; c: string; t2: string; c2: string }>(
    `SELECT t.relname AS t, a.attname AS c, p.relname AS t2, b.attname AS c2
     FROM pg_constraint k JOIN pg_class t ON t.oid = k.conrelid JOIN pg_class p ON p.oid = k.confrelid
     JOIN pg_attribute a ON a.attrelid = t.oid AND a.attnum = k.conkey[1] JOIN pg_attribute b ON b.attrelid = p.oid AND b.attnum = k.confkey[1]
     WHERE k.contype = 'f' AND cardinality(k.conkey) = 1 AND t.relnamespace = $1::regnamespace ORDER BY 1, 2`,
    [quoted(schema)],
  );
  const references = refs.rows.map((r) => ({ table: r.t, column: r.c, nullable: columns.get(r.t)!.find((x) => x.name === r.c)!.nullable, to: r.t2, toColumn: r.c2 }));
  return { schema, columns, keys, references };
}

/** Which migrations this database has. */
export const migrationsOf = async (db: Client): Promise<string[]> =>
  (await db.query<{ name: string }>(`SELECT migration_name AS name FROM "_prisma_migrations" WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL ORDER BY migration_name`)).rows.map((r) => r.name);

/** Throws while the database and this version aren't the same age: an update is on its way. */
export async function mustMatch(db: Client, known = migrations()): Promise<string[]> {
  const there = await migrationsOf(db);
  if (there.length !== known.length || there.some((m, i) => m !== known[i])) throw new LockError("Flawtrail is being updated right now. This continues when the update is done.", true);
  return there;
}

// ── Which rows ──

/** The tables in the file that this database has, and the condition for the rows of one engagement in each. */
export interface Selection {
  engagementId: string;
  tables: { name: string; fate: Fate & { fate: "file" | "cut" }; where: string }[];
  /** Uploads that only this engagement uses. The others in the file are copies: their originals stay. */
  own: { id: string; path: string }[];
}

export const rowsOf = (condition: string, engagementId: string): string => condition.replaceAll(":id", escapeLiteral(engagementId));
const listed = (ids: string[]): string => (ids.length ? ids.map((id) => escapeLiteral(id)).join(", ") : "NULL");
/** An id as Prisma makes them, on its own in a text. */
const ID = `'\\mc[a-z0-9]{24}\\M'`;

export async function selectionOf(db: Client, engagementId: string): Promise<Selection> {
  const { columns } = await shapeOf(db);
  const tables = inFile.filter((t) => columns.has(t.name)).map((t) => ({ name: t.name, fate: t, where: `(${rowsOf(t.rows, engagementId)})` }));
  const at = (name: string) => tables.find((t) => t.name === name)!;

  // Every upload that is attached to something here or named in one of its texts.
  const texts = tables.filter((t) => t.name !== "Asset").map((t) => `SELECT DISTINCT m[1] AS id FROM ${quoted(t.name)} t, regexp_matches(t::text, ${ID}, 'g') m WHERE ${t.where}`);
  const uploads = await db.query<{ id: string; path: string; kind: string; engagementId: string | null }>(
    `SELECT id, path, kind, "engagementId" FROM "Asset" WHERE ${at("Asset").where} OR (kind <> 'locked' AND id IN (${texts.join(" UNION ")})) ORDER BY id`,
  );
  // Those of nobody in particular, such as evidence, are ours when nothing else has them.
  const ours = uploads.rows.filter((a) => a.engagementId === engagementId || (a.engagementId === null && ["evidence", "pdf", "docx"].includes(a.kind)));
  const elsewhere = new Set<string>();
  if (ours.length) {
    const used = [
      `SELECT "assetId" AS id FROM "Evidence" WHERE NOT ${at("Evidence").where} AND "assetId" IN (${listed(ours.map((a) => a.id))})`,
      `SELECT "assetId" FROM "InboxEvidence" WHERE NOT ${at("InboxEvidence").where} AND "assetId" IN (${listed(ours.map((a) => a.id))})`,
      `SELECT "pdfAssetId" FROM "ReportVersion" WHERE NOT ${at("ReportVersion").where} AND "pdfAssetId" IN (${listed(ours.map((a) => a.id))})`,
      // A picture in a text that somebody copied from here.
      ...[
        ...["Finding", "ReportVersion", "ReportSection", "InboxItem"].map((t) => [t, `NOT ${at(t).where}`]),
        ...["FindingTemplate", "Snippet", "ChecklistTemplate", "ComponentDefinition"].map((t) => [t, "true"]),
      ].map(([t, where]) => `SELECT m[1] FROM ${quoted(t!)} t, regexp_matches(t::text, ${ID}, 'g') m WHERE ${where} AND m[1] IN (${listed(ours.map((a) => a.id))})`),
    ];
    for (const r of (await db.query<{ id: string }>(`${used.join(" UNION ")}`)).rows) elsewhere.add(r.id);
  }
  at("Asset").where = `(id IN (${listed(uploads.rows.map((a) => a.id))}))`;
  return { engagementId, tables, own: ours.filter((a) => !elsewhere.has(a.id)).map(({ id, path }) => ({ id, path })) };
}

/** Rows that stay and point at something that goes: a finding elsewhere that was a duplicate of one here. */
export async function pointersInto(db: Client, s: Selection, shape: Shape): Promise<Pointer[]> {
  const found: Pointer[] = [];
  for (const r of shape.references) {
    const to = s.tables.find((t) => t.name === r.to && t.fate.fate === "file");
    const key = shape.keys.get(r.table);
    if (!to || !key) continue;
    const from = s.tables.find((t) => t.name === r.table);
    const gone = to.name === "Asset" ? `id IN (${listed(s.own.map((a) => a.id))})` : to.where;
    // What can't be without it goes along with it. Only tables that say so may (TABLES: "deleted").
    if (!r.nullable) continue;
    const { rows } = await db.query<{ key: Record<string, string>; value: string }>(
      `SELECT json_build_object(${key.map((k) => `${escapeLiteral(k)}, ${quoted(k)}::text`).join(", ")}) AS key, ${quoted(r.column)}::text AS value FROM ${quoted(r.table)}
       WHERE ${quoted(r.column)} IN (SELECT ${quoted(r.toColumn)} FROM ${quoted(r.to)} WHERE ${gone})${from ? ` AND NOT ${from.where}` : ""} ORDER BY ${key.map(quoted).join(", ")}`,
    );
    found.push(...rows.map((x) => ({ table: r.table, column: r.column, key: x.key, value: x.value })));
  }
  return found;
}

export async function contentsOf(db: Client, s: Selection): Promise<Omit<LockedContents, "files" | "fileBytes" | "missing">> {
  const count = async (name: string) => (await db.query(`SELECT count(*)::int AS n FROM ${quoted(name)} WHERE ${s.tables.find((t) => t.name === name)!.where}`)).rows[0].n as number;
  return { findings: await count("Finding"), evidence: await count("Evidence"), comments: await count("Comment"), notes: await count("EngagementNote"), log: await count("LogEntry"), versions: await count("FindingVersion"), reports: await count("ReportVersion") };
}

// ── Reading them out ──

const list = (columns: string[]) => columns.map(quoted).join(", ");

/** Its rows as text, always in the same order. */
export function copyOut(db: Client, table: string, columns: string[], key: string[], where: string): AsyncIterable<Buffer> {
  const order = key.map((k) => `${quoted(k)}::text COLLATE "C"`).join(", ");
  return db.query(copyTo(`COPY (SELECT ${list(columns)} FROM ${table} t WHERE ${where} ORDER BY ${order}) TO STDOUT`)) as AsyncIterable<Buffer>;
}

/** Adds up what goes by. */
export function counting() {
  const hash = createHash("sha256");
  let rows = 0;
  return {
    add(chunk: Buffer) {
      hash.update(chunk);
      rows += countRows(chunk);
    },
    end: (): TableEnd => ({ rows, sha256: hash.digest("hex") }),
  };
}

export async function digestOf(rows: AsyncIterable<Buffer>): Promise<TableEnd> {
  const c = counting();
  for await (const chunk of rows) c.add(chunk);
  return c.end();
}

// ── Putting them back ──

async function dropReferences(db: Client, schema: string): Promise<void> {
  const { rows } = await db.query<{ t: string; name: string }>(`SELECT c.conrelid::regclass::text AS t, c.conname AS name FROM pg_constraint c JOIN pg_class r ON r.oid = c.conrelid WHERE c.contype = 'f' AND r.relnamespace = $1::regnamespace`, [quoted(schema)]);
  for (const r of rows) await db.query(`ALTER TABLE ${r.t} DROP CONSTRAINT ${quoted(r.name)}`);
}

/** The migrations of this version, and their SQL. Tests bring their own. */
export interface Known {
  names: string[];
  sql: (name: string) => string;
}

/** The tables of a file, in a schema of their own: as they were when it was written, and then brought up to date. */
export class Scratch {
  readonly schema = "flawtrail_unlock";
  private newer: string[] = [];
  constructor(
    private readonly db: Client,
    private readonly known: Known = { names: migrations(), sql: migrationSql },
  ) {}

  /** Makes the tables of that time. The connection works in here until `back`. */
  async make(then: string[]): Promise<void> {
    if (then.some((m) => !this.known.names.includes(m))) throw new LockError("This was locked by a newer version of Flawtrail. Update Flawtrail first.");
    // The migrations it had are the first ones of ours: they only ever run in their order.
    this.newer = this.known.names.filter((m) => !then.includes(m));
    await this.db.query(`DROP SCHEMA IF EXISTS ${quoted(this.schema)} CASCADE; CREATE SCHEMA ${quoted(this.schema)}; SET LOCAL search_path TO ${quoted(this.schema)}`);
    for (const m of then) await this.db.query(this.known.sql(m));
    // People, systems and themes aren't in the file, so nothing here can point at them.
    await dropReferences(this.db, this.schema);
  }

  async fill(table: string, columns: string[], rows: AsyncIterable<Buffer>): Promise<number> {
    // A migration can add rows of its own.
    await this.db.query(`TRUNCATE ${quoted(table)}`);
    const into = this.db.query(copyFrom(`COPY ${quoted(table)} (${list(columns)}) FROM STDIN`));
    await pipeline(Readable.from(rows, { objectMode: false }), into);
    return into.rowCount ?? 0;
  }

  /** Brings what was filled in to the version of today. */
  async update(): Promise<void> {
    for (const m of this.newer) {
      const sql = this.known
        .sql(m)
        // What it would point at isn't here, and what it did point at with neither.
        .replace(/(ADD CONSTRAINT "[^"]+" FOREIGN KEY [^;,]+?)(?=[;,]\s*(?:$|\n))/g, "$1 NOT VALID")
        .replace(/DROP CONSTRAINT (?!IF EXISTS)("[^"]+_fkey")/g, "DROP CONSTRAINT IF EXISTS $1");
      await this.db.query(sql);
      await dropReferences(this.db, this.schema);
    }
  }
  get isOlder(): boolean {
    return this.newer.length > 0;
  }

  /** To the real tables. */
  async back(schema: string): Promise<void> {
    await this.db.query(`SET LOCAL search_path TO ${quoted(schema)}`);
  }
  async drop(): Promise<void> {
    await this.db.query(`DROP SCHEMA ${quoted(this.schema)} CASCADE`);
  }
}

export interface PutBack {
  rows: number;
  /** Rows without what they can't be without: who fixes it was deleted since, a plugin was removed. */
  leftOut: number;
  /** Rows by somebody whose account is gone, now in the name of whoever unlocked. */
  standIn: number;
  /** Tables that aren't exactly as they were, or can hold rows that aren't from the file. */
  touched: Set<string>;
}

/** From the scratch schema into the real tables. Whoever calls has made the engagement open again. */
export async function putBack(db: Client, scratch: string, shape: Shape, engagementId: string, by: string | null): Promise<PutBack> {
  const at = (schema: string, table: string) => `${quoted(schema)}.${quoted(table)}`;
  const result: PutBack = { rows: 0, leftOut: 0, standIn: 0, touched: new Set(["Asset", "PluginStore", "Email"]) };
  const files = inFile.filter((t) => shape.columns.has(t.name));

  // A reporter can have sent the same thing again meanwhile. Then that one is known by its mark now.
  const again = await db.query(`UPDATE ${at(scratch, "InboxItem")} s SET fingerprint = NULL WHERE EXISTS (SELECT 1 FROM ${at(shape.schema, "InboxItem")} r WHERE r."reporterId" = s."reporterId" AND r.fingerprint = s.fingerprint)`);
  if (again.rowCount) result.touched.add("InboxItem");
  // Nobody wants an email now about what was new then.
  await db.query(`UPDATE ${at(scratch, "Email")} SET status = 'skipped' WHERE status IN ('queued', 'sending')`);

  for (const t of files) {
    const from = at(scratch, t.name);
    const to = at(shape.schema, t.name);
    // What was deleted while this was away.
    for (const r of shape.references.filter((x) => x.table === t.name)) {
      const self = r.to === t.name ? ` AND NOT EXISTS (SELECT 1 FROM ${from} o WHERE o.${quoted(r.toColumn)} = s.${quoted(r.column)})` : "";
      const missing = `s.${quoted(r.column)} IS NOT NULL AND NOT EXISTS (SELECT 1 FROM ${at(shape.schema, r.to)} p WHERE p.${quoted(r.toColumn)} = s.${quoted(r.column)})${self}`;
      const how = r.nullable ? "empty" : t.fate === "file" && t.without === "leave out" ? "leftOut" : r.to === "User" && by ? "standIn" : null;
      if (how) {
        const sql = how === "leftOut" ? `DELETE FROM ${from} s WHERE ${missing}` : `UPDATE ${from} s SET ${quoted(r.column)} = $1 WHERE ${missing}`;
        const n = (await db.query(sql, how === "leftOut" ? [] : [how === "standIn" ? by : null])).rowCount ?? 0;
        if (n) result.touched.add(t.name);
        if (how !== "empty") result[how] += n;
      } else if ((await db.query(`SELECT 1 FROM ${from} s WHERE ${missing} LIMIT 1`)).rowCount) throw new LockError(`Something this engagement needs was deleted (${r.table}, ${r.column}).`);
    }
    if (t.fate === "cut") {
      const set = Object.keys(t.empty).map((c) => `${quoted(c)} = s.${quoted(c)}`);
      const own = t.name === "ActivityEvent" ? ` AND r.action NOT IN (${OWN_ACTIONS.map((a) => escapeLiteral(a)).join(", ")})` : "";
      result.rows += (await db.query(`UPDATE ${to} r SET ${set.join(", ")} FROM ${from} s WHERE r.id = s.id${own}`)).rowCount ?? 0;
      continue;
    }
    const columns = list(shape.columns.get(t.name)!.map((c) => c.name));
    // The original of a copy can still be there, and a plugin can have stored the same again. Anything else that is in the way stops this.
    const there = ["Asset", "PluginStore", "Email"].includes(t.name) ? " ON CONFLICT DO NOTHING" : "";
    const wanted = (await db.query(`SELECT count(*)::int AS n FROM ${from}`)).rows[0].n as number;
    const put = (await db.query(`INSERT INTO ${to} (${columns}) SELECT ${columns} FROM ${from}${there}`)).rowCount ?? 0;
    if (put !== wanted && !there) throw new LockError(`Only ${put} of ${wanted} rows were restored for ${t.name}.`);
    result.rows += put;
  }
  if (!(await db.query(`SELECT 1 FROM ${at(scratch, "Engagement")} WHERE id = $1`, [engagementId])).rowCount) throw new LockError("This file is from another engagement.");
  return result;
}

/** Rows that stayed point at what is back again, unless they point at something else by now. */
export async function pointBack(db: Client, shape: Shape, pointers: Pointer[]): Promise<void> {
  for (const p of pointers) {
    const r = shape.references.find((x) => x.table === p.table && x.column === p.column);
    const keys = shape.keys.get(p.table) ?? [];
    if (!r || !keys.length || keys.some((k) => p.key[k] === undefined)) continue;
    const where = keys.map((k, i) => `${quoted(k)}::text = $${i + 2}`).join(" AND ");
    await db.query(`UPDATE ${quoted(p.table)} SET ${quoted(p.column)} = $1 WHERE ${where} AND ${quoted(p.column)} IS NULL AND EXISTS (SELECT 1 FROM ${quoted(r.to)} WHERE ${quoted(r.toColumn)} = $1)`, [p.value, ...keys.map((k) => p.key[k]!)]);
  }
}
