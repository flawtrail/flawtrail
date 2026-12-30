import { lockInventory, setState } from "@flawtrail/db/inventory";
import { z } from "zod";
import { namedIn, targetSchema, targetsOf } from "../../utils/inventory/targets";

const body = z.object({ target: targetSchema, state: z.enum(["active", "retired", "archived"]) });

/** Puts assets away, or takes them back. What is known about them stays, and so do the findings on them. */
export default defineEventHandler(async (event) => {
  const user = await requireInventory(event, "edit");
  const b = await readValid(event, body);
  const { assets, customerId } = await targetsOf(user, b.target);
  const these = assets.filter((a) => a.state !== b.state);
  const by = await byPerson(user);
  await db.transaction(
    async (tx) => {
      await lockInventory(tx, customerId);
      await setState(tx, these, b.state, by);
    },
    { timeout: 120_000 },
  );
  if (these.length) await recordActivity(event, { actor: user, action: b.state === "active" ? "restored_asset" : "archived_asset", entityType: "inventory", entityId: these.length === 1 ? these[0]!.id : null, metadata: { ...namedIn(these), state: b.state } });
  return { changes: these.length };
});
