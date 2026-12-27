import { getPrisma } from "../client";
import type { Prisma, PrismaClient } from "../generated/client";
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
export const lightPath = (path: string): string | null => (/^(?:evidence|image)\/.+\.(?:png|jpg|webp)$/.test(path) ? path.replace(/\.\w+$/, LIGHT) : null);

export const canHaveLight = ({ path, size }: Original): boolean => size >= WORTH_IT && !!lightPath(path);

/** Asks the worker for a copy. Once is enough. */
export async function askForLight(original: Original): Promise<void> {
  if (canHaveLight(original)) await getPrisma().lightCopy.createMany({ data: { path: original.path }, skipDuplicates: true });
}

/** Whether a picture has a copy. The first time somebody looks at one that was there before, the worker is asked for it. */
export async function hasLight(original: Original): Promise<boolean> {
  if (!canHaveLight(original)) return false;
  const copy = await getPrisma().lightCopy.findUnique({ where: { path: original.path } });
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
  await getPrisma().lightCopy.updateMany({ where: { path, status: "made" }, data: { status: "waiting", tries: 0 } });
  return null;
}

/**
 * A job when pictures wait for their copy. There is only ever one, so no two workers
 * draw the same picture, and a small server never draws several at once.
 */
export async function queueLightCopies(prisma: PrismaClient, now = new Date()): Promise<number> {
  return prisma.$executeRaw`
    INSERT INTO "Job" (id, type, payload, "maxAttempts", "runAfter", "createdAt")
    SELECT 'pictures', 'pictures', '{}', 1, ${now}, ${now} WHERE EXISTS (SELECT 1 FROM "LightCopy" WHERE status = 'waiting')
    ON CONFLICT (id) DO UPDATE
      SET status = 'queued', attempts = 0, "runAfter" = EXCLUDED."runAfter", "createdAt" = EXCLUDED."createdAt", error = NULL, "finishedAt" = NULL
      WHERE "Job".status = 'done' OR ("Job".status = 'failed' AND "Job"."finishedAt" < ${new Date(now.getTime() - AGAIN_MS)})`;
}

/** The next picture that waits. One that was tried before comes after the others. */
export async function nextLight(prisma: PrismaClient): Promise<string | null> {
  await prisma.lightCopy.updateMany({ where: { status: "waiting", tries: { gte: TRIES } }, data: { status: "none" } });
  return (await prisma.lightCopy.findFirst({ where: { status: "waiting" }, orderBy: [{ tries: "asc" }, { createdAt: "asc" }], select: { path: true } }))?.path ?? null;
}

/** Before it is drawn. */
export const countTry = (prisma: PrismaClient, path: string) => prisma.lightCopy.updateMany({ where: { path }, data: { tries: { increment: 1 } } });

/** Keeps a copy when it is worth it. Returns whether it was. Without one, the original is shown from now on. */
export async function keepLight(prisma: PrismaClient, path: string, copy: Buffer | null): Promise<boolean> {
  const at = lightPath(path)!;
  return prisma.$transaction(
    async (tx) => {
      await holdPath(tx, path);
      const original = await tx.asset.findFirst({ where: { path }, select: { size: true } });
      if (!original) {
        // Deleted while the copy was drawn.
        await tx.lightCopy.deleteMany({ where: { path } });
        return false;
      }
      const made = !!copy && copy.length <= original.size * SMALLER;
      if (made) await places().main.write(at, seal(at, copy));
      await tx.lightCopy.updateMany({ where: { path }, data: { status: made ? "made" : "none" } });
      return made;
    },
    { timeout: 60_000 },
  );
}

/** With the original, by whoever holds its path. */
export async function removeLight(tx: Prisma.TransactionClient, path: string): Promise<void> {
  const at = lightPath(path);
  if (!at) return;
  await tx.lightCopy.deleteMany({ where: { path } });
  const { main, before } = places();
  await main.remove(at);
  await before?.remove(at);
}

/** After a copy was moved to the bucket: its original may have been deleted before the copy was there. */
export async function tidyLight(prisma: PrismaClient, at: string, remove: (path: string) => Promise<void>): Promise<void> {
  const stem = at.slice(0, -LIGHT.length + 1);
  const original = await prisma.asset.findFirst({ where: { path: { startsWith: stem } }, select: { path: true } });
  await prisma.$transaction(
    async (tx) => {
      if (original) await holdPath(tx, original.path);
      if (!(await tx.asset.count({ where: { path: { startsWith: stem } } }))) await remove(at);
    },
    { timeout: 60_000 },
  );
}

export const isLight = (path: string) => path.endsWith(LIGHT);
