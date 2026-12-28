export default defineEventHandler(async (event) => {
  const user = await requireUser(event);
  if (!can(user, "users.manage") && !can(user, "engagements.manage")) throw createError({ statusCode: 403, statusMessage: "Your role doesn't allow this. Ask an administrator." });
  const seen = await engagementScope(user);
  const v = await prisma.vendor.findUnique({
    where: { id: param(event) },
    include: {
      _count: { select: { users: true, engagements: { where: seen } } },
      users: { orderBy: { name: "asc" }, select: { id: true, name: true, email: true, title: true, isActive: true, role: { select: { key: true, name: true } } } },
      engagements: { where: seen, orderBy: { updatedAt: "desc" }, take: 50, select: { id: true, code: true, title: true, status: true, startDate: true, endDate: true } },
    },
  });
  if (!v) notFound("That consultancy");
  return {
    ...vendorRow(v),
    people: v.users,
    engagementList: v.engagements.map((e) => ({ ...e, startDate: e.startDate?.toISOString() ?? null, endDate: e.endDate?.toISOString() ?? null })),
  };
});
