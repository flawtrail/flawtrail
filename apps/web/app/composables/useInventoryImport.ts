import { fileSize } from "@flawtrail/core";
import type { InternalApi } from "nitropack/types";

// Files on their way into the asset inventory: each is sent once, looked at as often as something is chosen differently,
// and then imported. One after the other, so that a second file is compared with what the first one brought.

export type ImportFormat = InternalApi["/api/inventory/import"]["get"]["formats"][number];
export type ImportState = InternalApi["/api/inventory/import/:id"]["get"];
export type ImportRowOnPage = ImportState["rows"][number];
export type ImportProblem = NonNullable<ImportState["problem"]>;
/** What came of the hosts in an engagement's scan. */
export type ScanAssets = Pick<ImportState, "state" | "label" | "counts" | "total" | "refused" | "runId" | "again"> & { why: string };

export interface ImportFile {
  key: number;
  name: string;
  size: number;
  file: File;
  /** What it is kept as on the server, until it is imported. */
  id: string | null;
  /** Empty until it is known or chosen. */
  format: string;
  /** What the server took it for. */
  found: string | null;
  /** New assets wait for approval. */
  review: boolean;
  /** Which ports were looked at, where the file doesn't say. Null: nobody says. */
  scanned: string | null;
  doing: "send" | "preview" | "import" | null;
  preview: ImportState | null;
  /** What was chosen when that preview was made. */
  previewOf: string;
  result: ImportState | null;
  problem: string;
}

const PACK_FROM = 256 * 1024;
/** Unpacked, as the server reads it. */
const MB = 1024 * 1024;
const LARGEST = 256 * MB;

/** A scan is text that says the same thing over and over, so it gets much smaller on the way. */
async function packed(file: File): Promise<Blob> {
  const start = new Uint8Array(await file.slice(0, 2).arrayBuffer());
  if (file.size < PACK_FROM || (start[0] === 0x1f && start[1] === 0x8b)) return file;
  return new Response(file.stream().pipeThrough(new CompressionStream("gzip"))).blob();
}

