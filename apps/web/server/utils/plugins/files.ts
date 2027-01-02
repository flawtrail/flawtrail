import { fingerprint } from "@flawtrail/core";
import { ImportError, detectImportTool, issueFingerprint, issuesToImport, xmlRootOf } from "@flawtrail/core/imports";
import { and, everything, or, startsWith } from "@flawtrail/db";
import { fittingFormats, formatKeys, MAX_FORMATS, readFormat, type PluginFormat } from "@flawtrail/plugin-kit";
import type { H3Event } from "h3";
import type { SessionUser } from "../auth";
import { activePlugin, activePlugins, type ActivePlugin } from "./active";
import type { Place } from "./place";
import { PluginError, runPlugin } from "./run";
import { scanFiles } from "./scan-files";

// Files in and out: scan formats and exports that plugins add.

const HEAD = 64 * 1024;
const MAX_EXPORT = 500 * 1024 * 1024;

type Importer = {
  plugin: ActivePlugin;
  importer: ActivePlugin["package"]["manifest"]["importers"][number];
  /** One that people here made. */
  format?: PluginFormat;
};

/** "plugin:nmap:xml", as the import dialog sends it, with the format when people made it: "plugin:scanners:csv:our-tool". One for files about assets only when that is what is meant (assets.ts). */
export async function chosenImporter(tool: string, gives?: "assets"): Promise<Importer | null> {
  const [, id = "", name = "", made] = /^plugin:([a-z0-9-]{2,40}):([a-zA-Z0-9]{1,40})(?::([a-z0-9-]{1,40}))?$/.exec(tool) ?? [];
  const plugin = id ? await activePlugin(id) : null;
  const importer = plugin?.package.manifest.importers.find((i) => i.id === name && i.gives === gives);
  if (!plugin || !importer) return null;
  if (!importer.formats) return made ? null : { plugin, importer };
  return (await formatsOf(plugin)).find((f) => f.importer.id === name && f.format!.id === made) ?? null;
}

/** The formats that people made for a plugin's importers, by name, without the ones they turned off. */
export async function formatsOf(plugin: ActivePlugin): Promise<Importer[]> {
  const { importers } = plugin.package.manifest;
  const keys = formatKeys(plugin.package.manifest);
  if (!keys.length) return [];
  const rows = await db.PluginStore.where({ pluginId: plugin.id, scope: "" })
    .where((p) => and(or(...keys.map((start) => startsWith(p.key, start))), or(p.expiresAt.isNull(), p.expiresAt.gt(new Date()))))
    .orderBy((p) => p.id.asc())
    .limit(MAX_FORMATS)
    .select("key", "value")
    .all();
  return rows
    .flatMap(({ key, value }) => {
      const importer = importers.find((i) => i.formats && key.startsWith(`${i.formats}:`))!;
      const format = readFormat(key, value);
      return format && !format.off ? [{ plugin, importer, format }] : [];
    })
    .sort((a, b) => a.format.label.localeCompare(b.format.label, "en"));
}

/** Whether an importer knows this text by what its manifest looks for. */
export const knows = ({ detect }: Importer["importer"], text: string, root: string) => (!!root && detect.root.includes(root)) || detect.contains.some((c) => text.slice(0, HEAD).includes(c));

const nameOf = ({ importer, format }: Importer) => format?.label ?? importer.label;

/**
 * The plugin that knows this text. Flawtrail's own scanners go first; a file name alone decides only when nobody knows the content.
 * When a format that people made fits as well as something else, only they know which one it is.
 */
export async function detectImporter(text: string, { fileName = "", zipped = false } = {}): Promise<Importer | null> {
  if (!zipped && detectImportTool("", text)) return null;
  const head = text.slice(0, HEAD);
  const root = xmlRootOf(text);
  const plugins = await activePlugins();
  const known: Importer[] = [];
  for (const plugin of plugins) {
    const importer = plugin.package.manifest.importers.find((i) => !i.gives && (i.archive || !zipped) && knows(i, text, root));
    if (importer) {
      known.push({ plugin, importer });
      break;
    }
  }
  if (root || zipped) return known[0] ?? null;
  const made = (await Promise.all(plugins.map(formatsOf))).flat().map((m) => ({ ...m, columns: m.format!.columns }));
  known.push(...fittingFormats(head, made));
  if (known.length > 1) throw new ImportError(`${new Intl.ListFormat("en-GB").format(known.slice(0, 4).map((k) => `“${nameOf(k)}”`))} ${known.length === 2 ? "both" : "all"} fit this file. Choose the right one under Scanner and import it again.`);
  if (!known.length) {
    const table = plugins.find((p) => p.package.manifest.importers.some((i) => i.formats && i.extensions.some((x) => fileName.toLowerCase().endsWith(x))));
    if (table) throw new ImportError(`Flawtrail doesn't recognise the columns in this file. If the file is from a scanner in the list, choose that scanner and import it again. Otherwise an administrator can add the format in Settings, Plugins, ${table.package.manifest.name}.`);
  }
  return known[0] ?? null;
}

