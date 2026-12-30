import { PLUGIN_ROLE } from "@flawtrail/core";
import { z } from "zod";
import { INVENTORY_PERMISSIONS } from "../../../../utils/inventory/settings";
import { AGENT_ROLES, changeRole } from "../../../../utils/roles";

const permission = z.string().refine((p) => (INVENTORY_PERMISSIONS as readonly string[]).includes(p));
const body = z.object({ add: z.array(permission).default([]), remove: z.array(permission).default([]) });

/** What a role allows in the inventory. Everything else about it is under Settings, Roles. */
export default defineEventHandler(async (event) => {
  const user = await requireInventory(event, "manage");
  if (!can(user, "users.manage")) throw sayError(403, "role");
  const role = await db.Role.first({ id: param(event) });
  if (!role || role.key === PLUGIN_ROLE || AGENT_ROLES.has(role.key)) throw sayError(404, "missing.role");
  const { add, remove } = await readValid(event, body);
  if (role.key === "admin" && remove.length) throw sayError(409, "inventory.adminWhole");
  const { added, removed } = await changeRole(user, role, { permissions: [...new Set([...role.permissions.filter((p) => !remove.includes(p)), ...add])] });
  if (added.length || removed.length) await recordActivity(event, { actor: user, action: "updated_role", entityType: "role", entityId: role.id, metadata: { name: role.name, added, removed } });
  return { added, removed };
});
