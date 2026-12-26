// A group for the card behind its name: who is in it, as far as this person can
// know of them, and which systems it looks after.
export default defineEventHandler(async (event) => {
  const user = await requireUser(event);
  const g = await prisma.group.findFirst({
    where: { AND: [{ id: param(event) }, await groupScope(user)] },
    include: {
      customer: customerSelect,
      members: { where: { user: { AND: [{ isActive: true }, await contactScope(user)] } }, orderBy: { user: { name: "asc" } }, select: { user: { select: { id: true, name: true, title: true } } } },
      systems: { where: { system: { AND: [{ archived: false }, systemScope(user)] } }, orderBy: { system: { name: "asc" } }, select: { system: { select: { id: true, key: true, name: true } } } },
    },
  });
  if (!g) notFound("That group");
  return {
    id: g.id,
    name: g.name,
    about: g.description,
    customer: customerOf(user, g.customer),
    members: g.members.map((m) => m.user),
    systems: g.systems.map((s) => s.system),
  };
});
