import { fingerprint } from "@flawtrail/core";
import { ImportError, detectImportTool, issueFingerprint, issuesToImport, xmlRootOf } from "@flawtrail/core/imports";
import type { H3Event } from "h3";
import type { SessionUser } from "../auth";
import { activePlugin, activePlugins, type ActivePlugin } from "./active";
import type { Place } from "./place";
import { PluginError, runPlugin } from "./run";
import { scanFiles } from "./scan-files";

// Files in and out: scan formats and exports that plugins add.

const HEAD = 64 * 1024;
const MAX_EXPORT = 500 * 1024 * 1024;

type Importer = { plugin: ActivePlugin; importer: ActivePlugin["package"]["manifest"]["importers"][number] };

/** "plugin:nmap:xml", as the import dialog sends it. */
export async function chosenImporter(tool: string): Promise<Importer | null> {
  const [, id = "", name = ""] = /^plugin:([a-z0-9-]{2,40}):([a-zA-Z0-9]{1,40})$/.exec(tool) ?? [];
  const plugin = id ? await activePlugin(id) : null;
  const importer = plugin?.package.manifest.importers.find((i) => i.id === name);
  return plugin && importer ? { plugin, importer } : null;
}

/** The plugin that knows this text. Flawtrail's own scanners go first; a file name alone decides only when nobody knows the content. */
export async function detectImporter(text: string, zipped = false): Promise<Importer | null> {
  if (!zipped && detectImportTool("", text)) return null;
  const head = text.slice(0, HEAD);
  const root = xmlRootOf(text);
  for (const plugin of await activePlugins()) {
    const importer = plugin.package.manifest.importers.find((i) => (i.archive || !zipped) && ((root && i.detect.root.includes(root)) || i.detect.contains.some((c) => head.includes(c))));
    if (importer) return { plugin, importer };
  }
  return null;
}

/** The files of a ZIP that say which tool made it. A tool's own files are alike, so the first few are enough. */
const TELLING = 5;

/** The plugin that knows what is in this ZIP. */
export async function detectArchive(fileName: string, data: Buffer<ArrayBuffer>): Promise<Importer | null> {
  const extensions = (await activePlugins()).flatMap((p) => p.package.manifest.importers.filter((i) => i.archive).flatMap((i) => i.extensions));
  if (!extensions.length) return null;
  const files = await scanFiles(fileName, data, extensions);
  for (const { name } of files.list.slice(0, TELLING)) {
    const found = await detectImporter((await files.part(name))?.text ?? "", true);
    if (found) return found;
  }
  return null;
}

export async function runPluginImport({ plugin, importer }: Importer, o: { engagementId: string; user: SessionUser; event: H3Event; fileName: string; data: Buffer<ArrayBuffer>; includeInformational: boolean }) {
  const { engagementId, user, event, fileName, data, includeInformational } = o;
  const files = importer.archive ? await scanFiles(fileName, data, importer.extensions) : undefined;
  const input = { fileName, text: files ? "" : decodeScanText(data), files: files?.list ?? [], includeInformational };
  const r = await runPlugin(plugin, { kind: "importer", name: importer.id, input, person: user, event, files }).catch((e) => {
    throw e instanceof PluginError ? new ImportError(e.message) : e;
  });
  const outcome = await saveImport({ ...issuesToImport(plugin.id, r.issues, r), toolLabel: importer.label, tag: importer.id, engagementId, userId: user.id, fileName });
  const attackPaths = await proposeAttackPaths(
    { engagementId, userId: user.id, source: importer.label },
    (r.attackPaths ?? []).map((p) => ({ ...p, fingerprint: fingerprint([`plugin:${plugin.id}`, p.title, ...p.steps.map((s) => s.title)]), steps: p.steps.map(({ issue, ...s }) => ({ ...s, finding: issue ? issueFingerprint(plugin.id, issue.rule, issue.group) : null })) })),
  );
  return { ...outcome, attackPaths, audit: { ...outcome.audit, metadata: { ...outcome.audit.metadata, attackPaths, plugin: plugin.id } } };
}

export interface ExportFile {
  name: string;
  type: string;
  data: Buffer;
}

const TYPES: Record<string, string> = { md: "text/markdown; charset=utf-8", txt: "text/plain; charset=utf-8", csv: "text/csv; charset=utf-8", json: "application/json", xml: "application/xml", html: "text/html; charset=utf-8" };

/** A PDF that a plugin wrote gets the engagement's password too, or it doesn't leave. */
const made = (file: Buffer, engagementId: string) =>
  asItLeaves(file, engagementId).catch((e) => {
    if ((e as { statusCode?: number }).statusCode) throw e;
    throw new PluginError("It made a PDF that can't get the password of this engagement.", false);
  });

/** What an exporter made: the one file, or a ZIP. Flawtrail adds the evidence itself, so files never go through the plugin. */
export async function buildExport(plugin: ActivePlugin, place: Place, r: { fileName: string; files: ({ path: string; text: string } | { path: string; evidence: string })[] }): Promise<ExportFile> {
  const paths = r.files.map((f) => f.path.toLowerCase());
  if (new Set(paths).size !== paths.length) throw new PluginError("Two files in its export have the same name.", false);
  const ids = r.files.flatMap((f) => ("evidence" in f ? [f.evidence] : []));
  const permissions = plugin.package.manifest.permissions;
  if (ids.length && !permissions.includes("read:evidence")) throw new PluginError("It doesn't have the permission to read evidence.", false);
  const all = place.engagement!.view === "full" && permissions.includes("read:drafts");
  const evidence = await prisma.evidence.findMany({
    where: {
      id: { in: ids },
      finding: { engagementId: place.engagement!.engagement.id, ...(!all && { releasedAt: { not: null } }), ...(place.engagement!.systemIds && { systemId: { in: place.engagement!.systemIds } }) },
      ...(!all && { internal: false }),
    },
    include: { asset: true },
  });
  const byId = new Map(evidence.map((e) => [e.id, e]));

  const files: { path: string; data: Buffer }[] = [];
  let size = 0;
  for (const f of r.files) {
    let data: Buffer;
    if ("text" in f) data = await made(Buffer.from(f.text, "utf8"), place.engagement!.engagement.id);
    else {
      const asset = byId.get(f.evidence)?.asset;
      if (!asset) throw new PluginError(`Its export has evidence (${f.path}) that isn't there or has no file.`, false);
      data = await readAsset(asset.path);
    }
    size += data.length;
    if (size > MAX_EXPORT) throw new PluginError("Its export is larger than 500 MB.", false);
    files.push({ path: f.path, data });
  }
  const base = r.fileName.replace(/[\\/:*?"<>|\p{Cc}]+/gu, "-").replace(/^\.+/, "") || "export";
  if (files.length === 1) {
    const ending = /\.([a-z0-9]{1,8})$/i.exec(files[0]!.path)?.[1]?.toLowerCase() ?? "txt";
    return { name: `${base}.${ending}`, type: TYPES[ending] ?? "application/octet-stream", data: files[0]!.data };
  }
  return { name: `${base}.zip`, type: "application/zip", data: zip(files) };
}
