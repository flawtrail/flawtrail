// The archives people choose, opened here in the browser: ZIP, and tar with or
// without gzip. What is in one can be anything, so nothing is unpacked beyond
// what its own list says or beyond these limits, and its names are only ever
// compared, never used as a place to write to.

import { JUNK, cleanPath, isZip, openZip } from "@flawtrail/core/unzip";

export interface FoundFile {
  /** Where it was in the folder or archive, with forward slashes. */
  path: string;
  file: File;
}

/** Unpacked, for everything that is chosen at once. */
const TOTAL_MAX = 1024 * 1024 * 1024;
export const FILES_MAX = 5000;
/** One file. More than any export has, and little enough to hold in memory. */
const FILE_MAX = 100 * 1024 * 1024;

export interface Budget {
  bytes: number;
  files: number;
  /** Files that were passed over for their size. */
  tooLarge: string[];
}
export const newBudget = (): Budget => ({ bytes: TOTAL_MAX, files: FILES_MAX, tooLarge: [] });

/** What Flawtrail keeps, by ending. */
export const TYPES: Record<string, string> = { png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif", webp: "image/webp", pdf: "application/pdf" };
export const MARKDOWN = /\.(?:md|markdown|mdown)$/i;

export const ending = (path: string) => /\.([a-z0-9]{1,10})$/i.exec(path)?.[1]?.toLowerCase() ?? "";
/** The rest isn't unpacked. Pictures in a SysReptor export can have any name. */
const wanted = (path: string) => MARKDOWN.test(path) || /\.(?:zip|tar|gz|tgz|json|csv|txt|log)$/i.test(path) || ending(path) in TYPES || /-(?:images|assets)\/[^/]+$/.test(path);
const toFile = (bytes: BlobPart, path: string) => new File([bytes], path.split("/").pop()!, { type: TYPES[ending(path)] ?? "" });

const damaged = (name: string) => new Error(`${name} is damaged or cut off. Export or download it again.`);
const spend = (budget: Budget, bytes: number, name: string) => {
  budget.bytes -= bytes;
  if (budget.bytes < 0) throw new Error(`${name} is larger than 1 GB unpacked. Import a part of it at a time.`);
};
const countFile = (budget: Budget, name: string) => {
  if (--budget.files < 0) throw new Error(`${name} has more than ${FILES_MAX} files. Choose the folder with the findings instead.`);
};

/**
 * What a file is, by how it starts. Its name only matters for what looks the
 * same: a Word file is a ZIP too.
 */
export async function kindOf({ path, file }: FoundFile): Promise<"zip" | "gzip" | "tar" | "json" | "csv" | "text"> {
  const start = new Uint8Array(await file.slice(0, 512).arrayBuffer());
  if (start[0] === 0x1f && start[1] === 0x8b) return "gzip";
  if (/\.zip$/i.test(path) || (isZip(start) && !/\.(?:docx|xlsx|pptx|od[tsp]|jar|apk|epub)$/i.test(path))) return "zip";
  if (start.length === 512 && readHeader(start)) return "tar";
  const text = new TextDecoder(start[0] === 0xff && start[1] === 0xfe ? "utf-16le" : "utf-8").decode(start);
  if (/^[\uFEFF\s]*[{[]/.test(text)) return "json";
  return /\.csv$/i.test(path) || (/\bseverity\b.{0,3}[,;\t]/i.test(text) && /\btitle\b.{0,3}[,;\t]/i.test(text)) ? "csv" : "text";
}

// ── ZIP ──

/** The files in a ZIP. */
export async function unzip(zip: Blob, name: string, budget = newBudget()): Promise<FoundFile[]> {
  const out: FoundFile[] = [];
  for (const entry of await openZip(zip, name)) {
    if (!wanted(entry.path)) continue;
    if (entry.locked) throw new Error(`${name} has a password. Unpack it and choose the folder instead.`);
    countFile(budget, name);
    spend(budget, entry.size, name);
    if (entry.size > FILE_MAX) budget.tooLarge.push(entry.path);
    else out.push({ path: entry.path, file: toFile(await entry.read(), entry.path) });
  }
  return out;
}

// ── tar ──

const BLOCK = 512;
/** A name longer than a header holds comes in an entry of its own. */
const NAME_MAX = 64 * 1024;

/** One header: a file's name, size and type. Null when the block is something else, by its checksum. */
function readHeader(block: Uint8Array): { path: string; size: number; type: string } | null {
  const text = (at: number, length: number) => {
    const bytes = block.subarray(at, at + length);
    const end = bytes.indexOf(0);
    return new TextDecoder().decode(end < 0 ? bytes : bytes.subarray(0, end));
  };
  const octal = (at: number, length: number) => {
    const s = text(at, length).trim();
    return /^[0-7]+$/.test(s) ? parseInt(s, 8) : NaN;
  };
  let sum = 0;
  for (let i = 0; i < BLOCK; i++) sum += i >= 148 && i < 156 ? 32 : block[i]!;
  if (sum !== octal(148, 8)) return null;
  // A size above 8 GB is written as a number, with the first bit set.
  const size = block[124]! & 0x80 ? Infinity : octal(124, 12);
  if (Number.isNaN(size)) return null;
  const prefix = text(257, 5) === "ustar" ? text(345, 155) : "";
  return { path: `${prefix ? `${prefix}/` : ""}${text(0, 100)}`, size, type: String.fromCharCode(block[156]!) };
}

/** "27 path=blåbær.png\n", one after another. The length counts the whole line in bytes. */
function readPax(bytes: Uint8Array): Map<string, string> {
  const out = new Map<string, string>();
  for (let at = 0; at < bytes.length; ) {
    const space = bytes.indexOf(32, at);
    const length = space < 0 || space - at > 10 ? NaN : Number(new TextDecoder().decode(bytes.subarray(at, space)));
    if (!Number.isInteger(length) || length <= space - at || at + length > bytes.length) break;
    const line = new TextDecoder().decode(bytes.subarray(space + 1, at + length - 1));
    const equals = line.indexOf("=");
    if (equals > 0) out.set(line.slice(0, equals), line.slice(equals + 1));
    at += length;
  }
  return out;
}

/** The files in a tar, packed with gzip or not. It is read from front to back, so what isn't wanted is never held. */
export async function untar(tar: Blob, name: string, gzip: boolean, budget = newBudget()): Promise<FoundFile[]> {
  const stream = gzip ? tar.stream().pipeThrough(new DecompressionStream("gzip")) : tar.stream();
  const reader = stream.getReader();
  let rest = new Uint8Array(0);
  /** The next `n` bytes, or null when the file ends before them. With `keep` off they are only passed. */
  const take = async (n: number, keep = true): Promise<Uint8Array<ArrayBuffer> | null> => {
    const out = new Uint8Array(keep ? n : 0);
    for (let at = 0; at < n; ) {
      if (!rest.length) {
        const { done, value } = await reader.read().catch(() => {
          throw damaged(name);
        });
        if (done) return null;
        spend(budget, value.length, name);
        rest = value;
        continue;
      }
      const part = rest.subarray(0, n - at);
      if (keep) out.set(part, at);
      at += part.length;
      rest = rest.subarray(part.length);
    }
    return out;
  };

  const out: FoundFile[] = [];
  try {
    /** What an entry before the file said about it. */
    let said: { path?: string; size?: number } = {};
    for (let first = true; ; first = false) {
      const block = await take(BLOCK);
      // Two empty blocks end it. One, or none, is fine too: all its files were there.
      if (!block || block.every((b) => !b)) {
        if (first) throw new Error(`${name} is empty, or isn't an archive Flawtrail can open.`);
        break;
      }
      const header = readHeader(block);
      if (!header) throw first ? new Error(`${name} isn't an archive Flawtrail can open. It reads ZIP and tar files.`) : damaged(name);
      const size = said.size ?? header.size;
      const padded = Math.ceil(size / BLOCK) * BLOCK;
      if (!(padded <= budget.bytes + rest.length)) spend(budget, Infinity, name);

      // K is the long name of a link, which isn't followed.
      if (header.type === "x" || header.type === "L" || header.type === "K") {
        const about = size <= NAME_MAX ? await take(padded) : null;
        if (!about) throw damaged(name);
        const bytes = about.subarray(0, size);
        if (header.type === "L") said.path = new TextDecoder().decode(bytes).replace(/\0.*$/s, "");
        else if (header.type === "x") {
          const pax = readPax(bytes);
          const length = Number(pax.get("size") ?? NaN);
          said = { path: pax.get("path") ?? said.path, ...(Number.isSafeInteger(length) && length >= 0 ? { size: length } : {}) };
        }
        continue;
      }
      const path = cleanPath(said.path ?? header.path);
      said = {};
      countFile(budget, name);
      // Folders, links and devices have nothing in them.
      const keep = (header.type === "0" || header.type === "\0") && !!path && !path.endsWith("/") && !JUNK.test(path) && wanted(path);
      if (keep && size > FILE_MAX) budget.tooLarge.push(path);
      const data = await take(padded, keep && size <= FILE_MAX);
      if (!data) throw damaged(name);
      if (keep && size <= FILE_MAX) out.push({ path, file: toFile(data.subarray(0, size), path) });
    }
  } finally {
    // There can be more after the end. It isn't read.
    await reader.cancel().catch(() => {});
  }
  return out;
}
