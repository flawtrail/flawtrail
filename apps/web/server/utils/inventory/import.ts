import { INVENTORY_FORMAT, OWN_INVENTORY, canonical, type IntakeCounts } from "@flawtrail/core/inventory";
import { FORMAT_META, FileError, INVENTORY_FORMATS, isInventoryFormat, type FileNote, type FileRead } from "@flawtrail/core/inventory/formats";
import { ImportError } from "@flawtrail/core/imports";
import { and, json, readAssetFile, storeAsset, type Row } from "@flawtrail/db";
import { IMPORT_AT_ONCE, IMPORT_JOB, InventoryError, contentHash, isLarge, openRun, readUpload, removeScanFile, sha, sourceFor, takeInFile, assetFields, type ImportJob, type ImportOutcome, type ImportProgress, type ImportRow, type Source } from "@flawtrail/db/inventory";
import type { H3Event } from "h3";
import type { ActivityInput } from "../activity";
import type { SessionUser } from "../auth";
import { assetImporters, detectAssets, readAssets } from "../plugins/assets";
import type { SaidError } from "../say";
import { REQUEST_MAX } from "../validate";
import { valueNames } from "./settings";

// Files into the asset inventory: from the page, from the API, and beside a scan's findings. Reading and taking in is in
// packages/db/src/inventory/import.ts, which the worker uses too. Here is who asks, which format it is, and whether it
// is done at once or by the worker.

/** As it is sent: no more than any other request. The browser packs a large one, and unpacked it can be FILE_LIMITS.bytes. */
export const UPLOAD_MAX = REQUEST_MAX;

export interface FormatChoice {
  /** "nmap", or "plugin:censys:export" */
  id: string;
  label: string;
  /** What a plugin says about the files it reads. The others have a text in the page. */
  accepts: string;
  extensions: string[];
  asksPorts: boolean;
  strays: boolean;
}
export async function importFormats(): Promise<FormatChoice[]> {
  const own = INVENTORY_FORMATS.map((id) => ({ id, label: FORMAT_META[id].label, accepts: "", extensions: FORMAT_META[id].extensions, asksPorts: !!FORMAT_META[id].asksPorts, strays: !!FORMAT_META[id].strays }));
  return [...own, ...(await assetImporters()).map((i) => ({ id: i.tool, label: i.label, accepts: i.accepts, extensions: i.extensions, asksPorts: false, strays: false }))];
}

/** The names of a customer's networks. A name says something about the assets in it, so only for those who see all of them. */
export async function networksOf(user: SessionUser, customerId: string | null): Promise<string[]> {
  return seesAllAssets(user) ? (await db.InventorySpace.where({ customerId }).orderBy((s) => s.name.asc()).select("name").all()).map((n) => n.name) : [];
}

export interface ImportRequest {
  user: SessionUser;
  customerId: string | null;
  /** The network its private addresses are in, by name. Left out: what the file says, or the only one there is. */
  network?: string;
  /** Left out: found out from what is in it. */
  format?: string;
  fileName: string;
  /** The bytes, also packed with gzip, or the id of one that was uploaded before. */
  file: Buffer | string;
  /** Which TCP ports were looked at, where the file doesn't say. */
  scanned?: string;
  /** When the file was made, for what doesn't say when it was seen. */
  seenAt?: string;
  /** New assets wait for approval. Left out: only from a format that also names hosts the scan just came by. */
  review?: boolean;
  /** Works everything out and writes nothing. */
  preview?: boolean;
  /** Also when the same file was imported before. */
  repeat?: boolean;
  /** Beside the findings of an engagement. Only our own readers then: an engagement can be without plugins. */
  engagementId?: string;
  /** From a program: that is the source, and not the file. What waits is only read if its key still works then. `reads`: it may also know what is there. */
  program?: { source: Source; byId: string | null; tokenId: string; reads: boolean };
}

