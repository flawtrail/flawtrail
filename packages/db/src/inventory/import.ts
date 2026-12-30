import { createHash, X509Certificate } from "node:crypto";
import { createGunzip, deflateRawSync, inflateRawSync } from "node:zlib";
import { instantOf, noCounts, type AssetList, type CertificateReport, type IntakeCounts, type IntakeResult } from "@flawtrail/core/inventory";
import { FILE_LIMITS, FileError, PackedAssets, readInventoryFile, type FileNote, type FileProblem, type FileRead, type InventoryFormat, type ReadOptions, type Squeeze } from "@flawtrail/core/inventory/formats";
import { and } from "@prisma/orm-postgres/orm-client";
import type { Db, Row } from "../client";
import { json } from "../query";
import { sql } from "../sql";
import { readAssetFile, removeUnneededFile } from "../storage";
import { InventoryError, takeIn, type Would } from "./intake";
import { assetFields, withRules, type Source } from "./policy";
import { failRun, finishRun } from "./runs";

// A file with assets in it, from the bytes somebody uploaded to what became of them. The web app does the small ones
// while somebody waits, and the worker the large ones (IMPORT_JOB). The file itself is kept encrypted until then, and
// goes as soon as it was read or couldn't be.

/** More assets than this are read by the worker: a request would take too long. */
export const IMPORT_AT_ONCE = 2000;
export const IMPORT_JOB = "inventory-import";
/** What a preview shows: those that need somebody first, then the others as they are in the file. */
const ROWS = 200;
const PROBLEM_ROWS = 100;
/** What is said about one of them. */
const LINES = 20;
const DAY_MS = 86_400_000;
const STOPPED = "It stopped halfway. What was already read stays. Import the file again to go on.";

/** Quick rather than small: a worker has 1 GB for everything. */
const squeeze: Squeeze = { pack: (block) => deflateRawSync(block, { level: 1 }), unpack: (packed) => inflateRawSync(packed) };

/** The parts of a file, unpacked when it was packed with gzip. The browser does that to get a large one through quickly. */
async function* parts(file: Buffer): AsyncGenerator<Uint8Array> {
  if (file[0] !== 0x1f || file[1] !== 0x8b) return yield file;
  const gunzip = createGunzip();
  gunzip.end(file);
  try {
    yield* gunzip as AsyncIterable<Uint8Array>;
  } catch (e) {
    if (e instanceof FileError) throw e;
    throw new FileError("broken");
  } finally {
    gunzip.destroy();
  }
}

/** The same content is the same file, however it was packed. */
export async function contentHash(file: Buffer): Promise<string> {
  const hash = createHash("sha256");
  let size = 0;
  for await (const part of parts(file)) {
    size += part.length;
    if (size > FILE_LIMITS.bytes) throw new FileError("tooLarge", { mb: FILE_LIMITS.bytes / 1024 / 1024 });
    hash.update(part);
  }
  return hash.digest("hex");
}

/** What a certificate says about itself. Null for bytes that aren't one. */
export function readCertificate(der: Uint8Array): CertificateReport | null {
  try {
    const c = new X509Certificate(der);
    const line = (s: string) => s.split("\n").reverse().join(", ").slice(0, 1000);
    const names = (c.subjectAltName ?? "").split(", ").flatMap((n) => (n.startsWith("DNS:") ? n.slice(4, 257) : []));
    return {
      sha256: c.fingerprint256.replaceAll(":", "").toLowerCase(),
      subject: line(c.subject ?? ""),
      issuer: line(c.issuer ?? ""),
      ...(names.length && { names: names.slice(0, 500) }),
      serial: c.serialNumber.slice(0, 200),
      notBefore: new Date(c.validFrom).toISOString(),
      notAfter: new Date(c.validTo).toISOString(),
    };
  } catch {
    return null;
  }
}

export async function readUpload<List extends AssetList = unknown[]>(db: Db, file: Buffer, o: Pick<ReadOptions, "format" | "scanned" | "most"> & { into?: List & { push(asset: unknown): unknown } }): Promise<FileRead<List>> {
  const fields = (await assetFields(db)).map(({ key, label }) => ({ key, label }));
  return readInventoryFile(parts(file), { ...o, fields, certificate: readCertificate });
}

/** One line of what an import did or would do. */
export interface ImportRow {
  what: string;
  type: string;
  assetId?: string;
  result: IntakeResult["result"];
  why: string[];
  /** It was wrong in itself. */
  unread?: true;
  /** Only in a preview. `more`: ports and changes that aren't listed. */
  would?: Pick<Would, "values" | "services" | "exposures" | "history"> & { more: number };
}
export interface ImportOutcome {
  /** Whose words these are in the page: a sentence for each problem of a file, or one that says it itself. */
  problem?: { file: FileProblem; values: Record<string, string | number> } | { text: string };
  counts: IntakeCounts;
  /** How many were refused because of what they are, whatever is in the inventory. */
  unread: number;
  total: number;
  notes: FileNote[];
  rows: ImportRow[];
}

