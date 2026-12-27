import { LIGHT_WIDTH } from "@flawtrail/core";
import { AssetError, countTry, imageSize, keepLight, nextLight, readAssetFile, sniffMime, type PrismaClient } from "@flawtrail/db";
import { log } from "./log";
import { MAX_PIXELS, withPainter, type Painter } from "./pictures";

// Light copies of large pictures, for looking at (packages/db/src/files/light.ts). One
// picture at a time, and a new page of Chrome now and then, so that it doesn't fill its memory.

const AT_ONCE = 20;

/** A copy would stand still. */
export function moves(data: Buffer, mime: string): boolean {
  if (mime === "image/webp") return data.toString("latin1", 12, 16) === "VP8X" && (data[20]! & 2) > 0;
  return mime === "image/png" && data.subarray(0, Math.max(0, data.indexOf("IDAT"))).includes("acTL");
}

/** Draws what waits. Returns how many pictures got a copy, and how many don't need one or can't have one. */
export async function makeLightCopies(prisma: PrismaClient, paint: typeof withPainter = withPainter): Promise<{ made: number; without: number }> {
  const count = { made: 0, without: 0 };
  const some = async (painter: Painter) => {
    for (let i = 0; i < AT_ONCE; i++) {
      const path = await nextLight(prisma);
      if (!path) return false;
      count[(await one(prisma, path, painter)) ? "made" : "without"]++;
    }
    return true;
  };
  while (await paint(some));
  if (count.made) log.info("light copies made", count);
  return count;
}

async function one(prisma: PrismaClient, path: string, painter: Painter): Promise<boolean> {
  const original = await readAssetFile(path).catch((e: unknown) => {
    // Gone, or can't be opened. A storage that doesn't answer is tried again later.
    if (e instanceof AssetError && e.status !== 503) return null;
    throw e;
  });
  const mime = original && sniffMime(original);
  const size = mime && imageSize(original, mime);
  if (!size || size.width * size.height > MAX_PIXELS || moves(original, mime)) return keepLight(prisma, path, null);
  await countTry(prisma, path);
  return keepLight(prisma, path, (await painter.light({ mime, data: original }, LIGHT_WIDTH))?.data ?? null);
}
