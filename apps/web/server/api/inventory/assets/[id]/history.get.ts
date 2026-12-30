import { and, or } from "@flawtrail/db";
import { inventoryPolicy } from "@flawtrail/db/inventory";
import { z } from "zod";
import { sourceNames } from "../../../../utils/inventory/list";

const query = z.object({ before: z.string().max(80).optional() });
const PAGE = 50;

/** What changed on an asset, newest first, and how much of that is kept. */
export default defineEventHandler(async (event) => {
  const { user, asset } = await requireAsset(event, param(event), "inside");
  const { before } = queryValid(event, query);
  const [at, id] = before?.split(" ") ?? [];
  const from = at && !Number.isNaN(Date.parse(at)) ? new Date(at) : null;
  const rows = await db.InventoryChange.where({ assetId: asset.id })
    .where((c) => (from ? or(c.at.lt(from), and(c.at.eq(from), c.id.lt(id ?? ""))) : c.assetId.eq(asset.id)))
    .orderBy([(c) => c.at.desc(), (c) => c.id.desc()])
    .limit(PAGE + 1)
    .all();
  const [sources, people, policy] = await Promise.all([
    sourceNames(user),
    db.User.where((u) => u.id.in([...new Set(rows.flatMap((r) => (r.byId ? [r.byId] : [])))])).select("id", "name").all(),
    inventoryPolicy(db, asset.customerId),
  ]);
  const page = rows.slice(0, PAGE);
  const last = page.at(-1);
  return {
    items: page.map((c) => ({ id: c.id, kind: c.kind, what: c.what, before: c.before, after: c.after, source: sources.get(c.sourceId ?? "") ?? null, by: people.find((p) => p.id === c.byId) ?? null, observedAt: c.observedAt.toISOString(), at: c.at.toISOString() })),
    next: rows.length > PAGE && last ? `${last.at.toISOString()} ${last.id}` : null,
    keeps: policy.history,
  };
});