export interface ImportTask {
  source: Source;
  customerId: string | null;
  network?: string;
  byId: string | null;
  /** For what doesn't say when it was seen: when the file was made. */
  seenAt?: string;
  /** New assets wait for somebody, whatever its source may do otherwise. */
  review?: boolean;
  origin?: { engagementId?: string };
}

const nothing = (): Pick<ImportOutcome, "counts" | "unread" | "total" | "notes" | "rows"> => ({ counts: noCounts(), unread: 0, total: 0, notes: [], rows: [] });

/** Takes in what was read, or says what that would do. */
export async function takeInFile(db: Db, read: Pick<FileRead<AssetList>, "assets" | "network" | "run" | "notes">, t: ImportTask, o: { run?: Row<"InventoryRun">; onProgress?: (done: number, counts: IntakeCounts) => Promise<void> | void } = {}): Promise<ImportOutcome> {
  const seen = [read.run?.finishedAt, t.seenAt].filter((s) => s !== undefined).map(instantOf).find((d) => d.getTime() <= Date.now());
  const network = t.network ?? read.network;
  const source = t.review && t.source.may.creates === "auto" ? { ...t.source, may: { ...t.source.may, creates: "review" as const } } : t.source;
  const delivery = { source, customerId: t.customerId, byId: t.byId, assets: read.assets, ...(network && { network }), ...(seen && { observedAt: seen }), ...(t.origin && { origin: t.origin }) };
  const { counts, results } = o.run ? await finishRun(db, o.run, delivery) : await takeIn(db, { ...delivery, preview: true, onProgress: o.onProgress });
  const first = results.filter((r) => r.why.length).slice(0, PROBLEM_ROWS);
  const shown = [...first, ...results.filter((r) => !first.includes(r)).slice(0, ROWS - first.length)];
  const type = (r: IntakeResult) => String((read.assets.at(r.at) as { type?: unknown } | null)?.type ?? "");
  // What would change is only worked out for those that are shown.
  const would = o.run ? [] : (await takeIn(db, { ...delivery, assets: shown.map((r) => read.assets.at(r.at)), preview: true, explain: true })).would;
  const about = new Map(would.map(({ asset, values, exposures, services, history }) => {
    // One address can have 65,535 of them, and this is kept in the job.
    const listed = { values, exposures: exposures.slice(0, LINES), services: services.slice(0, LINES), history: history.slice(0, LINES) };
    return [`${asset.type} ${asset.key}`, { ...listed, more: (asset.id ? history : services).length - (asset.id ? listed.history : listed.services).length }];
  }));
  return {
    counts,
    unread: results.filter((r) => r.unread).length,
    total: results.length,
    notes: read.notes,
    rows: shown.map((r) => {
      const w = about.get(`${type(r)} ${r.what}`);
      return { what: r.what, type: type(r), ...(r.assetId && { assetId: r.assetId }), result: r.result, why: r.why, ...(r.unread && { unread: r.unread }), ...(w && { would: w }) };
    }),
  };
}

// ── The worker's part ──

/** What stands in the job. */
export interface ImportJob {
  /** The uploaded file: an Asset of the kind "scan". */
  fileId: string;
  /** It was only made for this job, so nobody needs it after a preview either. */
  made?: boolean;
  sourceId: string;
  customerId: string | null;
  network?: string;
  format: InventoryFormat;
  fileName: string;
  scanned?: string;
  seenAt?: string;
  review?: boolean;
  engagementId?: string;
  /** Who imports it, when that isn't whoever started the job: nobody, for an agent that is its own source. */
  byId?: string | null;
  /** The API key or connection it came with. That has to work still when its turn comes. */
  tokenId?: string;
  /** Its row under Sources. Without one it is a preview. */
  runId?: string;
}
/** While it runs, in Job.result. An import also says it in its run. */
export interface ImportProgress {
  done: number;
  total: number;
}

/** `mayStill`: whether the program that sent the file may still add to that inventory. Only the web app knows, so without it none may. */
export async function runImportJob(db: Db, job: Row<"Job">, mayStill: () => Promise<boolean> = async () => false): Promise<ImportOutcome> {
  const p = job.payload as unknown as ImportJob;
  const last = job.attempts >= job.maxAttempts;
  try {
    const outcome = await importFile(db, job, p, mayStill);
    // After a preview somebody imports the same file, or tries another format.
    if (p.runId || p.made) await removeScanFile(db, p.fileId);
    return outcome;
  } catch (e) {
    if (last) {
      if (p.runId) await failRun(db, { id: p.runId }, p.sourceId, STOPPED);
      if (p.runId || p.made) await removeScanFile(db, p.fileId);
    }
    throw e;
  }
}

