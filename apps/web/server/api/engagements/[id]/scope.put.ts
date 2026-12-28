import { SCOPE_KINDS } from "@flawtrail/core";
import { z } from "zod";
import { addAll, sql } from "@flawtrail/db";

// The scope list, replaced as a whole (the editor saves the table).
const body = z.object({
  items: z
    .array(
      z.object({
        kind: z.enum(SCOPE_KINDS),
        value: z.string().trim().min(1).max(500),
        notes: z.string().trim().max(2000).default(""),
        inScope: z.boolean().default(true),
        systemId: z.string().max(64).nullable().default(null),
      }),
    )
    .max(500),
  /** The rows the editor started from: refused when somebody saved others meanwhile. */
  known: z.array(z.string().max(64)).max(500).optional(),
});

export default defineEventHandler(async (event) => {
  const id = param(event);
  const a = await requireEngagement(event, id, "manage");
  const { items, known: before } = await readValid(event, body);
  const systems = new Set((await visibleSystems(a.user, items.map((i) => i.systemId), a.engagement.customerId)).map((s) => s.id));
  const saved = await db.transaction(async (tx) => {
    await tx.run(sql`SELECT 1 FROM "Engagement" WHERE id = ${id} FOR UPDATE`);
    const now = await tx.ScopeItem.where({ engagementId: id }).select("id").all();
    if (before && !sameSet(before, now.map((i) => i.id))) throw createError({ statusCode: 409, statusMessage: "Somebody else has changed the scope. Copy your changes, then reload the page." });
    await tx.ScopeItem.where({ engagementId: id }).deleteAndCount();
    const rows = await tx.ScopeItem.select("id").createAll(items.map((i, order) => ({ ...i, systemId: i.systemId && systems.has(i.systemId) ? i.systemId : null, engagementId: id, order })));
    // Systems named in the scope belong to the engagement.
    await addAll(tx, "EngagementSystem", [...systems].map((systemId) => ({ engagementId: id, systemId })), { skip: true });
    return rows.map((r) => r.id);
  });
  await recordActivity(event, { actor: a.user, action: "updated_scope", entityType: "engagement", entityId: id, engagementId: id, metadata: { inScope: items.filter((i) => i.inScope).length, outOfScope: items.filter((i) => !i.inScope).length } });
  return { known: saved };
});
