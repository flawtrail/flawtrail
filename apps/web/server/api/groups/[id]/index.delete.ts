import { always, there } from "@flawtrail/db";

// Its systems and findings stay; the people in it lose what they had through it.
export default defineEventHandler(async (event) => {
  const actor = await requirePermission(event, "users.manage");
  const g = await db.Group.where({ id: param(event) })
    .include("members", (m) => m.select("userId").include("user", (u) => always(u.select("name"))))
    .include("systems", (o) => o.select("systemId").include("system", (s) => always(s.select("key"))))
    .first();
  if (!g) notFound("That group");
  await assertGroupWithinReach(actor, g.id);
  there(await db.Group.where({ id: g.id }).deleteFirst());
  await recordActivity(event, { actor, action: "deleted_group", entityType: "group", entityId: g.id, metadata: { name: g.name, people: partyNames(g.members.map((m) => m.user)), systems: g.systems.map((s) => s.system.key).join(", ") } });
  return { ok: true };
});
