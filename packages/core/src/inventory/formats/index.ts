import { INVENTORY_LIMITS, portRanges, type AssetList } from "../report";
import { Together } from "./build";
import { csvReader } from "./csv";
import { detectFormat } from "./detect";
import { nmapReader } from "./nmap";
import { flawtrailReader, listReader } from "./own";
import { either, jsonReader, masscanReader, naabuReader, zmapRow } from "./ports";
import { burpReader, httpxReader, nessusReader, nucleiReader, sarifReader, zapReader } from "./sites";
import { FILE_LIMITS, FileError, Found, type FileRead, type InventoryFormat, type ReadOptions, type Reader } from "./types";

export { PackedAssets, type Squeeze } from "./packed";
export { FILE_LIMITS, FORMAT_META, FileError, INVENTORY_FORMATS, isInventoryFormat, type FileNote, type FileProblem, type FileRead, type InventoryFormat, type NoteKind, type ReadOptions } from "./types";

const READERS: Record<InventoryFormat, (found: Found, o: ReadOptions) => Reader> = {
  nmap: nmapReader,
  masscan: masscanReader,
  naabu: naabuReader,
  zmap: (found, o) => {
    const all = new Together(found, o);
    return either({ json: () => jsonReader(found, [], (row) => zmapRow(found, all, row), { end: () => all.done() }), text: () => csvReader(found, o, true) });
  },
  httpx: httpxReader,
  flawtrail: flawtrailReader,
  csv: (found, o) => csvReader(found, o),
  list: listReader,
  nessus: nessusReader,
  burp: burpReader,
  nuclei: nucleiReader,
  zap: zapReader,
  sarif: sarifReader,
};

/** How much is looked at to tell what it is. */
const HEAD = 64 * 1024;

/**
 * Reads a file as it comes in and gives what it says about assets. It is never in memory more than once, and only what
 * is in one host, line or object of it at a time. Throws FileError with the reason when it can't be read at all.
 * `into`: where the assets go, for one that can be large.
 */
export async function readInventoryFile<List extends AssetList = unknown[]>(bytes: AsyncIterable<Uint8Array> | Iterable<Uint8Array>, o: ReadOptions & { into?: List & { push(asset: unknown): unknown } } = {}): Promise<FileRead<List>> {
  if (o.scanned && !portRanges(o.scanned)) throw new FileError("badPorts");
  const found = new Found(Math.min(o.most ?? INVENTORY_LIMITS.fileAssets, INVENTORY_LIMITS.fileAssets), o.into);
  let { format } = o;
  /** What was wrong with how it begins, when somebody says that it is this format all the same. */
  let doubt: FileError | undefined;
  let reader: Reader | undefined;
  let head = "";
  let size = 0;
  const begin = () => {
    try {
      const seen = detectFormat(head);
      format ??= seen;
      if (seen !== format) doubt = new FileError("notThis");
    } catch (e) {
      // A list or a table with something strange at the beginning is still one when somebody says so. Zip files never are.
      if (!format || !(e instanceof FileError) || ["empty", "packed", "newer"].includes(e.why)) throw e;
      doubt = e;
    }
    reader = READERS[format](found, o);
    reader.feed(head);
    head = "";
  };
  const decoder = new Decoder();
  for await (const piece of bytes) {
    size += piece.length;
    if (size > FILE_LIMITS.bytes) throw new FileError("tooLarge", { mb: FILE_LIMITS.bytes / 1024 / 1024 });
    // One very long piece would be there as bytes and as text at the same time.
    for (let at = 0; at < piece.length && !found.full; at += HEAD * 4) {
      const text = decoder.read(piece.subarray(at, at + HEAD * 4));
      if (reader) reader.feed(text);
      else if ((head += text).length >= HEAD) begin();
    }
    if (found.full) break;
  }
  if (!found.full) {
    head += decoder.rest();
    if (!reader) begin();
    else if (head) reader.feed(head);
  }
  reader!.end();
  // That it ends too early is our own doing then.
  if (found.full) found.notes.delete("cutOff");
  if (found.full && !o.most) found.note("tooMany", 1, String(INVENTORY_LIMITS.fileAssets));
  if (!found.assets.length) {
    if (doubt) throw doubt;
    found.note("noHosts");
  }
  return { format: format!, assets: found.assets as AssetList as List, more: found.full, ...found.about, notes: [...found.notes.values()] };
}

/** The text of a file: UTF-8, UTF-16 as PowerShell writes it, or the Windows-1252 of Excel. */
class Decoder {
  private decoder: TextDecoder | undefined;
  read(bytes: Uint8Array): string {
    this.decoder ??= new TextDecoder(encodingOf(bytes));
    return this.decoder.decode(bytes, { stream: true });
  }
  rest(): string {
    return this.decoder?.decode() ?? "";
  }
}
function encodingOf(start: Uint8Array): string {
  if (start[0] === 0xff && start[1] === 0xfe) return "utf-16le";
  if (start[0] === 0xfe && start[1] === 0xff) return "utf-16be";
  // Without its mark: every other byte of ordinary letters is zero.
  const some = start.subarray(0, 400);
  const zeros = [0, 1].map((odd) => some.filter((b, i) => !b && i % 2 === odd).length);
  if (zeros[1]! > some.length / 4 && !zeros[0]) return "utf-16le";
  if (zeros[0]! > some.length / 4 && !zeros[1]) return "utf-16be";
  const text = new TextDecoder("utf-8").decode(start, { stream: true });
  if (/^\s*[<{[]/.test(text)) return "utf-8";
  const broken = text.split("\uFFFD").length - 1;
  return broken > [...text].filter((c) => c > "\x7f" && c !== "\uFFFD").length ? "windows-1252" : "utf-8";
}
