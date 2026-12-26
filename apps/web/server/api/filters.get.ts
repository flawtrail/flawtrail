// What the filters above a list offer: the systems and engagements this person
// can open, by name only. The lists themselves carry much more.
export default defineEventHandler(async (event) => {
  const user = await requireUser(event);
  const [systems, engagements, customers] = await Promise.all([
    prisma.system.findMany({ where: { AND: [systemScope(user), { archived: false }] }, orderBy: { name: "asc" }, select: { id: true, key: true, name: true, customerId: true } }),
    prisma.engagement.findMany({ where: await engagementScope(user), orderBy: { updatedAt: "desc" }, select: { id: true, code: true, title: true, customerId: true } }),
    user.outside ? [] : prisma.customer.findMany({ where: customerScope(user), orderBy: { name: "asc" }, select: { id: true, name: true } }),
  ]);
  return { systems, engagements, customers };
});
