import { LIGHT_WIDTH } from "@flawtrail/core";
import { canHaveLight, hasLight } from "@flawtrail/db";
import { z } from "zod";
import { imageTaken, requireImage, sendImageFile, shownFile } from "../../../../utils/inventory/images";

const query = z.object({ w: z.string().optional(), download: z.enum(["1"]).optional() });

/** The picture as everybody sees it, without what was blacked out. /api/assets refuses these files. */
export default defineEventHandler(async (event) => {
  const { user, image, asset } = await requireImage(event);
  const q = queryValid(event, query);
  const file = await db.Asset.first({ id: shownFile(image) });
  if (!file) throw sayError(404, "missing.screenshot");
  if (q.download) await imageTaken(event, user, asset);
  const light = q.w === String(LIGHT_WIDTH) && canHaveLight(file) && (await hasLight(file)) ? await readLightCopy(file.path) : null;
  // Somebody else may sit at this browser by now, and something in it may be blacked out since: it asks each time.
  const tag = `"${file.id}${light ? "-light" : ""}${user.outside ? "-clean" : ""}"`;
  setResponseHeaders(event, { "Cache-Control": "private, no-cache", ETag: tag });
  if (getHeader(event, "if-none-match") === tag) return sendNoContent(event, 304);
  return sendImageFile(event, user, asset, file, light ?? (await readAsset(file.path)), !!q.download);
});
