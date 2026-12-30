import { lockInventory, tagAssets } from "@flawtrail/db/inventory";
import { z } from "zod";
import { namedIn, targetSchema, targetsOf } from "../../utils/inventory/targets";

const tags = z.array(z.string().trim().min(1).max(60)).max(20).default([]);
const body = z.object({ target: targetSchema, add: tags, remove: tags, /** Only says what it would do. */ preview: z.boolean().default(false) });

/** Puts tags on many assets and takes others off. What a person takes off stays off, whatever a source says later. */
export default defineEventHandler(async (event) => {
  const user = await requireInventory(event, "edit");
  const b = await readValid(event, body);
  const { assets, customerId } = await targetsOf(user, b.target);
  const has = (a: { tags: string[] }, t: string) => a.tags.some((x) => x.toLowerCase() === t.toLowerCase());
  const add = b.add.map((tag) => ({ tag, count: assets.filter((a) => !has(a, tag)).length }));
  const remove = b.remove.map((tag) => ({ tag, count: assets.filter((a) => has(a, tag)).length }));
  const touched = assets.filter((a) => b.add.some((t) => !has(a, t)) || b.remove.some((t) => has(a, t)));
  const said = { add, remove, changes: touched.length, stays: assets.length - touched.length };
  if (b.preview || !touched.length) return said;
  const by = await byPerson(user);
  await db.transaction(
    async (tx) => {
      await lockInventory(tx, customerId);
      await tagAssets(tx, touched.map((a) => a.id), b, by);
    },
    { timeout: 120_000 },
  );
  await recordActivity(event, { actor: user, action: "tagged_assets", entityType: "inventory", entityId: touched.length === 1 ? touched[0]!.id : null, metadata: { ...namedIn(touched), added: b.add, removed: b.remove } });
  return said;
});
