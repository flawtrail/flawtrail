import { InventoryError, give } from "@flawtrail/db/inventory";
import { z } from "zod";
import { givenBack, requireScope } from "../../../../utils/inventory/scope";

const body = z.object({ targets: z.array(z.object({ target: z.string().max(600), fields: z.array(z.string().max(60)).min(1).max(100) })).min(1).max(2000) });

/** Sends what somebody chose. It counts at once where the settings say so or they may decide themselves, and waits otherwise. */
export default defineEventHandler(async (event) => {
  const id = param(event);
  const s = await requireScope(event, id, "write");
  const b = await readValid(event, body);
  const { giving, said } = await givenBack(s);
  const given = b.targets.map((t) => {
    const from = said.find((x) => x.target === t.target);
    const values = from?.values.filter((v) => t.fields.includes(v.field)) ?? [];
    if (!from || values.length !== t.fields.length) throw sayError(409, "inventory.scope.changed");
    return { assetId: from.asset.id, values: Object.fromEntries(values.map((v) => [v.field, v.value])) };
  });
  const sent = await give(db, { from: "engagement", giving, engagement: s.engagement, byId: s.user.id, approved: inventoryMay(s.user).review }, given).catch((e) => {
    throw e instanceof InventoryError ? createError({ statusCode: 400, statusMessage: e.message }) : e;
  });
  const { created, enriched, review: waiting } = sent.counts;
  if (created + enriched + waiting) await recordActivity(event, { actor: s.user, action: "sent_scope_to_inventory", entityType: "engagement", entityId: id, engagementId: id, metadata: { code: s.engagement.code, title: s.engagement.title, assets: said.filter((x) => given.some((g) => g.assetId === x.asset.id)).slice(0, 50).map((x) => x.asset.key), changed: created + enriched, waiting } });
  return { changed: created + enriched, waiting, why: [...new Set(sent.results.flatMap((r) => r.why))].slice(0, 10), copied: sent.copied.length };
});