/** The files of a ZIP that say which tool made it. A tool's own files are alike, so the first few are enough. */
const TELLING = 5;

/** The plugin that knows what is in this ZIP. */
export async function detectArchive(fileName: string, data: Buffer<ArrayBuffer>): Promise<Importer | null> {
  const extensions = (await activePlugins()).flatMap((p) => p.package.manifest.importers.filter((i) => i.archive && !i.gives).flatMap((i) => i.extensions));
  if (!extensions.length) return null;
  const files = await scanFiles(fileName, data, extensions);
  for (const { name } of files.list.slice(0, TELLING)) {
    const found = await detectImporter((await files.part(name))?.text ?? "", { zipped: true });
    if (found) return found;
  }
  return null;
}

export async function runPluginImport({ plugin, importer, format }: Importer, o: { engagementId: string; user: SessionUser; event: H3Event; fileName: string; data: Buffer<ArrayBuffer>; includeInformational: boolean }) {
  const { engagementId, user, event, fileName, data, includeInformational } = o;
  const files = importer.archive ? await scanFiles(fileName, data, importer.extensions) : undefined;
  const input = { fileName, text: files ? "" : decodeScanText(data), files: files?.list ?? [], includeInformational, format: format?.id ?? null };
  const r = await runPlugin(plugin, { kind: "importer", name: importer.id, input, person: user, event, files }).catch((e) => {
    throw e instanceof PluginError ? new ImportError(e.message) : e;
  });
  const parsed = { ...issuesToImport(plugin.id, r.issues, r), toolLabel: format?.label ?? importer.label, tag: format?.id ?? importer.id, engagementId, userId: user.id, fileName };
  const outcome = await saveImport(parsed);
  const attackPaths = await proposeAttackPaths(
    { engagementId, userId: user.id, source: format?.label ?? importer.label },
    (r.attackPaths ?? []).map((p) => ({ ...p, fingerprint: fingerprint([`plugin:${plugin.id}`, p.title, ...p.steps.map((s) => s.title)]), steps: p.steps.map(({ issue, ...s }) => ({ ...s, finding: issue ? issueFingerprint(plugin.id, issue.rule, issue.group) : null })) })),
  );
  // Its issues can all be known while an attack path is new.
  const { created, updated, unchanged, skipped, warnings } = outcome;
  const recorded = outcome.audit || !attackPaths ? outcome : await recordImport(db, parsed, { total: parsed.issues.length, created, updated, unchanged, skipped, attackPaths, warnings });
  return { ...outcome, batchId: recorded.batchId, attackPaths, audit: recorded.audit && { ...recorded.audit, metadata: { ...recorded.audit.metadata, attackPaths, plugin: plugin.id } } };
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
    throw new PluginError("It created a PDF that can't be protected with this engagement's password.", false);
  });

/** What an exporter made: the one file, or a ZIP. Flawtrail adds the evidence itself, so files never go through the plugin. */
export async function buildExport(plugin: ActivePlugin, place: Place, r: { fileName: string; files: ({ path: string; text: string } | { path: string; evidence: string })[] }): Promise<ExportFile> {
  const paths = r.files.map((f) => f.path.toLowerCase());
  if (new Set(paths).size !== paths.length) throw new PluginError("Two files in its export have the same name.", false);
  const ids = r.files.flatMap((f) => ("evidence" in f ? [f.evidence] : []));
  const permissions = plugin.package.manifest.permissions;
  if (ids.length && !permissions.includes("read:evidence")) throw new PluginError("It doesn't have permission to read evidence.", false);
  const { engagement, view, systemIds } = place.engagement!;
  const all = view === "full" && permissions.includes("read:drafts");
  const evidence = await db.Evidence.where((e) => and(e.id.in(ids), all ? everything() : e.internal.eq(false)))
    .where((e) => e.finding.some((f) => and(f.engagementId.eq(engagement.id), all ? everything() : f.releasedAt.isNotNull(), systemIds ? f.systemId.in(systemIds) : everything())))
    .include("asset")
    .all();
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
    return { name: `${base}.${ending}`, type: ("text" in r.files[0]! && TYPES[ending]) || "application/octet-stream", data: files[0]!.data };
  }
  return { name: `${base}.zip`, type: "application/zip", data: zip(files) };
}