export interface ImportState {
  state: "done" | "working" | "failed";
  /** While the worker is at it: ask GET /api/inventory/import/<job> how far it is. */
  job: string | null;
  done: number;
  total: number;
  preview: boolean;
  format: string;
  label: string;
  /** Under Sources. */
  runId: string | null;
  /** The same file was imported before, then. Nothing was changed. */
  again: { runId: string; at: string } | null;
  /** Null for those who don't see all assets: a number tells about the others too. */
  counts: IntakeCounts | null;
  /** Refused because of what they are. */
  refused: number;
  notes: FileNote[];
  /** What plugins say about a file, in their own words. */
  warnings: string[];
  /** The customer that the file says it is about, when that is somebody else than the one it goes to. */
  about: string | null;
  rows: RowOnPage[];
  /** Why nothing came of it, as an error says it. */
  problem: { statusMessage: string; data?: SaidError } | null;
}
export interface RowOnPage {
  what: string;
  type: string;
  assetId: string | null;
  /** Null: they may not know whether it is there already. */
  result: ImportRow["result"] | null;
  why: string[];
  /** It was wrong in itself, whatever is in the inventory. */
  unread?: true;
  /** Of a preview: what would be different, as the history would say it. */
  changes: { kind: string; what: string; label: string; before: unknown; after: unknown }[];
  /** Of one that would be new: its open ports. */
  services: string[];
  /** Ports, or changes, that aren't listed. */
  more: number;
}

/** Something about a file that can't be read, in a sentence. */
export function importProblem(e: unknown): never {
  if (e instanceof FileError) throw sayError(e.why === "tooLarge" ? 413 : 400, `inventoryFile.${e.why}`, e.values);
  if (e instanceof InventoryError || e instanceof ImportError) throw createError({ statusCode: 400, statusMessage: e.message });
  throw e;
}
const said = ({ statusMessage, data }: ReturnType<typeof sayError>): NonNullable<ImportState["problem"]> => ({ statusMessage: statusMessage ?? "", data: data as SaidError });
const inWords = (e: ImportOutcome["problem"]): ImportState["problem"] => (!e ? null : "text" in e ? { statusMessage: e.text } : said(sayError(400, `inventoryFile.${e.file}`, e.values)));

/** A file that they uploaded, or 404. */
export async function uploaded(user: SessionUser, id: string): Promise<Row<"Asset">> {
  // Nobody but the one who chose it, not even an administrator: it hasn't gone anywhere yet.
  const file = await db.Asset.where({ id, kind: "scan", createdById: user.id }).first();
  if (!file) throw sayError(404, "inventoryFile.gone");
  return file;
}

/** Keeps a file until somebody has seen what it would do, and says what it seems to be. */
export async function receiveFile(user: SessionUser, bytes: Buffer, name: string): Promise<{ id: string } & Recognised> {
  const { format, problem } = await recognise(bytes);
  const { id } = await storeAsset(bytes, { kind: "scan", originalName: name, userId: user.id });
  return { id, format, problem };
}
type Recognised = { format: string | null; problem: ImportState["problem"] };
async function recognise(bytes: Buffer): Promise<Recognised> {
  try {
    return { format: (await readUpload(db, bytes, { most: 1 })).format, problem: null };
  } catch (e) {
    if (!(e instanceof FileError)) throw e;
    const plugin = await detectAssets(Buffer.from(bytes)).catch(() => null);
    return { format: plugin?.tool ?? null, problem: plugin ? null : inWords({ file: e.why, values: e.values }) };
  }
}

