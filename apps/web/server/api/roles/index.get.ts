import { BUILTIN_ROLES, PERMISSION_GROUPS, PERMISSIONS, PLUGIN_ROLE } from "@flawtrail/core";

const AGENT_ROLES = new Set(BUILTIN_ROLES.filter((r) => r.agent).map((r) => r.key));

export default defineEventHandler(async (event) => {
  await requirePermission(event, "users.manage");
  const roles = await prisma.role.findMany({ where: { key: { not: PLUGIN_ROLE } }, orderBy: [{ builtIn: "desc" }, { name: "asc" }], include: { _count: { select: { users: true } } } });
  return {
    groups: PERMISSION_GROUPS.map((g) => ({ label: g.label, permissions: g.permissions.map((p) => ({ key: p, label: PERMISSIONS[p] })) })),
    roles: roles.map((r) => ({ id: r.id, key: r.key, name: r.name, description: r.description, permissions: r.permissions, builtIn: r.builtIn, agent: AGENT_ROLES.has(r.key), users: r._count.users })),
  };
});
