import { z } from "zod";
import { and, not, or, sql, there } from "@flawtrail/db";
import { moveGiven } from "@flawtrail/db/inventory";

// Triage: this finding repeats another one. Its affected targets, evidence
// and references move to the other finding, and so do its assets, its place in attack
// paths, the inbox report it came from and what plugins stored with it. Then
// it is dismissed as a duplicate.
const body = z.object({ into: z.string().max(64), seen: seenVersion });

export default defineEventHandler(async (event) => {
  const id = param(event);
  const a = await requireFinding(event, id);
  if (!a.canEdit) deny("Only the engagement's testers can merge findings.");
  const { into, seen } = await readValid(event, body);
  if (into === id) throw createError({ statusCode: 400, statusMessage: "Choose another finding." });
  const f = a.finding;
  const target = await db.Finding.first({ id: into, engagementId: f.engagementId });
  if (!target) throw createError({ statusCode: 400, statusMessage: "That finding isn't part of this engagement." });
  if (f.releasedAt) throw createError({ statusCode: 409, statusMessage: "A released finding can't be merged into another." });
  if (target.state === "dismissed") throw createError({ statusCode: 409, statusMessage: "Merge into a finding that isn't dismissed." });

  await db.transaction(async (tx) => {
    await tx.run(sql`SELECT 1 FROM "Finding" WHERE "id" = ${id} FOR UPDATE`);
    await assertSeen(tx, id, seen);
    const { last } = await tx.Evidence.where({ findingId: into }).aggregate((all) => ({ last: all.max("order") }));
    const moved = await tx.Evidence.where({ findingId: id }).orderBy((e) => e.order.asc()).select("id").all();
    for (const [i, e] of moved.entries()) there(await tx.Evidence.where({ id: e.id }).updateFirst({ findingId: into, order: (last ?? 0) + i + 1 }));
    there(await tx.Finding.where({ id: into }).updateFirst({ affected: unionOf(target.affected, f.affected, 500), references: unionOf(target.references, f.references, 50) }));
    await tx.AttackStep.where({ findingId: id }).updateAndCount({ findingId: into });
    await tx.InboxItem.where({ findingId: id }).updateAndCount({ findingId: into });
    await moveGiven(tx, id, into);
    await tx.PluginDocument.where({ findingId: id }).updateAndCount({ findingId: into });
    // What a plugin stored with the other one under the same key stays.
    const kept = await tx.PluginStore.where({ findingId: into }).select("pluginId", "key").all();
    await tx.PluginStore.where({ findingId: id })
      .where((p) => not(or(...kept.map((k) => and(p.pluginId.eq(k.pluginId), p.key.eq(k.key))))))
      .updateAndCount({ findingId: into, scope: `finding:${into}` });
    // Not when it was released a moment ago: its owners have it then.
    const count = await tx.Finding.where({ id, releasedAt: null }).updateAndCount({ state: "dismissed", duplicateOfId: into });
    if (!count) throw createError({ statusCode: 409, statusMessage: "A released finding can't be merged into another." });
  });
  await recordActivity(event, { actor: a.user, action: "merged_finding", entityType: "finding", entityId: id, engagementId: f.engagementId, findingId: into, metadata: { from: f.title, into: target.title, intoNumber: target.number } });
  return { ok: true, into };
});
