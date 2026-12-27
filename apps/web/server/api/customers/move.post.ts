import { z } from "zod";

// Give systems and engagements to a customer, or take them back (null). What
// hangs together moves together. Without `confirm` it only says what would
// move, because the people of that customer will see all that was delivered.
const body = z.object({
  to: z.string().max(64).nullable(),
  systemIds: z.array(z.string().max(64)).max(200).default([]),
  engagementIds: z.array(z.string().max(64)).max(200).default([]),
  /** What the person saw and agreed to, as ids: refused when it is something else by now. */
  confirm: z.array(z.string().max(64)).max(5000).optional(),
});

export default defineEventHandler(async (event) => {
  const user = await requireCustomerManager(event);
  const b = await readValid(event, body);
  const customer = await requireCustomer(user, b.to);
  if (!b.confirm) return whatMoves(prisma, b, b.to);

  const move = await prisma.$transaction(async (tx) => {
    const move = await whatMoves(tx, b, b.to);
    const ids = [...move.systems, ...move.engagements].map((x) => x.id);
    if (!sameSet(b.confirm!, ids)) throw createError({ statusCode: 409, statusMessage: "Something else hangs together with it by now. Look at the list again." });
    if (move.shutOut.length) throw createError({ statusCode: 409, statusMessage: `${move.shutOut.slice(0, 3).join(", ")}${move.shutOut.length > 3 ? ` and ${move.shutOut.length - 3} more` : ""} would lose sight of what they work on. Take them off it first, or let them in to ${customer?.name ?? "your own organisation"}.` });
    await tx.system.updateMany({ where: { id: { in: move.systems.map((s) => s.id) } }, data: { customerId: b.to } });
    await tx.engagement.updateMany({ where: { id: { in: move.engagements.map((e) => e.id) } }, data: { customerId: b.to } });
    await moveAsks(tx, move.systems.map((s) => s.id), b.to);
    return move;
  });
  await collabRooms.recheck();
  const to = customer?.name ?? "";
  for (const s of move.systems) await recordActivity(event, { actor: user, action: "moved_to_customer", entityType: "system", entityId: s.id, systemId: s.id, metadata: { name: s.name, to } });
  for (const e of move.engagements) await recordActivity(event, { actor: user, action: "moved_to_customer", entityType: "engagement", entityId: e.id, engagementId: e.id, metadata: { code: e.code, title: e.title, to } });
  return move;
});
