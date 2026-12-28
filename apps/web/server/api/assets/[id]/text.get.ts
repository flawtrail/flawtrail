import { fileShape } from "@flawtrail/core";
import { decodeText } from "@flawtrail/plugin-kit";

// A text file that is evidence, to read in the app: its start, as words in JSON.
// The file itself only ever leaves as a download ([id].get.ts).
export default defineEventHandler(async (event) => {
  const user = await requireUser(event);
  const asset = await prisma.asset.findUnique({ where: { id: param(event) } });
  if (asset?.kind !== "evidence" || fileShape(asset.mime) !== "text" || !(await mayReadEvidence(asset, user, null))) throw sayError(404, "missing.file");
  setResponseHeader(event, "Cache-Control", "private, no-store");
  const text = decodeText(await readAsset(asset.path));
  return { text: text.slice(0, TEXT_SHOWN), more: text.length > TEXT_SHOWN };
});