export function useInventoryImport(about: { customer: Ref<string>; network: Ref<string>; formats: Ref<ImportFormat[]>; max: Ref<number> }) {
  const files = ref<ImportFile[]>([]);
  let next = 1;
  let left = false;

  const formatOf = (f: Pick<ImportFile, "format">) => about.formats.value.find((x) => x.id === f.format);
  const chosen = (f: ImportFile) => JSON.stringify([about.customer.value, about.network.value.trim(), f.format, f.review, f.scanned]);
  /** Its preview is about what is chosen now. */
  const isCurrent = (f: ImportFile) => !!f.preview && f.previewOf === chosen(f);

  async function send(f: ImportFile) {
    f.doing = "send";
    f.problem = "";
    try {
      if (f.size > LARGEST) return void (f.problem = $t("inventory.import.tooLarge", { max: `${LARGEST / MB} MB` }));
      const body = await packed(f.file);
      if (body.size > about.max.value) return void (f.problem = $t("inventory.import.tooLargePacked", { size: fileSize(body.size), max: `${about.max.value / MB} MB` }));
      const r = await api<InternalApi["/api/inventory/import/files"]["post"]>("/api/inventory/import/files", { method: "POST", query: { name: f.name.slice(0, 300) }, body, headers: { "content-type": "application/octet-stream" }, quiet: true });
      f.id = r.id;
      f.found = r.format;
      if (!f.format && r.format) setFormat(f, r.format);
      if (r.problem && !f.format) f.problem = errorMessage({ data: r.problem });
      // They took it away, or left, while it was on its way.
      if (left || !files.value.includes(f)) forget(f);
    } catch (e) {
      f.problem = errorMessage(e);
    } finally {
      f.doing = null;
    }
  }
  /** A file that names sites it only came by brings many that nobody asked about. */
  function setFormat(f: ImportFile, format: string) {
    f.format = format;
    f.review = !!formatOf(f)?.strays;
    if (!formatOf(f)?.asksPorts) f.scanned = null;
    if (f.id) f.problem = "";
  }

  async function add(list: Iterable<File>) {
    const news: ImportFile[] = [];
    for (const file of list) {
      const there = files.value.some((f) => !f.result && f.name === file.name && f.size === file.size && f.file.lastModified === file.lastModified);
      if (!there) news.push({ key: next++, name: file.name, size: file.size, file, id: null, format: "", found: null, review: false, scanned: null, doing: null, preview: null, previewOf: "", result: null, problem: "" });
    }
    const from = files.value.length;
    files.value.push(...news);
    await Promise.all(files.value.slice(from).map(send));
  }
  /** On the server it would go by itself after a day. */
  function forget(f: ImportFile) {
    if (f.id && !f.result) void $fetch(`/api/inventory/import/files/${f.id}`, { method: "DELETE", keepalive: true }).catch(() => null);
  }
  function remove(f: ImportFile) {
    files.value = files.value.filter((x) => x.key !== f.key);
    forget(f);
  }

  async function ask(f: ImportFile, preview: boolean, repeat = false): Promise<ImportState> {
    const at = f.file.lastModified;
    let state = await api<ImportState>("/api/inventory/import", {
      method: "POST",
      quiet: true,
      body: {
        customer: about.customer.value, network: about.network.value.trim(), file: f.id, fileName: f.name.slice(0, 300), format: f.format || undefined,
        scanned: f.scanned?.trim() || undefined, review: f.review, preview, repeat, seenAt: at > 0 ? new Date(at).toISOString() : undefined,
      },
    });
    const [first, show] = [state, (s: ImportState) => (preview ? (f.preview = s) : (f.result = s))];
    while (state.state === "working" && !left) {
      show(state);
      await new Promise((r) => setTimeout(r, 1000));
      // Once without an answer is no reason to stop asking.
      const now: ImportState = await api<ImportState>(`/api/inventory/import/${first.job}`, { quiet: true }).catch((e) => {
        if (e?.statusCode === 404) throw e;
        return state;
      });
      state = { ...now, about: first.about, warnings: first.warnings };
    }
    return state;
  }
  const isGone = (e: unknown) => (e as { data?: { data?: { say?: { key: string } } } })?.data?.data?.say?.key === "errors.inventoryFile.gone";
  /** The server deletes a file when it was imported, when that failed, and after a day. It is still here, so it is sent again. */
  async function work(f: ImportFile, doing: "preview" | "import", repeat: boolean) {
    const go = () => ((f.doing = doing), ask(f, doing === "preview", repeat));
    try {
      return await go();
    } catch (e) {
      if (!isGone(e)) throw e;
      await send(f);
      return go();
    }
  }
  async function look(f: ImportFile, repeat = false) {
    if (f.doing || !f.format || f.result) return;
    f.problem = "";
    f.previewOf = chosen(f);
    try {
      const state = await work(f, "preview", repeat);
      f.preview = state.problem ? null : state;
      if (state.problem) f.problem = errorMessage({ data: state.problem });
    } catch (e) {
      f.preview = null;
      f.problem = errorMessage(e);
    } finally {
      f.doing = null;
    }
  }
  async function bring(f: ImportFile, repeat = false) {
    if (f.doing || !f.format || f.result) return;
    f.problem = "";
    try {
      const state = await work(f, "import", repeat);
      f.result = state.problem ? null : state;
      if (state.problem) f.problem = errorMessage({ data: state.problem });
    } catch (e) {
      f.result = null;
      f.problem = errorMessage(e);
    } finally {
      f.doing = null;
    }
  }

  onBeforeUnmount(() => {
    left = true;
    // One that is being imported is the server's now.
    for (const f of files.value) if (f.doing !== "import") forget(f);
  });
  return { files, add, remove, look, bring, setFormat, formatOf, isCurrent };
}
