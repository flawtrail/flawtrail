import { z } from "zod";
import { bulkOf, changeAll, targetSchema } from "../../utils/inventory/targets";

const tags = z.array(z.string().trim().min(1).max(60)).max(20).default([]);
const body = z.object({ target: targetSchema, add: tags, remove: tags, /** Only says what it would do. */ preview: z.boolean().default(false) });

/** Puts tags on many assets and takes others off. What a person takes off stays off, whatever a source says later. */
export default defineEventHandler(async (event) => {
  const user = await requireInventory(event, "edit");
  const { target, add, remove, preview } = await readValid(event, body);
  if (!add.length && !remove.length) return { add: [], remove: [], changes: 0, stays: 0, job: null };
  const bulk = await bulkOf(user, target, { add, remove });
  const would = {
    add: add.map((tag, i) => ({ tag, count: bulk.each[i]! })),
    remove: remove.map((tag, i) => ({ tag, count: bulk.each[add.length + i]! })),
    changes: bulk.changes,
    stays: bulk.total - bulk.changes,
  };
  if (preview || !bulk.changes) return { ...would, job: null };
  const { job, said } = await changeAll(user, target, { add, remove }, bulk);
  if (said) await recordActivity(event, { actor: user, action: "tagged_assets", entityType: "inventory", entityId: said.entityId, metadata: { ...said.metadata, added: add, removed: remove } });
  /** With a job, the worker is at it: /api/inventory/bulk/<job> says how far. */
  return { ...would, job };
});
