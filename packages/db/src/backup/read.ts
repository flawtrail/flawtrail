import { Readable, pipeline } from "node:stream";
import { createGunzip, gunzipSync } from "node:zlib";
import { opened, sealedState, unseal, uploadsKeyId } from "../files/seal";
import { BackupError } from "./error";
import { CONTENTS, UPLOADS, type BackupPlace } from "./place";

// Reads a backup and leaves nothing to chance: every part is decrypted, which
// also proves that it wasn't changed, and every row is counted.

export interface Table {
  name: string;
  columns: string[];
  rows: number;
  /** Its rows, as PostgreSQL's COPY writes them. */
  bytes: number;
}

/** One row per line: PostgreSQL writes a line break inside a value as \n. */
export function countRows(chunk: Buffer): number {
  let n = 0;
  for (let i = chunk.indexOf(10); i !== -1; i = chunk.indexOf(10, i + 1)) n++;
  return n;
}

/** The file "contents" of a backup. */
export interface Contents {
  format: 1;
  madeAt: string;
  /** The version of the database it was made from. */
  migrations: string[];
  /** In the order their rows are in. */
  tables: Table[];
  parts: number;
  /** The uploads that belong to it. */
  uploads: string[];
  /** Uploads that couldn't be read when it was made. */
  missing: number;
  /** Uploads were kept in a bucket, so the ones that aren't listed are there. */
  elsewhere: boolean;
}

const damaged = (path: string, cause?: unknown) => new BackupError(`This backup is damaged: ${path} isn't there or isn't as it was written.`, { cause });

async function readPart(place: BackupPlace, path: string, file: string): Promise<Buffer> {
  const stored = await place.read(`${path}/${file}`);
  if (!stored) throw damaged(`${path}/${file}`);
  const state = sealedState(stored, "backups");
  if (state === "other-key") throw new BackupError("This backup was made with another SECRETS_KEY. Without that exact one it can't be read. Put it in .env and try again.");
  if (state === "newer") throw new BackupError("This backup was made by a newer version. Install that version or a later one first.");
  try {
    return unseal(`${path.split("/")[1]}/${file}`, stored, "backups");
  } catch (e) {
    throw damaged(`${path}/${file}`, e);
  }
}

export async function readContents(place: BackupPlace, path: string): Promise<Contents> {
  const contents = JSON.parse(gunzipSync(await readPart(place, path, CONTENTS)).toString("utf8")) as Contents;
  if (contents.format !== 1) throw new BackupError("This backup was made by a newer version. Install that version or a later one first.");
  return contents;
}

/** Hands the rows of each table to `use`, or only checks them. Throws unless everything is there that should be. */
export async function readRows(place: BackupPlace, path: string, contents: Contents, use?: (table: Table, rows: Readable) => Promise<void>): Promise<void> {
  async function* parts() {
    for (let i = 1; i <= contents.parts; i++) yield await readPart(place, path, `data.${String(i).padStart(4, "0")}`);
  }
  const unpacked = createGunzip();
  pipeline(Readable.from(parts()), unpacked, () => undefined);
  const chunks = unpacked[Symbol.asyncIterator]() as AsyncIterator<Buffer>;
  let rest: Buffer = Buffer.alloc(0);

  async function* take(t: Table) {
    let rows = 0;
    for (let left = t.bytes; left > 0; ) {
      if (!rest.length) {
        const next = await chunks.next();
        if (next.done) throw damaged(path);
        rest = next.value;
      }
      const piece = rest.subarray(0, left);
      rest = rest.subarray(piece.length);
      left -= piece.length;
      rows += countRows(piece);
      yield piece;
    }
    if (rows !== t.rows) throw damaged(path);
  }

  try {
    for (const t of contents.tables) {
      if (use) await use(t, Readable.from(take(t)));
      else for await (const _ of take(t));
    }
    if (rest.length || !(await chunks.next()).done) throw damaged(path);
  } catch (e) {
    // What the decompression says about a file that was cut short.
    throw typeof (e as { errno?: unknown }).errno === "number" && String((e as { code?: unknown }).code).startsWith("Z_") ? damaged(path, e) : e;
  } finally {
    unpacked.destroy();
  }
}

/** An upload from the backup, encrypted as it is stored, or null when it isn't there or isn't right. */
export async function readUpload(place: BackupPlace, path: string): Promise<Buffer | null> {
  const stored = await place.read(`${UPLOADS}/${uploadsKeyId()}/${path}`);
  return stored && opened(path, stored) ? stored : null;
}
