// One customer: who works there and who works for them. Their systems and
// engagements come from those lists, filtered.
export default defineEventHandler(async (event) => {
  const user = await requireUser(event);
  const c = user.outside
    ? null
    : await prisma.customer.findFirst({
        where: { AND: [{ id: param(event) }, customerScope(user)] },
        include: {
          theme: { select: { id: true, name: true } },
          people: { orderBy: [{ isActive: "desc" }, { name: "asc" }], select: { id: true, name: true, title: true, email: true, isActive: true, lastSeenAt: true, role: { select: { name: true } } } },
          staff: { where: { user: { isActive: true, customerId: null, someCustomers: true } }, orderBy: { user: { name: "asc" } }, select: { user: { select: { id: true, name: true, title: true, role: { select: { name: true } } } } } },
          _count: { select: { systems: true, engagements: true, people: true } },
        },
      });
  if (!c) notFound("That customer");
  const org = await orgSettings();
  const manages = mayManageCustomers(user);
  const plans = can(user, "engagements.manage") || can(user, "users.manage");
  return {
    id: c.id,
    key: c.key,
    name: c.name,
    contactName: c.contactName,
    contactEmail: c.contactEmail,
    notes: c.notes,
    theme: c.theme,
    archived: c.archived,
    /** Null: the organisation's own time counts. */
    cleanUpMonths: c.cleanUpMonths,
    cleanUpWhat: c.cleanUpWhat,
    /** What the organisation does where a customer has no time of its own. */
    cleanUpElsewhere: { months: org.cleanUpMonths, what: org.cleanUpWhat },
    people: c.people.map(({ lastSeenAt, email, role, ...p }) => ({ ...p, role: role.name, email: plans ? email : "", lastSeenAt: plans ? (lastSeenAt?.toISOString() ?? null) : null })),
    /** Colleagues who work for some customers only, this one among them. */
    staff: c.staff.map(({ user: { role, ...p } }) => ({ ...p, role: role.name })),
    access: { canManage: manages, canPlan: can(user, "engagements.manage"), canAddSystems: can(user, "systems.manage"), canManagePeople: can(user, "users.manage"), canDelete: manages && !c._count.systems && !c._count.engagements && !c._count.people },
  };
});