async function importFile(db: Db, job: Row<"Job">, p: ImportJob, mayStill: () => Promise<boolean>): Promise<ImportOutcome> {
  const [file, source, run] = await Promise.all([
    db.Asset.where({ id: p.fileId, kind: "scan" }).select("path").first(),
    db.InventorySource.where({ id: p.sourceId }).first(),
    p.runId ? db.InventoryRun.where({ id: p.runId }).first() : null,
  ]);
  const stop = async (problem: ImportOutcome["problem"], said: string) => {
    if (p.runId) await failRun(db, { id: p.runId }, p.sourceId, said);
    return { ...nothing(), problem };
  };
  const text = (said: string) => stop({ text: said }, said);
  if (!source || (p.runId && !run)) return text("What it was for isn't there any more.");
  // Its worker stopped right after the last part.
  if (run?.state === "done") return { ...nothing(), counts: { ...noCounts(), ...(run.counts as object) }, total: run.total };
  if (!file) return text("The file isn't there any more. Choose it again.");
  if (p.tokenId && !(await mayStill())) return text("The API key or app it came with may no longer add to this inventory. Nothing was read.");
  let read: FileRead<AssetList>;
  try {
    read = await readUpload(db, await readAssetFile(file.path), { format: p.format, scanned: p.scanned, into: new PackedAssets(squeeze) });
  } catch (e) {
    if (e instanceof FileError) return stop({ file: e.why, values: e.values }, "The file can't be read.");
    throw e;
  }
  const total = read.assets.length;
  if (run) await db.InventoryRun.where({ id: run.id }).updateFirst({ state: "running", total, done: 0, error: "", progressAt: new Date() });
  let told = 0;
  const onProgress = async (done: number) => {
    if (Date.now() - told < 1000) return;
    told = Date.now();
    await db.Job.where({ id: job.id }).updateFirst({ result: json({ done, total } satisfies ImportProgress) });
  };
  try {
    return await takeInFile(db, read, { ...p, source: withRules(source), byId: p.byId === undefined ? job.createdById : p.byId, ...(p.engagementId && { origin: { engagementId: p.engagementId } }) }, { ...(run && { run: { ...run, state: "running", total } }), onProgress });
  } catch (e) {
    // It says itself what is wrong, and that is so the second time too.
    if (e instanceof InventoryError) return { ...nothing(), problem: { text: e.message } };
    throw e;
  }
}

/** The file goes, and so does what was seen from it before anything was imported. */
export async function removeScanFile(db: Db, id: string): Promise<void> {
  await db.transaction(
    async (tx) => {
      const file = await tx.Asset.where({ id, kind: "scan" }).select("path").first();
      if (!file) return;
      await tx.Asset.where({ id }).deleteAndCount();
      await removeUnneededFile(tx, file.path);
    },
    { timeout: 60_000 },
  );
}

/** Files that nobody imported after all, and what a worker that died left behind. */
export async function tidyScanFiles(db: Db, now = new Date()): Promise<void> {
  const waits = await db.Job.where((j) => and(j.type.eq(IMPORT_JOB), j.status.in(["queued", "running"]))).select("payload").all();
  const needed = new Set(waits.map((j) => (j.payload as unknown as ImportJob).fileId));
  const old = await db.Asset.where((a) => and(a.kind.eq("scan"), a.createdAt.lt(new Date(now.getTime() - DAY_MS)))).select("id").limit(100).all();
  for (const { id } of old) if (!needed.has(id)) await removeScanFile(db, id);
  // Its worker stopped twice, so nobody was left to say that it failed.
  const lost = await db.rows(
    sql`SELECT r.id, r."sourceId" FROM "InventoryRun" r JOIN "Job" j ON j.type = ${IMPORT_JOB} AND j.payload->>'runId' = r.id WHERE r.state IN ('queued', 'running') AND j.status = 'failed'`,
    { id: "text", sourceId: "text" },
  );
  for (const r of lost) await failRun(db, r, r.sourceId, STOPPED);
  await db.Job.where((j) => and(j.type.eq(IMPORT_JOB), j.status.in(["done", "failed"]), j.finishedAt.lt(new Date(now.getTime() - DAY_MS)))).deleteAndCount();
}

/** Whether a file has more assets than somebody should wait for. */
export const isLarge = (read: Pick<FileRead<AssetList>, "more" | "assets">): boolean => read.more || read.assets.length > IMPORT_AT_ONCE;
