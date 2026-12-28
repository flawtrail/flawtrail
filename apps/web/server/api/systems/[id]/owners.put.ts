import { z } from "zod";
import { and, there } from "@flawtrail/db";

// Who looks after a system. Owners follow the fixes and accept risk; technical
// people fix. An owner can bring in the technical ones, since whoever that is
// sees no more than the owner does.
const body = z.object({ owners: ownersSchema });

export default defineEventHandler(async (event) => {
  const id = param(event);
  const user = await requireUser(event);
  const s = await db.System.where({ id }).where(systemScope(user)).with(ownersSelect).select("id", "key", "customerId").first();
  if (!s) notFound("That system");
  if (!(await mayAddTechnical(user, id))) deny("Only the owners, or people who manage systems, can change the owners.");
  const { owners } = await readValid(event, body);
  const before = ownerList(s);
  const gone = before.filter((o) => !owners.some((n) => sameParty(n, o)));
  const added = owners.filter((o) => !before.some((b) => sameParty(b, o)));
  const changed = owners.filter((o) => before.some((b) => sameParty(b, o) && b.role !== o.role));
  if (!can(user, "systems.manage") && (changed.length || [...gone, ...added].some((o) => o.role === "owner"))) deny("You can only add and remove technical contacts. Owners are changed by people who manage systems.");
  await requireOwners(user, added, s.customerId);

  await db.transaction(async (tx) => {
    await tx.SystemOwner.where((s) => and(s.systemId.eq(id), s.userId.in(idsOf(gone, "person")))).deleteAndCount();
    await tx.SystemOwnerGroup.where((s) => and(s.systemId.eq(id), s.groupId.in(idsOf(gone, "group")))).deleteAndCount();
    for (const { kind, id: who, role } of [...added, ...changed]) {
      if (kind === "person") await tx.SystemOwner.upsert({ create: { systemId: id, userId: who, role }, update: { role }, conflictOn: ["systemId", "userId"] });
      else await tx.SystemOwnerGroup.upsert({ create: { systemId: id, groupId: who, role }, update: { role }, conflictOn: ["systemId", "groupId"] });
    }
  });
  const now = ownerList(there(await db.System.with(ownersSelect).where({ id }).first()));
  await recordActivity(event, { actor: user, action: "updated_owners", entityType: "system", entityId: id, systemId: id, metadata: { key: s.key, owners: now.map((o) => o.name) } });
  return { ok: true };
});
