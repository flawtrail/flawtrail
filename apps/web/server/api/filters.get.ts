// What the filters above a list offer: the systems and engagements this person
// can open, by name only. The lists themselves carry much more.
export default defineEventHandler(async (event) => {
  const user = await requireUser(event);
  const [systems, engagements, customers] = await Promise.all([
    db.System.where(systemScope(user)).where({ archived: false }).orderBy((s) => s.name.asc()).select("id", "key", "name", "customerId").all(),
    db.Engagement.where(await engagementScope(user)).orderBy((e) => e.updatedAt.desc()).select("id", "code", "title", "customerId").all(),
    user.outside ? [] : db.Customer.where(customerScope(user)).orderBy((c) => c.name.asc()).select("id", "name").all(),
  ]);
  return { systems, engagements, customers };
});
