import { z } from "zod";
import { bulkOf, changeAll, targetSchema } from "../../utils/inventory/targets";

const body = z.object({ target: targetSchema, state: z.enum(["active", "retired", "archived"]) });

/** Puts assets away, or takes them back. What is known about them stays, and so do the findings on them. */
export default defineEventHandler(async (event) => {
  const user = await requireInventory(event, "edit");
  const { target, state } = await readValid(event, body);
  const bulk = await bulkOf(user, target, { state });
  if (!bulk.changes) return { changes: 0, job: null };
  const { job, said } = await changeAll(user, target, { state }, bulk);
  if (said) await recordActivity(event, { actor: user, action: state === "active" ? "restored_asset" : "archived_asset", entityType: "inventory", entityId: said.entityId, metadata: { ...said.metadata, state } });
  /** With a job, the worker is at it: /api/inventory/bulk/<job> says how far. */
  return { changes: bulk.changes, job };
});
