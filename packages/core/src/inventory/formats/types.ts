import type { AssetList, AssetReport, CertificateReport } from "../report";

// Files that say something about assets: what scanners write, tables, lists, and our own format
// (docs/INVENTORY-FORMAT.md). A file is a stranger's: what is in it is text, and nothing in it is ever fetched or run.

export const INVENTORY_FORMATS = ["nmap", "masscan", "naabu", "zmap", "httpx", "flawtrail", "csv", "list", "nessus", "burp", "nuclei", "zap", "sarif"] as const;
export type InventoryFormat = (typeof INVENTORY_FORMATS)[number];
export const isInventoryFormat = (v: unknown): v is InventoryFormat => (INVENTORY_FORMATS as readonly unknown[]).includes(v);

interface FormatMeta {
  /** Also what its source is called. */
  label: string;
  extensions: string[];
  /** It lists open ports and doesn't say which ones were looked at. */
  asksPorts?: true;
  /** It also names sites that it only came by, such as where a page gets its fonts from. */
  strays?: true;
}
export const FORMAT_META: Record<InventoryFormat, FormatMeta> = {
  nmap: { label: "Nmap", extensions: [".xml"] },
  masscan: { label: "Masscan", extensions: [".xml", ".json", ".ndjson"], asksPorts: true },
  naabu: { label: "Naabu", extensions: [".json", ".jsonl"], asksPorts: true },
  zmap: { label: "ZMap", extensions: [".csv", ".json", ".jsonl"], asksPorts: true },
  httpx: { label: "httpx", extensions: [".json", ".jsonl"] },
  flawtrail: { label: "Flawtrail JSON", extensions: [".json", ".jsonl", ".ndjson"] },
  csv: { label: "CSV", extensions: [".csv", ".tsv", ".txt"] },
  list: { label: "Address list", extensions: [".txt", ".lst"] },
  nessus: { label: "Nessus", extensions: [".nessus", ".xml"] },
  burp: { label: "Burp Suite", extensions: [".xml"], strays: true },
  nuclei: { label: "Nuclei", extensions: [".jsonl", ".json"] },
  zap: { label: "OWASP ZAP", extensions: [".json", ".xml"], strays: true },
  sarif: { label: "SARIF", extensions: [".sarif", ".json"], strays: true },
};

export const FILE_LIMITS = {
  /** Unpacked. */
  bytes: 256 * 1024 * 1024,
  /** One host, one line or one object of it. */
  piece: 16 * 1024 * 1024,
  /** One tag with its attributes, or one cell of a table. */
  tag: 4 * 1024 * 1024,
  depth: 200,
  /** Addresses that one range in a list stands for: 10.42.1.5-10.42.1.90. A network is one asset, however large. */
  range: 65_536,
} as const;

/** Why a file can't be read. The page and the server have a sentence for each (errors.json, inventoryFile). */
export type FileProblem = "empty" | "unknown" | "otherXml" | "packed" | "nmapText" | "entities" | "broken" | "tooLarge" | "newer" | "notThis" | "noColumns" | "badPorts";
export class FileError extends Error {
  constructor(
    readonly why: FileProblem,
    readonly values: Record<string, string | number> = {},
  ) {
    super(`The file can't be read: ${why}`);
    this.name = "FileError";
  }
}

/** What somebody should know about a file that was read. The page has a sentence for each (inventory.import.notes). */
export type NoteKind = "cutOff" | "failed" | "badLines" | "dates" | "silent" | "columns" | "tooMany" | "cdn" | "noPorts" | "noHosts";
export interface FileNote {
  what: NoteKind;
  count: number;
  /** The first of them, or their names. */
  detail?: string;
}

export interface ReadOptions {
  /** Left out: found out from what is in it. */
  format?: InventoryFormat;
  /** Where the file doesn't say which TCP ports were looked at: 1-65535. */
  scanned?: string;
  /** Stop once there are more than this. */
  most?: number;
  /** Fields somebody made: a column by one of these names goes there. */
  fields?: readonly { key: string; label: string }[];
  /** Reads a certificate (DER). Without it only what the scanner says about one is known. */
  certificate?: (der: Uint8Array) => CertificateReport | null;
}

export interface FileRead<List extends AssetList = unknown[]> {
  format: InventoryFormat;
  /** As they are for the intake, which looks at each of them again. */
  assets: List;
  /** It stopped at `most`. */
  more: boolean;
  /** What a file in our own format says about itself. */
  run?: { id?: string; tool?: string; finishedAt?: string };
  customer?: string;
  network?: string;
  notes: FileNote[];
}

/** What a reader gets the file into, piece by piece. */
export interface Reader {
  feed(text: string): void;
  /** After the last piece. */
  end(): void;
}

/** Where a reader puts what it found. */
export class Found {
  readonly notes = new Map<NoteKind, FileNote>();
  about: Pick<FileRead, "run" | "customer" | "network"> = {};
  /** Nothing more fits, so there is no reason to read on. */
  full = false;
  constructor(
    readonly most: number,
    readonly assets: AssetList & { push(asset: unknown): unknown } = [],
  ) {}

  add(asset: AssetReport | unknown): void {
    if (this.assets.length < this.most) this.assets.push(asset);
    else this.full = true;
  }
  note(what: NoteKind, count = 1, detail?: string): void {
    const old = this.notes.get(what);
    if (old) old.count += count;
    else this.notes.set(what, { what, count, ...(detail && { detail: detail.slice(0, 300) }) });
  }
}
