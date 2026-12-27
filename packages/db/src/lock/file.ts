import { createHash } from "node:crypto";
import { Readable, pipeline, type Transform } from "node:stream";
import { createGunzip, createGzip } from "node:zlib";
import type { LockedContents } from "@flawtrail/core";
import { LockError } from "./error";

// What is inside a locked file, before it is compressed and encrypted: one record after the
// other, so neither writing nor reading needs more of it in memory than a piece.
//
//   kind 1 | length 4 | that many bytes
//
//   H  about the file (Head)
//   T  a table begins (TableHead), D its rows as PostgreSQL's COPY writes them, E its end (TableEnd)
//   F  an upload begins (FileHead), D its original content, E its end (FileEnd)
//   Z  what there was in all (Tail). Nothing comes after it.

export interface Head {
  format: 1;
  /** Of Flawtrail, for people. What counts is `migrations`. */
  version: string;
  madeAt: string;
  engagement: { id: string; code: string };
  /** The version of the database the rows are from. */
  migrations: string[];
}
export interface TableHead {
  name: string;
  columns: string[];
}
export interface TableEnd {
  rows: number;
  sha256: string;
}
export interface FileHead {
  path: string;
  sha256: string;
  size: number;
}
export interface FileEnd {
  /** Its content wasn't in the storage any more when this was locked. */
  missing: boolean;
}
/** A row that stays, and what it pointed at in here. */
export interface Pointer {
  table: string;
  column: string;
  key: Record<string, string>;
  value: string;
}
export interface Tail {
  contents: LockedContents;
  tables: number;
  pointers: Pointer[];
}

export const record = (kind: string, data: Buffer | object): Buffer => {
  const body = Buffer.isBuffer(data) ? data : Buffer.from(JSON.stringify(data));
  const head = Buffer.alloc(5);
  head.write(kind, "latin1");
  head.writeUInt32BE(body.length, 1);
  return Buffer.concat([head, body]);
};

/** A buffer in pieces small enough to pass on. */
export function* inPieces(data: Buffer, size = 1024 * 1024): Generator<Buffer> {
  for (let at = 0; at < data.length; at += size) yield data.subarray(at, at + size);
}

const through = (from: AsyncIterable<Buffer>, by: Transform): AsyncIterable<Buffer> => {
  // What goes wrong on either side comes out of the loop that reads it.
  pipeline(Readable.from(from, { objectMode: false }), by, () => undefined);
  return by as AsyncIterable<Buffer>;
};
export const packed = (from: AsyncIterable<Buffer>): AsyncIterable<Buffer> => through(from, createGzip());
export const unpacked = (from: AsyncIterable<Buffer>): AsyncIterable<Buffer> => through(from, createGunzip());

const broken = (cause?: unknown) => new LockError("What is in the locked file isn't as it was written.", false, { cause });

export interface Reading {
  head(head: Head): Promise<void> | void;
  /** Has to read all of `rows`. */
  table(table: TableHead, rows: AsyncIterable<Buffer>): Promise<void>;
  file(file: FileHead, content: Buffer): Promise<void>;
  /** Only the tables: stop where the first upload begins. Whatever comes after wasn't looked at. */
  tablesOnly?: boolean;
}

/** Goes through what is in a file, and checks every count and every hash in it. */
export async function readRecords(from: AsyncIterable<Buffer>, use: Reading): Promise<Tail | null> {
  const chunks = from[Symbol.asyncIterator]();
  let waiting: Buffer = Buffer.alloc(0);
  async function bytes(n: number): Promise<Buffer | null> {
    const parts = [waiting];
    let there = waiting.length;
    while (there < n) {
      const next = await chunks.next();
      if (next.done) {
        if (!there) return null;
        throw broken();
      }
      parts.push(next.value);
      there += next.value.length;
    }
    const all = parts.length === 1 ? waiting : Buffer.concat(parts);
    waiting = all.subarray(n);
    return all.subarray(0, n);
  }
  async function next(): Promise<{ kind: string; data: Buffer } | null> {
    const head = await bytes(5);
    if (!head) return null;
    const length = head.readUInt32BE(1);
    if (length > 64 * 1024 * 1024) throw broken();
    return { kind: head.toString("latin1", 0, 1), data: length ? ((await bytes(length)) ?? fail()) : Buffer.alloc(0) };
  }
  const fail = (): never => {
    throw broken();
  };
  const json = <T>(data: Buffer) => JSON.parse(data.toString("utf8")) as T;

  try {
    const first = await next();
    if (first?.kind !== "H") throw broken();
    const head = json<Head>(first.data);
    if (head.format !== 1) throw new LockError("A newer version of Flawtrail locked this. Update this one first.");
    await use.head(head);
    let tables = 0;
    for (;;) {
      const r = await next();
      if (!r) throw broken();
      if (r.kind === "Z") {
        const tail = json<Tail>(r.data);
        if (tail.tables !== tables || (await next())) throw broken();
        return tail;
      }
      if (r.kind === "T") {
        let end = null as TableEnd | null;
        const hash = createHash("sha256");
        async function* rows(): AsyncGenerator<Buffer> {
          for (;;) {
            const d = await next();
            if (d?.kind === "D") {
              hash.update(d.data);
              yield d.data;
            } else if (d?.kind === "E") {
              end = json<TableEnd>(d.data);
              if (hash.digest("hex") !== end.sha256) throw broken();
              return;
            } else throw broken();
          }
        }
        await use.table(json<TableHead>(r.data), rows());
        if (!end) throw broken();
        tables++;
      } else if (r.kind === "F") {
        if (use.tablesOnly) return null;
        const file = json<FileHead>(r.data);
        const parts: Buffer[] = [];
        let d = await next();
        for (; d?.kind === "D"; d = await next()) parts.push(d.data);
        if (d?.kind !== "E") throw broken();
        if (json<FileEnd>(d.data).missing) {
          if (parts.length) throw broken();
          continue;
        }
        const content = Buffer.concat(parts);
        if (content.length !== file.size || createHash("sha256").update(content).digest("hex") !== file.sha256) throw broken();
        await use.file(file, content);
      } else throw broken();
    }
  } catch (e) {
    // What the decompression says about something that was cut short.
    throw typeof (e as { errno?: unknown }).errno === "number" && String((e as { code?: unknown }).code).startsWith("Z_") ? broken(e) : e;
  } finally {
    await chunks.return?.();
  }
}
