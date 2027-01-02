import { randomBytes } from "node:crypto";
import { constants } from "node:fs";
import { access, readdir, rm, rmdir, stat } from "node:fs/promises";
import { join, relative, sep } from "node:path";
import { PART, folder, fromWorkspace, isGone, type FilePlace } from "../files/places";
import { bucket, bucketSettings, s3Settings } from "../files/s3";
import { BackupError } from "./error";

// Where backups go: a folder or a bucket of their own, never part of the place
// for uploads. The worker and the commands read these settings; the web app has
// no use for them.

export interface BackupPlace extends FilePlace {
  kind: "folder" | "bucket";
  /** For people, without anything secret. */
  label: string;
  /** The paths of the files in this folder of it, however deep. */
  list(under: string): Promise<string[]>;
  /** How many bytes they are together. */
  size(under: string): Promise<number>;
  /** Throws when backups can't go there at all. */
  ready(): Promise<void>;
  /** Only for a folder. In a bucket, Flawtrail's key isn't meant to be able to delete, and the bucket's own rules do it. */
  tidy?(): Promise<void>;
}

export interface BackupSettings {
  place: BackupPlace;
  /** Minutes after midnight, on this server's clock. */
  at: number;
  days: number;
  weeks: number;
  sameBucket: boolean;
}

type Env = Record<string, string | undefined>;

export const BACKUP_DEFAULTS = { time: "02:00", days: 7, weeks: 4 };

/** Null when backups aren't set up. Throws when something in the settings is wrong; never names a secret. */
export function backupSettings(env: Env = process.env): BackupSettings | null {
  const get = (name: string) => env[name]?.trim() ?? "";
  const s3 = bucketSettings(env, { names: "BACKUP_S3_", rights: "read, write and list", what: "Backups are to go", otherwise: "to use the folder in BACKUP_DIR" });
  const dir = get("BACKUP_DIR");
  if (!s3 && !dir) return null;
  if (s3 && dir) throw new BackupError("BACKUP_DIR and the BACKUP_S3_ settings are both set. Choose one of them.");
  // Everybody knows the example, and a stand-in may be another one tomorrow.
  const key = process.env.SECRETS_KEY ?? "";
  if (key.length < 32 || key.startsWith("change-me")) throw new BackupError("Set SECRETS_KEY in .env first: backups are encrypted with it.");

  const time = get("BACKUP_TIME") || BACKUP_DEFAULTS.time;
  const [, hours, minutes] = /^([01]?\d|2[0-3]):([0-5]\d)$/.exec(time) ?? [];
  if (!hours) throw new BackupError("BACKUP_TIME isn't a time like 02:00.");
  const number = (name: string, otherwise: number, min: number, max: number) => {
    const n = get(name) ? Number(get(name)) : otherwise;
    if (!Number.isInteger(n) || n < min || n > max) throw new BackupError(`${name} isn't a whole number from ${min} to ${max}.`);
    return n;
  };
  const uploads = s3Settings(env);
  return {
    place: s3 ? inBucket(s3) : inFolder(fromWorkspace(dir), get("BACKUP_DIR_ON_HOST")),
    at: Number(hours) * 60 + Number(minutes),
    days: number("BACKUP_KEEP_DAYS", BACKUP_DEFAULTS.days, 1, 365),
    weeks: number("BACKUP_KEEP_WEEKS", BACKUP_DEFAULTS.weeks, 1, 520),
    sameBucket: !!s3 && !!uploads && s3.endpoint.host === uploads.endpoint.host && s3.bucket === uploads.bucket,
  };
}

function inBucket(s3: NonNullable<ReturnType<typeof bucketSettings>>): BackupPlace {
  const files = bucket(s3);
  return { ...files, kind: "bucket", label: `${s3.bucket}${s3.prefix ? `/${s3.prefix}` : ""} on ${s3.endpoint.host}`, ready: async () => void (await files.head("ready", 1)) };
}

