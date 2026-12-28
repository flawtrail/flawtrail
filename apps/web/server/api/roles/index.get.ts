import { BUILTIN_ROLES, PERMISSION_GROUPS, PERMISSIONS, PLUGIN_ROLE } from "@flawtrail/core";
import { yesFirst } from "@flawtrail/db";

const AGENT_ROLES = new Set(BUILTIN_ROLES.filter((r) => r.agent).map((r) => r.key));

export default defineEventHandler(async (event) => {
  await requirePermission(event, "users.manage");
  const roles = await db.Role.where((r) => r.key.neq(PLUGIN_ROLE)).orderBy([yesFirst((r) => r.builtIn), (r) => r.name.asc()]).include("users", (u) => u.count()).all();
  return {
    groups: PERMISSION_GROUPS.map((g) => ({ label: g.label, permissions: g.permissions.map((p) => ({ key: p, label: PERMISSIONS[p] })) })),
    roles: roles.map((r) => ({ id: r.id, key: r.key, name: r.name, description: r.description, permissions: r.permissions, builtIn: r.builtIn, agent: AGENT_ROLES.has(r.key), users: r.users })),
  };
});
