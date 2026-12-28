import { CUSTOMER_PERMISSIONS, EVERYWHERE_PERMISSIONS, PERMISSIONS, PLUGIN_ROLE } from "@flawtrail/core";
import { z } from "zod";
import { always, yesFirst, and } from "@flawtrail/db";

const query = z.object({ kind: z.enum(["human", "agent"]).default("human") });

// People (or, with ?kind=agent, AI agents) for the admin pages.
export default defineEventHandler(async (event) => {
  await requirePermission(event, "users.manage");
  const { kind } = queryValid(event, query);
  const [users, roles, vendors, customers] = await Promise.all([
    db.User.where({ kind })
      .orderBy([yesFirst((u) => u.isActive), (u) => u.name.asc()])
      .select("id", "email", "phone", "name", "title", "kind", "description", "isActive", "lastLoginAt", "lastSeenAt", "createdAt", "passwordHash", "totpSince", "someCustomers")
      .include("role", (r) => always(r.select("id", "key", "name")))
      .include("vendor", (v) => v.select("id", "name"))
      .include("customer", (c) => c.with(customerSelect))
      .include("worksFor", (c) => c.select("customerId"))
      .include("owner", (u) => u.select("id", "name"))
      .include("identities", (o) => o.select("provider"))
      .include("groups", (m) => m.orderBy((x) => x.group.name.asc()).select("groupId").include("group", (g) => always(g.select("id", "name").include("systems", (s) => s.count()))))
      .include("ownedSystems", (s) => s.count())
      .include("memberships", (e) => e.count())
      .include("sessions", (u) => u.where({ waitsFor: "" }).count())
      .include("tokens", (a) => a.where(stillOpen()).count())
      .include("passkeys", (p) => p.count())
      .include("connectedApps", (a) => a.where((x) => and(x.startedAt.isNotNull(), x.endedAt.isNull())).count())
      .all(),
    db.Role.where((r) => r.key.neq(PLUGIN_ROLE)).orderBy((r) => r.name.asc()).select("id", "key", "name", "description", "permissions").all(),
    db.Vendor.where({ archived: false }).orderBy((v) => v.name.asc()).select("id", "name").all(),
    db.Customer.where({ archived: false }).orderBy((c) => c.name.asc()).select("id", "name").all(),
  ]);
  return {
    // Whether somebody at a customer can have it, and what of it falls away for whoever works for some customers only.
    roles: roles.map(({ permissions, ...r }) => ({ ...r, forCustomers: permissions.every((p) => CUSTOMER_PERMISSIONS.some((c) => c === p)), everywhere: EVERYWHERE_PERMISSIONS.filter((p) => permissions.includes(p)).map((p) => PERMISSIONS[p]) })),
    vendors,
    customers,
    users: users.map(({ passwordHash, totpSince, identities, worksFor, groups, ownedSystems, memberships, sessions, tokens, passkeys, connectedApps, ...u }) => ({
      ...u,
      groups: groups.map(({ group }) => ({ id: group.id, name: group.name, systems: group.systems })),
      worksFor: worksFor.map((w) => w.customerId),
      lastLoginAt: u.lastLoginAt?.toISOString() ?? null,
      lastSeenAt: u.lastSeenAt?.toISOString() ?? null,
      createdAt: u.createdAt.toISOString(),
      signIn: u.kind === "agent" ? ["token"] : [...(passwordHash ? ["password"] : []), ...identities.map((i) => i.provider), ...(passkeys ? ["passkey"] : [])],
      secondStepSince: totpSince?.toISOString() ?? null,
      systems: ownedSystems,
      engagements: memberships,
      sessions,
      /** Apps they let in by signing in. */
      apps: connectedApps,
      passkeys,
      /** API keys that still work: their own, or of an agent. */
      keys: tokens,
    })),
  };
});
