import { ImportError, xmlRootOf } from "@flawtrail/core/imports";
import type { InventoryAsset } from "@flawtrail/plugin-kit";
import type { H3Event } from "h3";
import type { SessionUser } from "../auth";
import { activePlugins, type ActivePlugin } from "./active";
import { chosenImporter, knows } from "./files";
import { PluginError, runPlugin } from "./run";
import { scanFiles } from "./scan-files";

// Files about assets that plugins read: importers with "gives": "assets". They are offered where files go into the asset
// inventory. What they say goes the same way as any other file from there, so nothing is kept here.

export interface AssetImporter {
  /** "plugin:censys:export" */
  tool: string;
  label: string;
  accepts: string;
  extensions: string[];
}
type Found = { plugin: ActivePlugin; importer: ActivePlugin["package"]["manifest"]["importers"][number] };

const all = async (): Promise<Found[]> => (await activePlugins()).flatMap((plugin) => plugin.package.manifest.importers.filter((i) => i.gives === "assets").map((importer) => ({ plugin, importer })));
const shown = ({ plugin, importer: i }: Found): AssetImporter => ({ tool: `plugin:${plugin.id}:${i.id}`, label: i.label, accepts: i.accepts, extensions: i.extensions });

export const assetImporters = async (): Promise<AssetImporter[]> => (await all()).map(shown);

/** The plugin that knows this file. Flawtrail's own formats go first: ask here only when it is none of them. */
export async function detectAssets(data: Buffer<ArrayBuffer>): Promise<AssetImporter | null> {
  const text = decodeScanText(data);
  const root = xmlRootOf(text);
  const found = (await all()).find((f) => knows(f.importer, text, root));
  return found ? shown(found) : null;
}

/** What is in the file, as the intake takes it. Throws ImportError with what to tell people. */
export async function readAssets(tool: string, o: { fileName: string; data: Buffer<ArrayBuffer>; user: SessionUser; event: H3Event }): Promise<{ label: string; assets: InventoryAsset[]; warnings: string[] }> {
  const found = await chosenImporter(tool, "assets");
  if (!found) throw new ImportError("That format isn't there any more. Choose another one.");
  const { plugin, importer } = found;
  const files = importer.archive ? await scanFiles(o.fileName, o.data, importer.extensions) : undefined;
  const input = { fileName: o.fileName, text: files ? "" : decodeScanText(o.data), files: files?.list ?? [], includeInformational: true, format: null };
  const r = await runPlugin(plugin, { kind: "importer", name: importer.id, input, person: o.user, event: o.event, files }).catch((e) => {
    throw e instanceof PluginError ? new ImportError(e.message) : e;
  });
  return { label: importer.label, assets: r.assets ?? [], warnings: r.warnings };
}
