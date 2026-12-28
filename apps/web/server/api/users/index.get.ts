import { CUSTOMER_PERMISSIONS, EVERYWHERE_PERMISSIONS, PERMISSIONS, PLUGIN_ROLE } from "@flawtrail/core";
import { z } from "zod";

const query = z.object({ kind: z.enum(["human", "agent"]).default("human") });

// People (or, with ?kind=agent, AI agents) for the admin pages.
export default defineEventHandler(async (event) => {
  await requirePermission(event, "users.manage");
  const { kind } = queryValid(event, query);
  const [users, roles, vendors, customers] = await Promise.all([
    prisma.user.findMany({
      where: { kind },
      orderBy: [{ isActive: "desc" }, { name: "asc" }],
      select: {
        id: true,
        email: true,
        phone: true,
        name: true,
        title: true,
        kind: true,
        description: true,
        isActive: true,
        lastLoginAt: true,
        lastSeenAt: true,
        createdAt: true,
        passwordHash: true,
        totpSince: true,
        role: { select: { id: true, key: true, name: true } },
        vendor: { select: { id: true, name: true } },
        customer: customerSelect,
        someCustomers: true,
        worksFor: { select: { customerId: true } },
        owner: { select: { id: true, name: true } },
        identities: { select: { provider: true } },
        groups: { orderBy: { group: { name: "asc" } }, select: { group: { select: { id: true, name: true, _count: { select: { systems: true } } } } } },
        _count: { select: { ownedSystems: true, memberships: true, sessions: { where: { waitsFor: "" } }, tokens: { where: stillOpen() }, passkeys: true, connectedApps: { where: { startedAt: { not: null }, endedAt: null } } } },
      },
    }),
    prisma.role.findMany({ where: { key: { not: PLUGIN_ROLE } }, orderBy: { name: "asc" }, select: { id: true, key: true, name: true, description: true, permissions: true } }),
    prisma.vendor.findMany({ where: { archived: false }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
    prisma.customer.findMany({ where: { archived: false }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
  ]);
  return {
    // Whether somebody at a customer can have it, and what of it falls away for whoever works for some customers only.
    roles: roles.map(({ permissions, ...r }) => ({ ...r, forCustomers: permissions.every((p) => CUSTOMER_PERMISSIONS.some((c) => c === p)), everywhere: EVERYWHERE_PERMISSIONS.filter((p) => permissions.includes(p)).map((p) => PERMISSIONS[p]) })),
    vendors,
    customers,
    users: users.map(({ passwordHash, totpSince, identities, worksFor, groups, _count, ...u }) => ({
      ...u,
      groups: groups.map(({ group }) => ({ id: group.id, name: group.name, systems: group._count.systems })),
      worksFor: worksFor.map((w) => w.customerId),
      lastLoginAt: u.lastLoginAt?.toISOString() ?? null,
      lastSeenAt: u.lastSeenAt?.toISOString() ?? null,
      createdAt: u.createdAt.toISOString(),
      signIn: u.kind === "agent" ? ["token"] : [...(passwordHash ? ["password"] : []), ...identities.map((i) => i.provider), ...(_count.passkeys ? ["passkey"] : [])],
      secondStepSince: totpSince?.toISOString() ?? null,
      systems: _count.ownedSystems,
      engagements: _count.memberships,
      sessions: _count.sessions,
      /** Apps they let in by signing in. */
      apps: _count.connectedApps,
      passkeys: _count.passkeys,
      /** API keys that still work: their own, or of an agent. */
      keys: _count.tokens,
    })),
  };
});
