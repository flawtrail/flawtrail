import type { AssetType, IntakeResult } from "@flawtrail/core/inventory";
import { and, only, sql } from "@flawtrail/db";
import { z } from "zod";
import { runsOf, runsOnPage, theirInventories } from "../../../utils/inventory/sources";

const query = z.object({ page: z.coerce.number().int().min(1).max(10_000).default(1) });
const PAGE = 50;

/** What one delivery did: the assets that it added or changed, and why something waits or was left out. */
export default defineEventHandler(async (event) => {
  const user = await requireInventory(event, "inside");
  const { page } = queryValid(event, query);
  const these = await theirInventories(user);
  const run = await db.InventoryRun.where({ id: param(event) }).where(runsOf(these)).first();
  if (!run) throw sayError(404, "missing.run");
  // Its history can be about one that was merged since. The link leads to the one it became.
  const theirs = sql`SELECT c."assetId" AS id, bool_or(c.kind = 'created') AS is_new, count(*) FILTER (WHERE c.kind <> 'created')::int AS changes, max(c.at) AS at FROM "InventoryChange" c WHERE c."runId" = ${run.id} AND c."assetId" IN (SELECT id FROM ${only("InventoryAsset", (a) => and(inventoryScope(user)(a), a.customerId.eq(run.customerId)))}) GROUP BY 1`;
  const rows = await db.rows(sql`SELECT x.id, x.is_new AS new, x.changes, count(*) OVER ()::int AS total FROM (${theirs}) x JOIN "InventoryAsset" a ON a.id = x.id ORDER BY x.is_new DESC, COALESCE(a."ipKey", a.key) LIMIT ${PAGE} OFFSET ${(page - 1) * PAGE}`, { id: "text", new: "bool", changes: "int", total: "int" });
  const problems = seesAllAssets(user) || inventoryMay(user).manage ? (run.problems as unknown as IntakeResult[]) : [];
  const assets = await db.InventoryAsset.where((a) => a.id.in([...rows.map((r) => r.id), ...problems.flatMap((p) => p.assetId ?? [])])).where(inventoryScope(user)).select("id", "type", "key", "hostname").all();
  const byId = new Map(assets.map((a) => [a.id, { ...a, type: a.type as AssetType }]));
  const source = await db.InventorySource.where({ id: run.sourceId }).select("id", "name").first();
  return {
    source: source!,
    run: (await runsOnPage(user, [run], these))[0]!,
    assets: rows.flatMap((r) => { const a = byId.get(r.id); return a ? [{ ...a, isNew: r.new, changes: r.changes }] : []; }),
    total: rows[0]?.total ?? 0,
    per: PAGE,
    problems: problems.map((p) => ({ what: p.what, result: p.result, why: p.why, asset: byId.get(p.assetId ?? "") ?? null })),
  };
});
