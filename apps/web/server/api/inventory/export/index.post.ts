import { EXPORT_FORMATS } from "@flawtrail/core/inventory";
import { z } from "zod";
import { exportLimit, exportOf, exportSaid, sendExport } from "../../../utils/inventory/export";
import { targetsOf } from "../../../utils/inventory/targets";

const body = z.object({ ids: z.array(z.string().max(64)).min(1).max(1000), format: z.enum(EXPORT_FORMATS) });

/** One asset, or those that were ticked, as a file. So many ids don't fit in an address, which is why this is a POST. */
export default defineEventHandler(async (event) => {
  const user = await requireInventory(event, "export");
  const { ids, format } = await readValid(event, body);
  await exportLimit(event, user);
  const x = await exportOf(user, await targetsOf(user, { ids }), format);
  await recordActivity(event, { actor: user, ...(await exportSaid(x)) });
  await sendExport(event, x);
});
