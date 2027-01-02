import { z } from "zod";
import { mergePreview, otherOf, refShort } from "../../../../../utils/inventory/merge";

const query = z.object({
  with: z.string().min(1).max(64),
  /** Which of the two stays. */
  keep: z.enum(["this", "other"]).default("this"),
});

/** What comes together when these two become one, and which values will count. Nothing is changed. */
export default defineEventHandler(async (event) => {
  const { user, asset } = await requireAsset(event, param(event), "review");
  const q = queryValid(event, query);
  const other = await otherOf(user, asset, q.with);
  const [kept, gone] = q.keep === "this" ? [asset, other] : [other, asset];
  return { kept: refShort(kept), gone: refShort(gone), ...(await mergePreview(user, kept, gone, await byPerson(user))) };
});
