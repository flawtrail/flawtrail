import type { PrismaClient } from "../generated/client";
import { removeUnneededFile } from "../storage";
import { AssetError } from "./error";
import { isLight, tidyLight } from "./light";
import { places, type Places } from "./places";
import { HEAD_BYTES, opened, unseal } from "./seal";

// `pnpm files:move`: moves the uploads that are still in the folder to the
// bucket. Works while the app is in use, and can be stopped anywhere and started
// again: a file goes from the folder only after its copy was read back.

export interface FilesMoved {
  moved: number;
  /** In the database, but in neither place. */
  missing: string[];
  /** Left where they were. */
  problems: { path: string; why: string }[];
}

const AT_ONCE = 4;
/** So many failures of the storage itself in a row, and it is down: going on would only take hours. */
const GIVE_UP = 12;

export async function moveFiles(prisma: PrismaClient, at: Places = places(), onProgress: (done: number, all: number) => void = () => undefined): Promise<FilesMoved> {
  const known = new Set((await prisma.asset.groupBy({ by: ["path"] })).map((a) => a.path));
  const paths = new Set(known);
  // What no record mentions (from a deleted engagement, say) may hold just as much.
  if (at.before) for await (const path of at.before.list()) paths.add(path);

  const result: FilesMoved = { moved: 0, missing: [], problems: [] };
  let done = 0;
  let failing = 0;

  async function one(path: string) {
    const what = await moveFile(at, path);
    if (what === "there") return;
    const recorded = (await prisma.asset.count({ where: { path } })) > 0;
    if (what === "moved") {
      result.moved++;
      // Deleted meanwhile, perhaps before there was a copy to delete.
      if (isLight(path)) await tidyLight(prisma, path, at.main.remove);
      else if (known.has(path) && !recorded) await prisma.$transaction((tx) => removeUnneededFile(tx, path), { timeout: 60_000 });
    } else if (recorded) result.missing.push(path);
  }

  const todo = paths.values();
  const work = async () => {
    for (const path of todo) {
      if (failing >= GIVE_UP) return;
      try {
        await one(path);
        failing = 0;
      } catch (e) {
        if (!(e instanceof AssetError)) throw e;
        failing = e.status === 503 ? failing + 1 : 0;
        result.problems.push({ path, why: e.message });
      }
      onProgress(++done, paths.size);
    }
  };
  await Promise.all(Array.from({ length: AT_ONCE }, work));
  if (failing >= GIVE_UP) throw new AssetError(503, `Stopped after ${done} of ${paths.size} files. ${result.problems.at(-1)!.why}`);
  await at.folder.tidy();
  await at.before?.removeEmpty();
  return result;
}

async function moveFile({ main, before }: Places, path: string): Promise<"moved" | "there" | "missing"> {
  // The folder first: another run may move it between the two looks.
  const stored = await before?.read(path);
  if (!stored) return (await main.head(path, HEAD_BYTES)) ? "there" : "missing";
  const copy = await main.read(path);
  // There may be a good one already, when this was stopped before the one in the folder went.
  if (!copy || !opened(path, copy)) {
    // Throws when it can't be read, which says why.
    unseal(path, stored);
    await main.write(path, stored, (written) => {
      if (!written?.equals(stored)) throw new AssetError(500, "The copy isn't the same as the original.");
    });
  }
  await before!.remove(path);
  return "moved";
}

/** Whether `pnpm files:move` has something to do, for a hint. Cheap: only looks whether the folder has a file. */
export async function filesToMove(): Promise<boolean> {
  const { before } = places();
  return !!before && !(await before.list().next()).done;
}
