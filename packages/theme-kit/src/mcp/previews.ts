import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { closeSync, constants, fstatSync, lstatSync, mkdirSync, openSync, readdirSync, readFileSync, rmdirSync, rmSync, writeSync } from "node:fs";
import { realpath } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { isPreview, number, shape, text, type Checked, type Preview } from "../inspection";
import { KEY_HEADER } from "../server";

// How `mcp` finds the previews that are open. Each `dev` has a small file with its port, a key
// and the theme, in a folder that only this user can read. The file goes when `dev` does, also
// when somebody ends that the hard way.

const onWindows = process.platform === "win32";

/** The same for every program of this user. TMPDIR isn't: agents start programs with one of their own. */
export function folderOfPreviews(): string {
  const cache = onWindows ? join(process.env.LOCALAPPDATA ?? join(homedir(), "AppData", "Local"), "Temp") : join(homedir(), process.platform === "darwin" ? "Library/Caches" : ".cache");
  return join(cache, "flawtrail-theme");
}

const isFile = shape({ port: number, key: text(64), theme: text(4000) });
type Open = Checked<typeof isFile>;
const NAME = /^[0-9a-f]{16}\.json$/;

/** Nobody else's, and nobody else can look into it. Windows has that from the folder around it. */
function mustBeMine(folder: string): void {
  const s = lstatSync(folder);
  if (!s.isDirectory()) throw new Error(`${folder} isn't a folder.`);
  if (!onWindows && (s.uid !== process.getuid!() || s.mode & 0o077)) throw new Error(`others can read ${folder}.`);
}

/** Says that the preview of this theme is here. Ends with the answer. */
export async function announce(theme: string, port: number, key: string): Promise<() => void> {
  const folder = folderOfPreviews();
  const at = await realpath(theme);
  // What is left after the power went away.
  for (const [name, open] of filesIn(folder)) if (!(await isThere(open))) rmSync(join(folder, name), { force: true });

  const file = join(folder, `${randomBytes(8).toString("hex")}.json`);
  const says = JSON.stringify({ port, key, theme: at } satisfies Open);
  if (onWindows) {
    // Windows deletes it when this program lets go of it, however that happens.
    const O_TEMPORARY = 0x40;
    const held = create(folder, file, O_TEMPORARY);
    writeSync(held, says);
    return () => {
      closeSync(held);
      goIfEmpty(folder);
    };
  }
  // Elsewhere a second program does it: it waits until this one is gone.
  const waits = spawn("/bin/sh", ["-c", 'cat >/dev/null; rm -f -- "$0"; rmdir -- "$1" 2>/dev/null', file, folder], { cwd: "/", detached: true, stdio: ["pipe", "ignore", "ignore"] });
  await new Promise<void>((done, failed) => waits.once("spawn", done).once("error", failed));
  waits.unref();
  (waits.stdin as unknown as { unref: () => void }).unref();
  waits.stdin.on("error", () => undefined);
  const made = create(folder, file);
  writeSync(made, says);
  closeSync(made);
  return () => {
    rmSync(file, { force: true });
    goIfEmpty(folder);
    waits.stdin.end();
  };
}

function create(folder: string, file: string, more = 0): number {
  for (let tries = 1; ; tries++) {
    mkdirSync(folder, { recursive: true, mode: 0o700 });
    mustBeMine(folder);
    try {
      return openSync(file, constants.O_CREAT | constants.O_EXCL | constants.O_RDWR | more, 0o600);
    } catch (e) {
      // The last preview that was there can take the folder with it at this very moment.
      if ((e as NodeJS.ErrnoException).code !== "ENOENT" || tries === 5) throw e;
    }
  }
}

function goIfEmpty(folder: string): void {
  try {
    rmdirSync(folder);
  } catch {
    // Another preview has its file there.
  }
}

function filesIn(folder: string): [string, Open][] {
  let names: string[];
  try {
    mustBeMine(folder);
    names = readdirSync(folder).filter((n) => NAME.test(n));
  } catch {
    return [];
  }
  return names.flatMap((name): [string, Open][] => {
    try {
      const fd = openSync(join(folder, name), constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0));
      try {
        if (!onWindows && fstatSync(fd).uid !== process.getuid!()) return [];
        const said: unknown = JSON.parse(readFileSync(fd, "utf8"));
        return isFile(said) ? [[name, said]] : [];
      } finally {
        closeSync(fd);
      }
    } catch {
      // It has just gone, or isn't written yet.
      return [];
    }
  });
}

const ask = (open: Open): Promise<Response> => fetch(`http://127.0.0.1:${open.port}/api/inspector`, { headers: { [KEY_HEADER]: open.key }, signal: AbortSignal.timeout(5000), redirect: "error" });
const isThere = (open: Open): Promise<boolean> => ask(open).then((r) => r.ok, (e: unknown) => (e as Error).name === "TimeoutError");

/** The open previews of this very folder or file. "other": one that another version of the kit shows. */
export async function previewsOf(theme: string): Promise<(Preview | "other")[]> {
  const at = await realpath(theme).catch(() => null);
  if (!at) return [];
  const mine = filesIn(folderOfPreviews()).filter(([, open]) => open.theme === at);
  const all = await Promise.all(
    mine.map(async ([, open]): Promise<Preview | "other" | null> => {
      const res = await ask(open).catch(() => null);
      if (!res?.ok) return null;
      const said: unknown = await res.json().catch(() => null);
      return isPreview(said) ? said : "other";
    }),
  );
  return all.filter((p) => p !== null);
}
