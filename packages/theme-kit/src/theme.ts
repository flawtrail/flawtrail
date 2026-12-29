import { readFile, stat } from "node:fs/promises";
import { basename, resolve } from "node:path";
import { themeExportSchema, type ThemeTokens } from "@flawtrail/core";
import { hashOf } from "@flawtrail/plugin-kit/package";
import { assetType, readTheme, THEME_FORMAT, type SharedTheme } from "@flawtrail/plugin-kit/theme";
import { themeToFiles } from "@flawtrail/plugin-kit/theme-files";
import { readThemeFolder } from "@flawtrail/plugin-kit/theme-folder";
import type { CustomComponentSource } from "@flawtrail/renderer/custom";
import { checkThemeFiles, type CheckedFiles } from "@flawtrail/renderer/theme-files";
import { Problem } from "./say";

/** A theme on this computer: a folder, or a file that was made of one. */
export interface Theme extends CheckedFiles {
  path: string;
  isFolder: boolean;
  name: string;
  files: Record<string, string>;
  /** What it is, when it is one. */
  theme?: SharedTheme;
  /** Its pictures and fonts, by id. */
  assets: Map<string, { type: string; data: Buffer; name: string }>;
  /** Another one when anything in it changed. */
  version: string;
}
/** A theme that works well enough to show a report with it. */
export type WorkingTheme = Theme & { checked: { tokens: ThemeTokens; components: CustomComponentSource[] } };

/** The id of a theme that has only a name. */
export const idFor = (name: string): string => name.normalize("NFKD").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^[^a-z]+|-+$/g, "").slice(0, 40).replace(/-+$/, "") || "my-theme";

/** What is in a file that Flawtrail made: one for sharing, or one that keeps the name and logo of its company. */
export function openThemeFile(text: string): Omit<SharedTheme, "format"> {
  let json: { format?: unknown };
  try {
    json = JSON.parse(text) as typeof json;
  } catch {
    throw new Problem("This isn't a theme file: it isn't JSON.");
  }
  if (json?.format === THEME_FORMAT) return readTheme(text).theme;
  const own = themeExportSchema.safeParse(json);
  if (!own.success) throw new Problem("This isn't a theme file.");
  const { name, description, tokens, components, assets } = own.data;
  const id = idFor(name);
  // It says nothing about who may use it: it was never meant for others.
  return { id: id.length > 1 ? id : "my-theme", name: name.trim().slice(0, 60) || "My theme", version: "1.0.0", description: description.trim().slice(0, 300) || "A report theme.", publisher: "Us", license: "Ours", demo: [], tokens: tokens as Record<string, unknown>, components: components as SharedTheme["components"], assets: assets.map((a) => ({ id: a.id, name: a.name, data: a.data })) };
}

/** Reads and checks what is at this path. Throws only when nothing is there or it is no theme at all. */
export async function loadTheme(path: string): Promise<Theme> {
  const at = resolve(path);
  const there = await stat(at).catch(() => null);
  if (!there) throw new Problem(`There is nothing at ${path}.`);
  const isFolder = there.isDirectory();
  const files = isFolder ? await readThemeFolder(at) : themeToFiles(openThemeFile(await readFile(at, "utf8")));
  if (isFolder && files["theme.json"] === undefined) throw new Problem(`${path} has no theme.json, so it isn't the folder of a theme. "flawtrail-theme init ${path}" starts one.`);
  const found = checkThemeFiles(files);
  return {
    ...found,
    path: at,
    isFolder,
    files,
    name: found.theme?.name ?? nameIn(files) ?? basename(at),
    assets: assetsIn(files),
    version: hashOf(JSON.stringify(files)).slice(0, 16),
  };
}

/** The name in a theme.json that may be wrong otherwise. */
function nameIn(files: Record<string, string>): string | undefined {
  try {
    const { name } = JSON.parse(files["theme.json"]!) as { name?: unknown };
    return typeof name === "string" && name ? name.slice(0, 60) : undefined;
  } catch {
    return undefined;
  }
}

function assetsIn(files: Record<string, string>): Theme["assets"] {
  const out: Theme["assets"] = new Map();
  try {
    const { assets } = JSON.parse(files["theme.json"]!) as { assets?: { id: string; file: string; name: string }[] };
    for (const a of assets ?? []) {
      const data = Buffer.from(files[a.file] ?? "", "base64");
      const type = assetType(data);
      if (type) out.set(String(a.id), { type, data, name: String(a.name) });
    }
  } catch {
    // Then the check has said what is wrong with it.
  }
  return out;
}

/** Changes in any of its files, which may be saved one after another. Stops with the answer. */
export function watchTheme(path: string, changed: () => void, every = 300): () => void {
  let last: string | undefined;
  let stopped = false;
  const look = async () => {
    const now = await fingerprint(path).catch(() => "");
    if (stopped) return;
    if (last !== undefined && now !== last) changed();
    last = now;
    timer = setTimeout(() => void look(), every);
  };
  let timer = setTimeout(() => void look(), 0);
  return () => {
    stopped = true;
    clearTimeout(timer);
  };
}

/** When each file was last written. The events of the file system differ too much between systems, and are missing on some drives. */
async function fingerprint(path: string): Promise<string> {
  const { readdir } = await import("node:fs/promises");
  const s = await stat(path);
  if (!s.isDirectory()) return `${s.mtimeMs} ${s.size}`;
  const names = (await readdir(path, { recursive: true })).filter((n) => !/(?:^|[\\/])\./.test(n)).slice(0, 1000);
  const all = await Promise.all(names.map(async (n) => {
    const f = await stat(resolve(path, n)).catch(() => null);
    return f ? `${n} ${f.isDirectory() ? "" : `${f.mtimeMs} ${f.size}`}` : "";
  }));
  return all.join("\n");
}
