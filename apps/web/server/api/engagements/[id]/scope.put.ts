import { SCOPE_KINDS } from "@flawtrail/core";
import { type Target, targetSide } from "@flawtrail/plugin-kit/scope";
import { z } from "zod";
import { addAll, sql } from "@flawtrail/db";
import { isKept, scopeKeepers } from "../../../utils/plugins/scope";

// The scope list, replaced as a whole (the editor saves the table). What a
// plugin keeps up to date isn't in it: of those, only the systems are chosen here.
const MOST = 2_000;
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
    .max(MOST),
  /** Systems for targets that a plugin keeps up to date. */
  systems: z.array(z.object({ id: z.string().max(64), systemId: z.string().max(64).nullable() })).max(MOST).default([]),
  /** The rows the editor started from, without those of plugins: refused when somebody saved others meanwhile. */
  known: z.array(z.string().max(64)).max(MOST).optional(),
});

const written = (t: Target) => JSON.stringify([t.inScope, t.kind, t.value, t.notes]);

export default defineEventHandler(async (event) => {
  const id = param(event);
  const a = await requireEngagement(event, id, "manage");
  const { items, systems: chosen, known: before } = await readValid(event, body);
  const systems = new Set((await visibleSystems(a.user, [...items, ...chosen].map((i) => i.systemId), a.engagement.customerId)).map((s) => s.id));
  const keepers = await scopeKeepers(a.engagement);
  const saved = await db.transaction(async (tx) => {
    await tx.run(sql`SELECT 1 FROM "Engagement" WHERE id = ${id} FOR UPDATE`);
    const now = await tx.ScopeItem.where({ engagementId: id }).all();
    const kept = now.filter((i) => isKept(i) && keepers.has(i.pluginId!));
    const old = now.filter((i) => !kept.includes(i));
    if (before && !sameSet(before, old.map((i) => i.id))) throw createError({ statusCode: 409, statusMessage: "Somebody else has changed the scope. Copy your changes, then reload the page." });

    // A target that people have themselves isn't there twice.
    const there = new Set(kept.map(written));
    const theirs = items.filter((i) => !there.has(written(i)));
    const sides = new Set(theirs.map(targetSide));
    const gone = [...old, ...kept.filter((i) => sides.has(targetSide(i)))];
    await tx.ScopeItem.where((i) => i.id.in(gone.map((g) => g.id))).deleteAndCount();
    // One that nobody changed, of a plugin that is turned off or let go of it, is its own again when it comes back.
    const from = new Map(old.map((i) => [written(i), { pluginId: i.pluginId, letGo: i.letGo }]));
    const rows = await tx.ScopeItem.select("id").createAll(theirs.map((i, order) => ({ ...i, systemId: i.systemId && systems.has(i.systemId) ? i.systemId : null, ...from.get(written(i)), engagementId: id, order })));
    const ids = new Set(kept.map((i) => i.id));
    for (const { id: target, systemId } of chosen) if (ids.has(target) && (!systemId || systems.has(systemId))) await tx.ScopeItem.where({ id: target }).updateAndCount({ systemId });
    // Systems named in the scope belong to the engagement.
    await addAll(tx, "EngagementSystem", [...systems].map((systemId) => ({ engagementId: id, systemId })), { skip: true });
    return { known: rows.map((r) => r.id), all: await tx.ScopeItem.where({ engagementId: id }).select("inScope").all() };
  });
  await recordActivity(event, { actor: a.user, action: "updated_scope", entityType: "engagement", entityId: id, engagementId: id, metadata: { inScope: saved.all.filter((i) => i.inScope).length, outOfScope: saved.all.filter((i) => !i.inScope).length } });
  return { known: saved.known };
});
