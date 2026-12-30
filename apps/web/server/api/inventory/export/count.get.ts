import { EXPORT_FORMATS } from "@flawtrail/core/inventory";
import { z } from "zod";
import { exportOf } from "../../../utils/inventory/export";
import { targetsOf } from "../../../utils/inventory/targets";

const query = filterSchema.extend({ customer: z.string().min(1).max(64), format: z.enum(EXPORT_FORMATS) });

/** What would be in the file. The page asks before the browser downloads it: that couldn't say why there is nothing in it. */
export default defineEventHandler(async (event) => {
  const user = await requireInventory(event, "export");
  const { customer, format, ...filters } = queryValid(event, query);
  const { count, left } = await exportOf(user, await targetsOf(user, { customer, filters }), format);
  return { count, left };
});
