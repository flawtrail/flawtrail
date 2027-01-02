import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, open, readFile, readdir, rename, rm, rmdir, stat, statfs } from "node:fs/promises";
import { dirname, isAbsolute, join, resolve, sep } from "node:path";
import { AssetError } from "./error";
import { bucket, s3Settings } from "./s3";

/** Somewhere files are kept. What goes in is encrypted already (seal.ts). */
export interface FilePlace {
  /** null when there is no such file. */
  read(path: string): Promise<Buffer | null>;
  /** The first bytes, which say that it is there and how it was stored. */
  head(path: string, bytes: number): Promise<Buffer | null>;
  /** Replaces a file as a whole: nobody ever reads half of one. `check` gets what was stored, and throws when it isn't right. */
  write(path: string, data: Buffer, check?: (stored: Buffer | null) => void): Promise<void>;
  remove(path: string): Promise<void>;
}

/** A folder from the settings. A relative path is taken from the workspace root, so every app finds the same one. */
export function fromWorkspace(dir: string): string {
  // resolve() also drops a trailing slash, which the check in folder() can't take.
  if (isAbsolute(dir)) return resolve(dir);
  let base = process.cwd();
  for (let d = base; ; ) {
    if (existsSync(join(d, "pnpm-workspace.yaml"))) {
      base = d;
      break;
    }
    const up = dirname(d);
    if (up === d) break;
    d = up;
  }
  return resolve(base, dir);
}

const codeOf = (e: unknown) => (e as NodeJS.ErrnoException).code ?? "";
const failedIn = (name: string) => (what: string, e: unknown) => new AssetError(503, `${name} didn't ${what}${codeOf(e) && ` (${codeOf(e)})`}.`, { cause: e });
export const isGone = (e: unknown) => ["ENOENT", "ENOTDIR"].includes(codeOf(e));

const KINDS = ["image", "font", "logo", "pdf", "docx", "evidence", "locked", "inventory", "scan"];
/** kind / start of the hash / sha256 of the original content . ending */
export const ASSET_PATH = new RegExp(`^(${KINDS.join("|")})/[0-9a-f]{2}/[0-9a-f]{64}\\.[a-z0-9]{2,5}$`);
export const PART = /\.[0-9a-f-]{36}\.part$/;

/** Windows refuses for as long as somebody reads the file that is there. */
async function replace(from: string, to: string): Promise<void> {
  for (let tries = 1; ; tries++) {
    try {
      return await rename(from, to);
    } catch (e) {
      if (tries === 20 || !["EPERM", "EACCES", "EBUSY"].includes(codeOf(e))) throw e;
      await new Promise((r) => setTimeout(r, 10 + Math.random() * 20));
    }
  }
}

export interface Folder extends FilePlace {
  /** The paths of the uploads in it. */
  list(): AsyncGenerator<string>;
  /** Removes half-written files that a server left when it was stopped. */
  tidy(): Promise<void>;
  /** Removes the folders that have nothing in them. Not while files are still added. */
  removeEmpty(): Promise<void>;
}

export function folder(root: string, name = "The folder for uploads"): Folder {
  const failed = failedIn(name);
  const at = (path: string) => {
    const abs = resolve(root, path);
    if (!abs.startsWith(root + sep)) throw new AssetError(400, "Bad path");
    return abs;
  };
  /** The folders that files are in, two levels down, with their names. */
  async function* folders() {
    for (const kind of KINDS) {
      for (const start of await names(join(root, kind))) yield { path: `${kind}/${start}`, files: await names(join(root, kind, start)) };
    }
  }
  const names = async (dir: string) => {
    try {
      return await readdir(dir);
    } catch (e) {
      if (isGone(e)) return [];
      throw failed("list its files", e);
    }
  };
  return {
    async read(path) {
      try {
        return await readFile(at(path));
      } catch (e) {
        if (isGone(e)) return null;
        throw e instanceof AssetError ? e : failed("give a file back", e);
      }
    },
    async head(path, bytes) {
      try {
        const file = await open(at(path));
        try {
          const { buffer, bytesRead } = await file.read(Buffer.alloc(bytes), 0, bytes, 0);
          return buffer.subarray(0, bytesRead);
        } finally {
          await file.close();
        }
      } catch (e) {
        if (isGone(e)) return null;
        throw e instanceof AssetError ? e : failed("give a file back", e);
      }
    },
    async write(path, data, check) {
      const to = at(path);
      const part = `${to}.${randomUUID()}.part`;
      try {
        await mkdir(dirname(to), { recursive: true });
        const file = await open(part, "wx");
        try {
          await file.writeFile(data);
          // On the disk before it takes the place of another.
          await file.sync();
        } finally {
          await file.close();
        }
        check?.(await readFile(part));
        await replace(part, to);
      } catch (e) {
        await rm(part, { force: true }).catch(() => undefined);
        throw e instanceof AssetError ? e : failed("take a file", e);
      }
    },
    async remove(path) {
      try {
        await rm(at(path), { force: true });
      } catch (e) {
        throw e instanceof AssetError ? e : failed("delete a file", e);
      }
    },
    async *list() {
      for await (const { path, files } of folders()) for (const name of files) if (ASSET_PATH.test(`${path}/${name}`)) yield `${path}/${name}`;
    },
    async tidy() {
      const dayAgo = Date.now() - 86_400_000;
      for await (const { path, files } of folders()) {
        for (const name of files.filter((n) => PART.test(n))) {
          const abs = join(root, path, name);
          const { mtimeMs } = await stat(abs).catch(() => ({ mtimeMs: Infinity }));
          if (mtimeMs < dayAgo) await rm(abs, { force: true });
        }
      }
    },
    async removeEmpty() {
      // rmdir refuses when something is in it.
      for await (const { path, files } of folders()) if (!files.length) await rmdir(join(root, path)).catch(() => undefined);
      for (const kind of KINDS) await rmdir(join(root, kind)).catch(() => undefined);
    },
  };
}

let root: string | null = null;

/** UPLOADS_DIR */
const uploadsRoot = (): string => (root ??= fromWorkspace(process.env.UPLOADS_DIR || "./.data/uploads"));

export interface Places {
  /** Where files go. */
  main: FilePlace;
  /** With a bucket: the folder, for files that haven't been moved from it yet. */
  before: Folder | null;
  /** The folder, whichever of the two it is. */
  folder: Folder;
}

/** Throws when the settings for a bucket aren't complete. */
export function places(): Places {
  const s3 = s3Settings(process.env);
  const disk = folder(uploadsRoot());
  return s3 ? { main: bucket(s3), before: disk, folder: disk } : { main: disk, before: null, folder: disk };
}

/** How full the disk with the uploads is. Null when they are in a bucket, or when nobody can tell. */
export async function disk(): Promise<{ free: number; total: number } | null> {
  if (s3Settings(process.env)) return null;
  const missing = (e: NodeJS.ErrnoException) => (e.code === "ENOENT" ? undefined : null);
  let dir = uploadsRoot();
  let at = await statfs(dir).catch(missing);
  // The folder is made with the first upload. Until then it is the disk of the folder it will be in.
  while (at === undefined && dirname(dir) !== dir) at = await statfs((dir = dirname(dir))).catch(missing);
  return at && at.blocks > 0 ? { free: at.bavail * at.bsize, total: at.blocks * at.bsize } : null;
}

/** From wherever it is. */
export async function find(from: Places, path: string): Promise<Buffer | null> {
  const stored = (await from.main.read(path)) ?? (await from.before?.read(path)) ?? null;
  // It may have moved between the two looks.
  return stored ?? (from.before ? from.main.read(path) : null);
}