/** `shown`: the same folder as people know it, when this runs in a container. */
export function inFolder(root: string, shown = ""): BackupPlace {
  const files = folder(root, "The folder for backups");
  const everything = async (under: string) => {
    try {
      const all = await readdir(join(root, under), { recursive: true, withFileTypes: true });
      return all.map((d) => ({ dir: d.isDirectory(), path: relative(root, join(d.parentPath, d.name)).split(sep).join("/") }));
    } catch (e) {
      if (isGone(e)) return [];
      throw new BackupError(`The folder for backups didn't list its files (${(e as NodeJS.ErrnoException).code}).`, { cause: e });
    }
  };
  return {
    ...files,
    kind: "folder",
    label: shown || root,
    list: async (under) => (await everything(under)).filter((f) => !f.dir && !PART.test(f.path)).map((f) => f.path),
    async size(under) {
      let all = 0;
      for (const f of await everything(under)) if (!f.dir) all += (await stat(join(root, f.path)).catch(() => null))?.size ?? 0;
      return all;
    },
    ready: () =>
      answers(root, async () => {
        // Not made here, and its rights aren't changed: when a disk or a share isn't connected, the backups would silently go somewhere else.
        const there = await stat(root).catch(() => null);
        if (!there?.isDirectory()) throw new BackupError("The folder in BACKUP_DIR isn't there. Make it, or connect the disk it is on.");
        await access(root, constants.W_OK).catch(() => {
          throw new BackupError(`Flawtrail can't write in the folder in BACKUP_DIR. Is the disk it is on connected? If so, give the folder to the user Flawtrail runs as${process.getuid ? ` (${process.getuid()})` : ""}.`);
        });
      }),
    async tidy() {
      const dayAgo = Date.now() - 86_400_000;
      // Only what is Flawtrail's: a disk can have folders at its top that nobody else may open.
      const all = (await Promise.all([...SHELVES, UPLOADS].map(everything))).flat();
      for (const { path } of all.filter((f) => PART.test(f.path))) {
        const { mtimeMs } = await stat(join(root, path)).catch(() => ({ mtimeMs: Infinity }));
        if (mtimeMs < dayAgo) await rm(join(root, path), { force: true });
      }
      // The deepest first. rmdir refuses when something is in it.
      for (const { path } of all.filter((f) => f.dir && KNOWN.test(f.path)).reverse()) await rmdir(join(root, path)).catch(() => undefined);
    },
  };
}

const ANSWER_MS = 10_000;
const asked = new Map<string, Promise<void>>();

/** A share whose server is gone can keep a question waiting forever. So everybody shares one question, and nobody waits for it longer than this. */
export async function answers(root: string, ask: () => Promise<void>, ms = ANSWER_MS): Promise<void> {
  let question = asked.get(root);
  if (!question) {
    question = ask().finally(() => asked.delete(root));
    asked.set(root, question);
    // It can fail after everybody stopped waiting.
    question.catch(() => undefined);
  }
  let timer: NodeJS.Timeout | undefined;
  const silent = new Promise<never>((_, no) => {
    timer = setTimeout(() => no(new BackupError("The folder in BACKUP_DIR doesn't answer. Is the server or the disk it is on still there?")), ms);
  });
  try {
    await Promise.race([question, silent]);
  } finally {
    clearTimeout(timer);
  }
}

/** daily and weekly: the first backup of a week is kept longer. before-restore: what a restore replaced. */
export const SHELVES = ["daily", "weekly", "before-restore"] as const;
export type Shelf = (typeof SHELVES)[number];
/** Encrypted copies of the uploads, shared by all backups, in a folder for each SECRETS_KEY. */
export const UPLOADS = "uploads";
/** Its other files are of no concern here. */
const KNOWN = new RegExp(`^(${[...SHELVES, UPLOADS].join("|")})/`);

/** The file that is written last. A backup without it was never finished. */
export const CONTENTS = "contents";

export interface Found {
  shelf: Shelf;
  /** When it was made (UTC), and four random characters: "2026-12-24-020004-9f3a". */
  name: string;
  finished: boolean;
  files: string[];
}

const NAME = /^\d{4}-\d{2}-\d{2}-\d{6}-[0-9a-f]{4}$/;
export const newName = (now: Date) => `${now.toISOString().slice(0, 19).replace("T", "-").replaceAll(":", "")}-${randomBytes(2).toString("hex")}`;
/** What all of it takes up. */
export async function placeSize(place: BackupPlace): Promise<number> {
  let all = 0;
  for (const folder of [...SHELVES, UPLOADS]) all += await place.size(folder);
  return all;
}
export const madeAt = (name: string) => new Date(name.replace(/^(\d{4}-\d{2}-\d{2})-(\d{2})(\d{2})(\d{2})-.*/, "$1T$2:$3:$4Z"));
export const pathOf = (b: Pick<Found, "shelf" | "name">) => `${b.shelf}/${b.name}`;

/** Every backup that is there, the newest first. */
export async function listBackups(place: BackupPlace): Promise<Found[]> {
  const found = new Map<string, Found>();
  for (const shelf of SHELVES) {
    for (const path of await place.list(shelf)) {
      const [, name = "", file = "", deeper] = path.split("/");
      if (!NAME.test(name) || !file || deeper !== undefined) continue;
      const key = `${shelf}/${name}`;
      if (!found.has(key)) found.set(key, { shelf, name, finished: false, files: [] });
      const b = found.get(key)!;
      b.files.push(path);
      if (file === CONTENTS) b.finished = true;
    }
  }
  return [...found.values()].sort((a, b) => (a.name < b.name ? 1 : -1));
}
