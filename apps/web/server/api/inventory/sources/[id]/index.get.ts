import { and, everything, or } from "@flawtrail/db";
import { z } from "zod";
import { requireSource, runsOf, runsOnPage, sourcesOnPage, theirInventories } from "../../../../utils/inventory/sources";

const query = z.object({ customer: z.string().min(1).max(64), before: z.string().max(80).optional() });
const PAGE = 25;

/** One source, and all that it sent to the inventories that they can open. */
export default defineEventHandler(async (event) => {
  const user = await requireInventory(event, "inside");
  const q = queryValid(event, query);
  const customerId = await requireInventoryOf(user, q.customer);
  const source = await requireSource(user, param(event));
  const [at, id] = q.before?.split(" ") ?? [];
  const from = at && !Number.isNaN(Date.parse(at)) ? new Date(at) : null;
  const these = await theirInventories(user);
  const rows = await db.InventoryRun.where({ sourceId: source.id })
    .where(runsOf(these))
    .where((r) => (from ? or(r.createdAt.lt(from), and(r.createdAt.eq(from), r.id.lt(id ?? ""))) : everything()))
    .orderBy([(r) => r.createdAt.desc(), (r) => r.id.desc()])
    .limit(PAGE + 1)
    .all();
  const last = rows.length > PAGE ? rows[PAGE - 1]! : null;
  return {
    source: (await sourcesOnPage(user, customerId, source.id))[0]!,
    runs: await runsOnPage(user, rows.slice(0, PAGE), these),
    next: last ? `${last.createdAt.toISOString()} ${last.id}` : null,
  };
});