/** Reads a file into the inventory, or says what that would do. A large one goes to the worker, and `job` says where to ask about it. */
export async function importInventory(event: H3Event, o: ImportRequest): Promise<ImportState & { audit: Omit<ActivityInput, "actor"> | null }> {
  const kept = typeof o.file === "string" ? await uploaded(o.user, o.file) : null;
  const bytes = kept ? await readAssetFile(kept.path) : (o.file as Buffer);
  const drop = () => (kept && !o.preview ? removeScanFile(db, kept.id) : undefined);
  try {
    const { read, format, label, warnings } = await readFile(event, o, bytes);
    const review = o.review ?? (isInventoryFormat(format) && !!FORMAT_META[format].strays);
    const source = o.program?.source ?? (await sourceFor(db, "import", `import:${format}`, label));
    if (source.state !== "active") throw sayError(409, `inventoryFile.${source.state === "paused" ? "paused" : "disconnected"}`, { name: source.name });
    // The same content for the same place is the same delivery, whatever the file is called and however it was packed.
    const externalId = `file:${sha(JSON.stringify([await contentHash(bytes), o.customerId, o.network ?? "", o.scanned ?? "", review])).slice(0, 40)}`;
    const state = { preview: !!o.preview, format, label, notes: read.notes, warnings, about: await otherCustomer(read.customer, o.customerId), again: null, job: null, runId: null, problem: null };
    const before = o.repeat ? null : await db.InventoryRun.where({ sourceId: source.id, externalId, state: "done" }).first();
    if (before) {
      await drop();
      return { ...state, state: "done", again: { runId: before.id, at: (before.finishedAt ?? before.createdAt).toISOString() }, runId: before.id, done: 0, total: 0, counts: null, refused: 0, rows: [], audit: null };
    }
    const task = { source, customerId: o.customerId, network: o.network, byId: o.program ? o.program.byId : o.user.id, seenAt: o.seenAt, review, ...(o.engagementId && { origin: { engagementId: o.engagementId } }) };
    const named = { externalId: o.repeat ? `${externalId}:${Date.now()}` : externalId, format, fileName: o.fileName };
    const customer = o.customerId ? ((await db.Customer.where({ id: o.customerId }).select("name").first())?.name ?? "") : OWN_INVENTORY;
    const audit = { action: "imported_assets" as const, entityType: "inventory" as const, metadata: { name: o.fileName, format: label, customer } };

    if (isLarge(read)) {
      if (o.program && o.preview) throw createError({ statusCode: 413, statusMessage: `A preview can have ${IMPORT_AT_ONCE.toLocaleString("en-GB")} assets at most.` }); // stays English: programs read it
      const waiting = await queue(o, { read, format, bytes, fileId: kept?.id, task, named });
      // What a plugin read is a file of its own now.
      if (!isInventoryFormat(format)) await drop();
      return { ...state, ...waiting, state: "working", done: 0, total: 0, counts: null, refused: 0, rows: [], audit: o.preview ? null : { ...audit, entityId: waiting.runId } };
    }
    const opened = o.preview ? null : await openRun(db, { ...task, ...named }, read.assets.length);
    const outcome = await takeInFile(db, read, task, opened ? { run: opened.run } : {});
    await drop();
    return {
      ...state, ...(await forEyes(o.user, outcome, o.program?.reads)), state: "done", done: outcome.total, total: outcome.total, runId: opened?.run.id ?? null,
      audit: opened && { ...audit, entityId: opened.run.id, metadata: { ...audit.metadata, ...outcome.counts } },
    };
  } catch (e) {
    await drop();
    return importProblem(e);
  }
}

async function readFile(event: H3Event, o: ImportRequest, bytes: Buffer): Promise<{ read: FileRead | (Pick<FileRead, "assets" | "more" | "notes"> & Partial<FileRead>); format: string; label: string; warnings: string[] }> {
  const said = o.format;
  if (said && !isInventoryFormat(said) && !said.startsWith("plugin:")) throw sayError(400, "inventoryFile.format");
  let tool = said?.startsWith("plugin:") ? said : null;
  if (!tool) {
    try {
      const read = await readUpload(db, bytes, { ...(isInventoryFormat(said) && { format: said }), scanned: o.scanned, most: IMPORT_AT_ONCE });
      return { read, format: read.format, label: FORMAT_META[read.format].label, warnings: [] };
    } catch (e) {
      // None of ours. A plugin may know it.
      tool = !said && !o.engagementId && e instanceof FileError ? ((await detectAssets(Buffer.from(bytes)))?.tool ?? null) : null;
      if (!tool) throw e;
    }
  }
  const { assets, label, warnings } = await readAssets(tool, { fileName: o.fileName, data: Buffer.from(bytes), user: o.user, event });
  return { read: { assets, more: false, notes: assets.length ? [] : [{ what: "noHosts", count: 1 }] }, format: tool, label, warnings };
}

