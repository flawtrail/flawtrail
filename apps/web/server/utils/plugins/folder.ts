import { readFile, readdir, stat } from "node:fs/promises";
import { join } from "node:path";
import { fromWorkspace } from "@flawtrail/db";
import { MAX_PACKAGE_BYTES, PACKAGE_ENDING, PackageError, readPackage, type PluginPackage } from "@flawtrail/plugin-kit/package";
import { flawtrailVersion } from "./version";

// Plugins from a folder on the server (PLUGIN_FOLDER). Whoever runs the
// server decides what is in it; an administrator still approves each one.

export interface FolderPlugin {
  path: string;
  text: string;
  sha256: string;
  package: PluginPackage;
  changedAt: number;
}

const MOST = 200;
const DEPTH = 3;

export function pluginFolder(): string | null {
  const dir = process.env.PLUGIN_FOLDER?.trim();
  return dir ? fromWorkspace(dir) : null;
}

/** Plugin files in the folder and a few levels down. Links aren't followed. */
async function find(root: string, folder = "", depth = 0): Promise<string[]> {
  const found: string[] = [];
  for (const e of await readdir(join(root, folder), { withFileTypes: true })) {
    const path = folder ? `${folder}/${e.name}` : e.name;
    if (e.isFile() && e.name.endsWith(PACKAGE_ENDING)) found.push(path);
    else if (e.isDirectory() && depth < DEPTH && !e.name.startsWith(".") && e.name !== "node_modules") found.push(...(await find(root, path, depth + 1).catch(() => [])));
    if (found.length > MOST) break;
  }
  return found;
}

/** Files that haven't changed since the last look aren't read again. */
const known = new Map<string, { stamp: string; read: FolderPlugin | string }>();

async function read(root: string, path: string): Promise<FolderPlugin | string> {
  const file = join(root, path);
  try {
    const { mtimeMs, size } = await stat(file);
    if (size > MAX_PACKAGE_BYTES) throw new PackageError(`A plugin can be at most ${MAX_PACKAGE_BYTES / 1024 / 1024} MB.`);
    const stamp = `${mtimeMs} ${size}`;
    const before = known.get(file);
    if (before?.stamp === stamp) return before.read;
    const text = await readFile(file, "utf8");
    let result: FolderPlugin | string;
    try {
      const { package: pkg, hash } = readPackage(text, flawtrailVersion());
      result = { path, text, sha256: hash, package: pkg, changedAt: mtimeMs };
    } catch (e) {
      if (!(e instanceof PackageError)) throw e;
      result = `${path}: ${e.message}`;
    }
    known.set(file, { stamp, read: result });
    return result;
  } catch (e) {
    return `${path}: ${e instanceof PackageError ? e.message : "It can't be read."}`;
  }
}

/** What is in the folder now, the newest file first, and what is wrong with the rest. */
export async function folderPlugins(): Promise<{ plugins: FolderPlugin[]; problems: string[] }> {
  const root = pluginFolder();
  if (!root) return { plugins: [], problems: [] };
  let paths: string[];
  try {
    paths = await find(root);
  } catch {
    return { plugins: [], problems: [`${root} can't be read. Check that the folder exists and that Flawtrail has access to it.`] };
  }
  const read_ = await Promise.all(paths.slice(0, MOST).map((p) => read(root, p)));
  for (const file of known.keys()) if (!paths.some((p) => join(root, p) === file)) known.delete(file);
  const problems = read_.filter((r) => typeof r === "string");
  if (paths.length > MOST) problems.push(`There are more than ${MOST} plugin files. Flawtrail shows the first ${MOST}.`);
  return { plugins: read_.filter((r) => typeof r !== "string").sort((a, b) => b.changedAt - a.changedAt), problems };
}
