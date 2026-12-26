import { z } from "zod";

// Who looks after a system. Owners follow the fixes and accept risk; technical
// people fix. An owner can bring in the technical ones, since whoever that is
// sees no more than the owner does.
const body = z.object({ owners: ownersSchema });

export default defineEventHandler(async (event) => {
  const id = param(event);
  const user = await requireUser(event);
  const s = await prisma.system.findFirst({ where: { AND: [{ id }, systemScope(user)] }, select: { id: true, key: true, customerId: true, ...ownersSelect } });
  if (!s) notFound("That system");
  if (!(await mayAddTechnical(user, id))) deny("Only its owners, and whoever manages systems, can change who looks after it.");
  const { owners } = await readValid(event, body);
  const before = ownerList(s);
  const gone = before.filter((o) => !owners.some((n) => sameParty(n, o)));
  const added = owners.filter((o) => !before.some((b) => sameParty(b, o)));
  const changed = owners.filter((o) => before.some((b) => sameParty(b, o) && b.role !== o.role));
  if (!can(user, "systems.manage") && (changed.length || [...gone, ...added].some((o) => o.role === "owner"))) deny("You can add and remove technical people. Who owns it is up to whoever manages the systems.");
  await requireOwners(user, added, s.customerId);

  await prisma.$transaction([
    prisma.systemOwner.deleteMany({ where: { systemId: id, userId: { in: idsOf(gone, "person") } } }),
    prisma.systemOwnerGroup.deleteMany({ where: { systemId: id, groupId: { in: idsOf(gone, "group") } } }),
    ...[...added, ...changed].map(({ kind, id: who, role }) =>
      kind === "person"
        ? prisma.systemOwner.upsert({ where: { systemId_userId: { systemId: id, userId: who } }, update: { role }, create: { systemId: id, userId: who, role } })
        : prisma.systemOwnerGroup.upsert({ where: { systemId_groupId: { systemId: id, groupId: who } }, update: { role }, create: { systemId: id, groupId: who, role } }),
    ),
  ]);
  const now = ownerList(await prisma.system.findUniqueOrThrow({ where: { id }, select: ownersSelect }));
  await recordActivity(event, { actor: user, action: "updated_owners", entityType: "system", entityId: id, systemId: id, metadata: { key: s.key, owners: now.map((o) => o.name) } });
  return { ok: true };
});
