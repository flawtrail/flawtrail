import { CUSTOMER_PERMISSIONS, EVERYWHERE_PERMISSIONS, PLUGIN_ROLE } from "@flawtrail/core";
import { and, count, isEmpty, not, or, sql, yesFirst } from "@flawtrail/db";
import { INVENTORY_PERMISSIONS } from "../../../../utils/inventory/settings";
import { AGENT_ROLES } from "../../../../utils/roles";

/** Which roles open the inventory, and how many people that comes to. The same roles as under Settings, Roles. */
export default defineEventHandler(async (event) => {
  const user = await requireInventory(event, "manage");
  const [roles, people, keys, apps] = await Promise.all([
    db.Role.where((r) => r.key.notIn([PLUGIN_ROLE, ...AGENT_ROLES])).orderBy([yesFirst((r) => r.builtIn), (r) => r.name.asc()]).select("id", "key", "name", "permissions", "builtIn").all(),
    db.rows(sql`SELECT "roleId" AS role, count(*) FILTER (WHERE "customerId" IS NULL AND NOT "someCustomers")::int AS here, count(*) FILTER (WHERE "customerId" IS NULL AND "someCustomers")::int AS some, count(*) FILTER (WHERE "customerId" IS NOT NULL)::int AS theirs
      FROM "User" WHERE "isActive" AND kind = 'human' GROUP BY 1`, { role: "text", here: "int", some: "int", theirs: "int" }),
    count(db.ApiToken.where((t) => and(not(isEmpty(t.inventoryOf)), t.revokedAt.isNull(), or(t.expiresAt.isNull(), t.expiresAt.gt(new Date()))))),
    count(db.AgentConnection.where((c) => not(isEmpty(c.inventoryOf)))),
  ]);
  const edits = can(user, "users.manage");
  return {
    permissions: INVENTORY_PERMISSIONS.map((key) => ({ key, forCustomers: CUSTOMER_PERMISSIONS.includes(key), everywhere: EVERYWHERE_PERMISSIONS.includes(key) })),
    roles: roles.map((r) => {
      const n = people.find((p) => p.role === r.id);
      return {
        id: r.id,
        name: r.name,
        builtIn: r.builtIn,
        has: INVENTORY_PERMISSIONS.filter((p) => r.permissions.includes(p)),
        /** Who has it: people who work for every customer, for some of them, and at one. */
        people: { here: n?.here ?? 0, some: n?.some ?? 0, theirs: n?.theirs ?? 0 },
        // An administrator can always do all of it. Otherwise nobody touches a role that has more than they do.
        fixed: r.key === "admin" ? ("admin" as const) : edits && !withinReach(user, r.permissions) ? ("more" as const) : null,
      };
    }),
    /** What this person can give away. */
    edits,
    gives: edits ? INVENTORY_PERMISSIONS.filter((p) => withinReach(user, [p])) : [],
    programs: keys + apps,
  };
});
