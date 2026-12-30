import { EXPORT_FORMATS } from "@flawtrail/core/inventory";
import { z } from "zod";
import { exportLimit, exportOf, exportSaid, sendExport } from "../../../utils/inventory/export";
import { targetsOf } from "../../../utils/inventory/targets";

const query = filterSchema.extend({ customer: z.string().min(1).max(64), format: z.enum(EXPORT_FORMATS) });

/** All that a list shows, as a file. The browser saves it while it comes, however many there are. */
export default defineEventHandler(async (event) => {
  askedForByPerson(event);
  const user = await requireInventory(event, "export");
  const { customer, format, ...filters } = queryValid(event, query);
  await exportLimit(event, user);
  const x = await exportOf(user, await targetsOf(user, { customer, filters }), format);
  await recordActivity(event, { actor: user, ...(await exportSaid(x, filters)) });
  await sendExport(event, x);
});
