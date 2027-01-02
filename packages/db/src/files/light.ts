import { and } from "@prisma/orm-postgres/orm-client";
import { db, type Db } from "../client";
import { addAll, count, plus, startsWith } from "../query";
import { sql } from "../sql";
import { AssetError } from "./error";
import { holdPath } from "./hold";
import { find, places } from "./places";
import { seal, unseal } from "./seal";

// A large picture gets a light copy for looking at: narrower, and without loss. The original
// stays as it is, and is what people open, download and print. The worker draws the copies
// (apps/worker/src/light.ts). Until there is one, or when there can't be, the original is shown.
//
// A copy lies beside its original, encrypted the same way, and is deleted with it. It isn't an
// upload: backups and locked engagements leave it out, and it is made again when somebody looks.

/** A smaller file loads quickly as it is. */
const WORTH_IT = 256 * 1024;
/** A copy that isn't clearly smaller than its original is of no use. */
const SMALLER = 0.7;
/** One that stops Chrome isn't tried for ever. */
const TRIES = 2;
const AGAIN_MS = 5 * 60_000;

interface Original {
  path: string;
  size: number;
}

const LIGHT = ".light";
/** Where the copy of a picture goes, or null for what never gets one: a GIF can move, and a drawing is small. */
export const lightPath = (path: string): string | null => (/^(?:evidence|image|inventory)\/.+\.(?:png|jpg|webp)$/.test(path) ? path.replace(/\.\w+$/, LIGHT) : null);

export const canHaveLight = ({ path, size }: Original): boolean => size >= WORTH_IT && !!lightPath(path);

/** Asks the worker for a copy. Once is enough. */
export async function askForLight(original: Original): Promise<void> {
  if (canHaveLight(original)) await addAll(db, "LightCopy", [{ path: original.path }], { skip: true });
}

/** Whether a picture has a copy. The first time somebody looks at one that was there before, the worker is asked for it. */
export async function hasLight(original: Original): Promise<boolean> {
  if (!canHaveLight(original)) return false;
  const copy = await db.LightCopy.first({ path: original.path });
  if (!copy) await askForLight(original);
  return copy?.status === "made";
}

/** The copy, or null when it is gone or can't be read any more. Then it is made again. */
export async function readLight(path: string): Promise<Buffer | null> {
  const at = lightPath(path)!;
  const stored = await find(places(), at);
  try {
    if (stored) return unseal(at, stored);
  } catch (e) {
    if (!(e instanceof AssetError)) throw e;
  }
  await db.LightCopy.where({ path, status: "made" }).updateAndCount({ status: "waiting", tries: 0 });
  return null;
}

/**
 * A job when pictures wait for their copy. There is only ever one, so no two workers
 * draw the same picture, and a small server never draws several at once.
 */
export async function queueLightCopies(db: Db, now = new Date()): Promise<number> {
  return db.run(sql`
    INSERT INTO "Job" (id, type, payload, "maxAttempts", "runAfter", "createdAt")
    SELECT 'pictures', 'pictures', '{}', 1, ${now}, ${now} WHERE EXISTS (SELECT 1 FROM "LightCopy" WHERE status = 'waiting')
    ON CONFLICT (id) DO UPDATE
      SET status = 'queued', attempts = 0, "runAfter" = EXCLUDED."runAfter", "createdAt" = EXCLUDED."createdAt", error = NULL, "finishedAt" = NULL
      WHERE "Job".status = 'done' OR ("Job".status = 'failed' AND "Job"."finishedAt" < ${new Date(now.getTime() - AGAIN_MS)})`);
}

/** The next picture that waits. One that was tried before comes after the others. */
export async function nextLight(db: Db): Promise<string | null> {
  await db.LightCopy.where((c) => and(c.status.eq("waiting"), c.tries.gte(TRIES))).updateAndCount({ status: "none" });
  return (await db.LightCopy.where({ status: "waiting" }).orderBy([(c) => c.tries.asc(), (c) => c.createdAt.asc()]).select("path").first())?.path ?? null;
}

/** Before it is drawn. */
export const countTry = (db: Db, path: string) => db.LightCopy.where({ path }).updateAndCount((c) => ({ tries: plus(c.tries, 1) }));

/** Keeps a copy when it is worth it. Returns whether it was. Without one, the original is shown from now on. */
export async function keepLight(db: Db, path: string, copy: Buffer | null): Promise<boolean> {
  const at = lightPath(path)!;
  return db.transaction(
    async (tx) => {
      await holdPath(tx, path);
      const original = await tx.Asset.where({ path }).select("size").first();
      if (!original) {
        // Deleted while the copy was drawn.
        await tx.LightCopy.where({ path }).deleteAndCount();
        return false;
      }
      const made = !!copy && copy.length <= original.size * SMALLER;
      if (made) await places().main.write(at, seal(at, copy));
      await tx.LightCopy.where({ path }).updateAndCount({ status: made ? "made" : "none", size: made ? copy.length : 0 });
      return made;
    },
    { timeout: 60_000 },
  );
}

/** With the original, by whoever holds its path. */
export async function removeLight(tx: Db, path: string): Promise<void> {
  const at = lightPath(path);
  if (!at) return;
  await tx.LightCopy.where({ path }).deleteAndCount();
  const { main, before } = places();
  await main.remove(at);
  await before?.remove(at);
}

/** After a copy was moved to the bucket: its original may have been deleted before the copy was there. */
export async function tidyLight(db: Db, at: string, remove: (path: string) => Promise<void>): Promise<void> {
  const stem = at.slice(0, -LIGHT.length + 1);
  const original = await db.Asset.where((a) => startsWith(a.path, stem)).select("path").first();
  await db.transaction(
    async (tx) => {
      if (original) await holdPath(tx, original.path);
      if (!(await count(tx.Asset.where((a) => startsWith(a.path, stem))))) await remove(at);
    },
    { timeout: 60_000 },
  );
}

export const isLight = (path: string) => path.endsWith(LIGHT);
