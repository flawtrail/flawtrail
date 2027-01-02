import { always, count, yesFirst } from "@flawtrail/db";

// One customer: who works there and who works for them. Their systems and
// engagements come from those lists, filtered.
export default defineEventHandler(async (event) => {
  const user = await requireUser(event);
  const c = user.outside
    ? null
    : await db.Customer.where({ id: param(event) })
        .where(customerScope(user))
        .include("theme", (t) => t.select("id", "name"))
        .include("people", (u) => u.orderBy([yesFirst((u) => u.isActive), (u) => u.name.asc()]).select("id", "name", "title", "email", "isActive", "lastSeenAt").include("role", (r) => always(r.select("name"))))
        .include("staff", (s) =>
          s
            .where((s) => s.user.some({ isActive: true, customerId: null, someCustomers: true }))
            .orderBy((s) => s.user.name.asc())
            .select("userId")
            .include("user", (u) => always(u.select("id", "name", "title").include("role", (r) => always(r.select("name"))))),
        )
        .include("systems", (s) => s.count())
        .include("engagements", (e) => e.count())
        .first();
  if (!c) notFound("That customer");
  const manages = mayManageCustomers(user);
  // Deleting the customer deletes these too, so whoever may do that is told, also when they don't see the inventory.
  const [org, assets] = await Promise.all([orgSettings(), manages ? count(db.InventoryAsset.where({ customerId: c.id })) : 0]);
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
    assets,
    /** Colleagues who work for some customers only, this one among them. */
    staff: c.staff.map(({ user: { role, ...p } }) => ({ ...p, role: role.name })),
    access: { canManage: manages, canPlan: can(user, "engagements.manage"), canAddSystems: can(user, "systems.manage"), canManagePeople: can(user, "users.manage"), canDelete: manages && !c.systems && !c.engagements && !c.people.length },
  };
});