type Queued = { read: Pick<FileRead, "assets">; format: string; bytes: Buffer; fileId?: string; task: Parameters<typeof takeInFile>[2]; named: { externalId: string; format: string; fileName: string } };
/** Puts it in the worker's queue. Asked for twice, it is one job. */
async function queue(o: ImportRequest, { read, format, bytes, fileId, task, named }: Queued): Promise<{ job: string; runId: string | null }> {
  const waiting = (await db.Job.where((j) => and(j.type.eq(IMPORT_JOB), j.status.in(["queued", "running"]), j.createdById.eq(o.user.id))).select("id", "payload").all()).map((j) => ({ id: j.id, p: j.payload as unknown as ImportJob }));
  const about = { sourceId: task.source.id, customerId: o.customerId, network: o.network, fileName: o.fileName, scanned: o.scanned, seenAt: o.seenAt, review: !!task.review, engagementId: o.engagementId };
  if (o.preview) {
    const same = waiting.find(({ p: { runId, format: _, made, fileId: id, ...p } }) => !runId && (made || id === fileId) && canonical(p) === canonical(about));
    if (same) return { job: same.id, runId: null };
  } else {
    const runs = await db.InventoryRun.where({ sourceId: task.source.id, externalId: named.externalId }).where((r) => r.state.in(["queued", "running"])).select("id").all();
    const same = waiting.find(({ p }) => runs.some((r) => r.id === p.runId));
    if (same) return { job: same.id, runId: same.p.runId! };
    if (runs.length && (await db.Job.where((j) => and(j.type.eq(IMPORT_JOB), j.status.in(["queued", "running"]))).select("payload").all()).some((j) => runs.some((r) => r.id === (j.payload as unknown as ImportJob).runId))) throw sayError(409, "inventoryFile.already");
  }
  const run = o.preview ? null : (await openRun(db, { ...task, ...named }, 0, "queued")).run;
  // Plugins only run here, so what one of them read goes to the worker in our own format.
  const own = isInventoryFormat(format);
  const keep = async (data: Buffer) => (await storeAsset(data, { kind: "scan", originalName: o.fileName, userId: o.user.id })).id;
  const file = own ? (fileId ?? (await keep(bytes))) : await keep(Buffer.from(JSON.stringify({ format: INVENTORY_FORMAT, assets: read.assets })));
  const payload: ImportJob = { ...about, ...(o.program && { byId: o.program.byId, tokenId: o.program.tokenId }), format: own ? format : "flawtrail", fileId: file, ...((!own || !fileId) && { made: true }), ...(run && { runId: run.id }) };
  const job = await db.Job.create({ type: IMPORT_JOB, payload: json(payload), createdById: o.user.id });
  return { job: job.id, runId: run?.id ?? null };
}

/** A file can say whose it is. Somebody who chose another customer should know before anything is written. */
async function otherCustomer(named: string | undefined, customerId: string | null): Promise<string | null> {
  if (!named) return null;
  const mine = customerId ? await db.Customer.where({ id: customerId }).select("id", "key", "name").first() : { id: OWN_INVENTORY, key: OWN_INVENTORY, name: OWN_INVENTORY };
  const plain = (s: string) => s.trim().toLowerCase();
  return mine && [mine.id, mine.key, mine.name].some((x) => plain(x) === plain(named)) ? null : named;
}

