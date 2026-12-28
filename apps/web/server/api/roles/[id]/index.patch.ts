import { z } from "zod";
import { BUILTIN_ROLES, PLUGIN_ROLE, isPermission } from "@flawtrail/core";
import { there } from "@flawtrail/db";
import { AGENT_PERMISSIONS } from "../../../utils/auth";

const body = z.object({
  name: z.string().trim().min(1).max(60).optional(),
  description: z.string().max(300).optional(),
  permissions: z.array(z.string()).max(40).optional(),
});

export default defineEventHandler(async (event) => {
  const actor = await requirePermission(event, "users.manage");
  const role = await db.Role.first({ id: param(event) });
  if (!role || role.key === PLUGIN_ROLE) notFound("That role");
  assertWithinReach(actor, role.permissions, "That role has more permissions than you, so only an administrator can change it.");
  const b = await readValid(event, body);
  // Agents act through tokens capped to AGENT_PERMISSIONS; their role can't promise more.
  const agentRole = BUILTIN_ROLES.some((r) => r.agent && r.key === role.key);
  const permissions = b.permissions?.filter(isPermission).filter((p) => !agentRole || (AGENT_PERMISSIONS as readonly string[]).includes(p));
  if (permissions) assertWithinReach(actor, permissions, "You can't give a role more permissions than you have yourself.");
  if (permissions) await assertAdminRemains({ rolePermissions: { roleId: role.id, permissions } });
  there(await db.Role.where({ id: role.id }).updateFirst({ name: b.name, description: b.description, permissions }));
  // Permissions are read on every request, so people with this role get the change at once. A live editor that is open asks here.
  if (permissions) await collabRooms.recheck();
  await recordActivity(event, {
    actor,
    action: "updated_role",
    entityType: "role",
    entityId: role.id,
    metadata: {
      name: b.name ?? role.name,
      added: permissions?.filter((p) => !role.permissions.includes(p)) ?? [],
      removed: permissions ? role.permissions.filter((p) => !permissions.includes(p as never)) : [],
    },
  });
  return { ok: true };
});
