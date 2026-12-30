import { BUILTIN_ROLES, isPermission, type Permission } from "@flawtrail/core";
import { there, type Row } from "@flawtrail/db";
import { AGENT_PERMISSIONS, type SessionUser } from "./auth";

/** Roles of accounts that programs use. */
export const AGENT_ROLES: ReadonlySet<string> = new Set(BUILTIN_ROLES.filter((r) => r.agent).map((r) => r.key));

/**
 * Changes a role, for whoever may manage people. Nobody gives more than they have, or changes a role that has more. Says
 * which permissions it got and lost.
 */
export async function changeRole(actor: SessionUser, role: Row<"Role">, to: { name?: string; description?: string; permissions?: readonly string[] }): Promise<{ added: Permission[]; removed: string[] }> {
  assertWithinReach(actor, role.permissions, "That role has more permissions than you, so only an administrator can change it.");
  // Agents act through tokens capped to AGENT_PERMISSIONS; their role can't promise more.
  const permissions = to.permissions?.filter(isPermission).filter((p) => !AGENT_ROLES.has(role.key) || (AGENT_PERMISSIONS as readonly string[]).includes(p));
  if (permissions) assertWithinReach(actor, permissions, "You can't give a role more permissions than you have yourself.");
  if (permissions) await assertAdminRemains({ rolePermissions: { roleId: role.id, permissions } });
  there(await db.Role.where({ id: role.id }).updateFirst({ name: to.name, description: to.description, permissions }));
  // Permissions are read on every request, so people with this role get the change at once. A live editor that is open asks here.
  if (permissions) await collabRooms.recheck();
  return { added: permissions?.filter((p) => !role.permissions.includes(p)) ?? [], removed: permissions ? role.permissions.filter((p) => !(permissions as string[]).includes(p)) : [] };
}