/** How far the worker is, or what came of it. Only for whoever started it. */
export async function importState(user: SessionUser, id: string): Promise<ImportState> {
  const job = await db.Job.where({ id, type: IMPORT_JOB, createdById: user.id }).first();
  if (!job) throw sayError(404, "inventoryFile.noImport");
  const p = job.payload as unknown as ImportJob;
  // They can have been let in to fewer customers since.
  await requireInventoryOf(user, p.customerId ?? OWN_INVENTORY);
  const [source, run] = await Promise.all([db.InventorySource.where({ id: p.sourceId }).select("key", "name").first(), p.runId ? db.InventoryRun.where({ id: p.runId }).select("done", "total").first() : null]);
  const known = { job: id, preview: !p.runId, format: source?.key.replace(/^import:/, "") ?? p.format, label: source?.name ?? "", runId: p.runId ?? null, again: null, warnings: [], about: null };
  const empty = { counts: null, refused: 0, notes: [], rows: [], problem: null };
  if (job.status === "failed") return { ...known, ...empty, state: "failed", done: 0, total: 0, problem: said(sayError(500, "inventoryFile.stopped")) };
  if (job.status !== "done") {
    const far = (run ?? job.result ?? {}) as Partial<ImportProgress>;
    return { ...known, ...empty, state: "working", done: far.done ?? 0, total: far.total ?? 0 };
  }
  const outcome = job.result as unknown as ImportOutcome;
  return { ...known, ...(await forEyes(user, outcome)), notes: outcome.notes, state: outcome.problem ? "failed" : "done", done: outcome.total, total: outcome.total, problem: inWords(outcome.problem) };
}

/** What came of it, as far as this person may know: whether an asset of somebody else is there already isn't for them. */
async function forEyes(user: SessionUser, o: ImportOutcome, reads = true): Promise<Pick<ImportState, "counts" | "refused" | "rows">> {
  const all = reads && seesAllAssets(user);
  const theirs = all ? null : new Set((await db.InventoryAsset.where((a) => a.id.in(o.rows.flatMap((r) => r.assetId ?? []))).where(inventoryScope(user)).select("id").all()).map((a) => a.id));
  const seen = (r: ImportRow) => !theirs || !!r.unread || (!!r.assetId && theirs.has(r.assetId));
  const defs = await assetFields(db);
  const system = (field: string) => field === "system" || defs.find((d) => d.key === field)?.type === "system";
  const values = o.rows.flatMap((r) => (seen(r) ? (r.would?.values ?? []) : []));
  const names = await valueNames(user, values.flatMap((v) => [v.before, v.after].map((value) => ({ value, system: system(v.field) }))));
  const rows = o.rows.map((r): RowOnPage => {
    if (!seen(r)) return { what: r.what, type: r.type, assetId: null, result: null, why: [], changes: [], services: [], more: 0 };
    const w = r.would;
    const isNew = r.result === "created";
    const changed = (w?.values ?? []).filter((v) => canonical(v.before ?? null) !== canonical(v.after ?? null));
    const exposed = (isNew ? (w?.exposures ?? []) : []).map((e) => ({ kind: "exposure", what: "", label: "", before: null, after: e }));
    return {
      what: r.what, type: r.type, assetId: r.assetId ?? null, result: r.result, why: r.why, ...(r.unread && { unread: r.unread }),
      changes: [
        ...changed.map((v) => ({ kind: "changed", what: v.field, label: defs.find((d) => d.key === v.field)?.label ?? "", before: names(v.before, system(v.field)), after: names(v.after, system(v.field)) })),
        ...exposed,
        ...(isNew ? [] : (w?.history ?? []).map((h) => ({ ...h, label: "" }))),
      ],
      services: isNew ? (w?.services ?? []) : [], more: w?.more ?? 0,
    };
  });
  return { counts: all ? o.counts : null, refused: all ? o.counts.rejected : o.unread, rows };
}
