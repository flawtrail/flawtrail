import { z } from "zod";
import { each } from "@flawtrail/db";

const body = z.object({
  name: z.string().trim().min(1).max(80),
  description: z.string().trim().max(300).default(""),
  /** Whose people they are (null: the organisation's own). It stays that way. */
  customerId: z.string().max(64).nullable().default(null),
  ...membersShape,
});

export default defineEventHandler(async (event) => {
  const actor = await requirePermission(event, "users.manage");
  const b = await readValid(event, body);
  await requireCustomer(actor, b.customerId);
  await assertGroupNameFree(b.name, b.customerId, null);
  const from = await membersFrom(b, b.customerId);
  const g = await db.transaction(async (tx) => {
    const members = (await from.members(tx)).map((userId) => ({ userId }));
    return tx.Group.include("members", (m) => m.count()).create({ name: b.name, description: b.description, customerId: b.customerId, source: from.source, externalId: from.externalId, members: each(members) });
  });
  await recordActivity(event, { actor, action: "created_group", entityType: "group", entityId: g.id, metadata: { name: g.name, people: g.members } });
  return { id: g.id };
});
