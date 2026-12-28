import { ImportError } from "@flawtrail/core/imports";
import { isZip, openZip, type ZipEntry } from "@flawtrail/core/unzip";

// The files someone imports for an importer that takes a ZIP. They stay packed
// here: the plugin gets their names and reads one at a time. A file goes over in
// parts, because each step on the way needs a few copies of what it passes on.

const MB = 1024 * 1024;
export const SCAN_FILE_LIMITS = { files: 200, file: 150 * MB, total: 300 * MB } as const;
const PART = 4 * MB;
/** Bytes unpacked and handed over in one import. Reading everything twice is fine, reading in circles isn't. */
const MAX_WORK = SCAN_FILE_LIMITS.total * 4;

export interface Part {
  text: string;
  /** Where the next part starts, or null after the last one. */
  next: number | null;
}

export interface ScanFiles {
  readonly list: { name: string; size: number }[];
  /** What is in a file from this byte on. Null when there is no such file. */
  part(name: string, from?: number): Promise<Part | null>;
}

/** As UTF-8, without the mark some programs put in front. */
function utf8(bytes: Uint8Array): Uint8Array {
  const [a, b, c] = bytes;
  if ((a === 0xff && b === 0xfe) || (a === 0xfe && b === 0xff)) return Buffer.from(decodeScanText(bytes));
  return a === 0xef && b === 0xbb && c === 0xbf ? bytes.subarray(3) : bytes;
}

function partOf(bytes: Uint8Array, from: number): Part {
  let end = Math.min(from + PART, bytes.length);
  // Not in the middle of a character: those are four bytes at most.
  for (let i = 0; i < 3 && end < bytes.length && (bytes[end]! & 0xc0) === 0x80; i++) end--;
  return { text: new TextDecoder("utf-8", { ignoreBOM: true }).decode(bytes.subarray(from, end)), next: end < bytes.length ? end : null };
}

const mb = (bytes: number) => `${bytes / MB} MB`;

/** What the person chose, as a list. From a ZIP only the files with one of these endings. */
export async function scanFiles(fileName: string, data: Buffer<ArrayBuffer>, extensions: readonly string[]): Promise<ScanFiles> {
  if (!isZip(data)) return reader([{ name: fileName, size: data.length, read: async () => data }]);
  const wanted = (e: ZipEntry) => extensions.some((x) => x !== ".zip" && e.path.toLowerCase().endsWith(x));
  const entries = (await openZip(new Blob([data]), fileName).catch((e: Error) => Promise.reject(new ImportError(e.message)))).filter(wanted);
  if (!entries.length) throw new ImportError(`${fileName} has no files from this tool (${extensions.filter((x) => x !== ".zip").join(", ")}).`);
  if (entries.some((e) => e.locked)) throw new ImportError(`${fileName} has a password. Unpack it, and choose a ZIP without one.`);
  if (entries.length > SCAN_FILE_LIMITS.files) throw new ImportError(`${fileName} has more than ${SCAN_FILE_LIMITS.files} files. Split it and import the parts one by one.`);
  const large = entries.find((e) => e.size > SCAN_FILE_LIMITS.file);
  if (large) throw new ImportError(`${large.path} is larger than ${mb(SCAN_FILE_LIMITS.file)} unpacked. Export less at a time.`);
  if (entries.reduce((sum, e) => sum + e.size, 0) > SCAN_FILE_LIMITS.total) throw new ImportError(`${fileName} is larger than ${mb(SCAN_FILE_LIMITS.total)} unpacked. Split it and import the parts one by one.`);
  return reader(entries.map((e) => ({ name: e.path, size: e.size, read: () => e.read().catch((x: Error) => Promise.reject(new ImportError(x.message))) })));
}

function reader(files: { name: string; size: number; read(): Promise<Uint8Array> }[]): ScanFiles {
  const byName = new Map(files.map((f) => [f.name, f]));
  /** Only the one that is being read is unpacked. */
  let open: { name: string; bytes: Uint8Array } | null = null;
  let work = 0;
  const spend = (bytes: number) => {
    work += bytes;
    if (work > MAX_WORK) throw new ImportError("The plugin read the files too often.");
  };
  // One after the other, also when the plugin asks for all of them at once.
  let last: Promise<unknown> = Promise.resolve();
  return {
    list: [...byName.values()].map(({ name, size }) => ({ name, size })),
    part(name, from = 0) {
      const next = last.then(async () => {
        const file = byName.get(name);
        if (!file) return null;
        if (open?.name !== name) {
          open = null;
          spend(file.size);
          open = { name, bytes: utf8(await file.read()) };
        }
        const part = partOf(open.bytes, from);
        spend(part.text.length);
        return part;
      });
      last = next.catch(() => undefined);
      return next;
    },
  };
}
