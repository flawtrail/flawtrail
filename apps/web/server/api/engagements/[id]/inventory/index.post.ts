import { approve, stampOf } from "@flawtrail/db/inventory";
import { z } from "zod";
import { inEngagement, offered, requireScope } from "../../../../utils/inventory/scope";

const body = z.object({
  targets: z
    .array(
      z.object({
        target: z.string().max(600),
        assetId: z.string().max(64),
        /** What somebody chose, each with the stamp of what they were shown. */
        fields: z.array(z.object({ field: z.string().max(60), stamp: z.string().max(64) })).min(1).max(100),
      }),
    )
    .min(1)
    .max(2000),
});

/** Keeps what somebody chose, as the inventory says it now. When it says something else than they saw, nothing is kept. */
export default defineEventHandler(async (event) => {
  const id = param(event);
  const s = await requireScope(event, id, "manage");
  const { targets } = await readValid(event, body);
  const { matches, live, kept } = await offered(s, targets.map((t) => t.target));
  // An update of something that was taken before is about the same asset, also when the inventory finds several now.
  const ids = [...new Set(targets.map((t) => t.assetId))];
  const assets = new Map([...matches.values()].flatMap((m) => ("assets" in m ? m.assets : [])).map((a) => [a.id, a]));
  if (ids.some((x) => !assets.has(x))) throw sayError(409, "inventory.scope.changed");
  const chosen = targets.map((t) => {
    const match = matches.get(t.target);
    const asset = match && "assets" in match ? match.assets.find((a) => a.id === t.assetId) : undefined;
    const says = asset ? (live.get(asset.id) ?? []) : [];
    const values = t.fields.map((f) => says.find((l) => l.field === f.field && stampOf(l) === f.stamp));
    if (!asset || values.includes(undefined)) throw sayError(409, "inventory.scope.changed");
    return { target: t.target, asset, live: values as typeof says };
  });
  await inEngagement(s.engagement, async (tx) => {
    for (const c of chosen) await approve(tx, { engagementId: id, byId: s.user.id, ...c });
  });
  const fields = [...new Set(targets.flatMap((t) => t.fields.map((f) => f.field)))];
  await recordActivity(event, { actor: s.user, action: "used_inventory", entityType: "engagement", entityId: id, engagementId: id, metadata: { code: s.engagement.code, title: s.engagement.title, targets: targets.slice(0, 50).map((t) => t.target.replace(/^\S+ /, "")), count: targets.length, fields, again: targets.some((t) => kept.has(t.target)) } });
  return { targets: targets.length };
});
