import { z } from "zod";
import { PLUGIN_ROLE } from "@flawtrail/core";
import { changeRole } from "../../../utils/roles";

const body = z.object({
  name: z.string().trim().min(1).max(60).optional(),
  description: z.string().max(300).optional(),
  permissions: z.array(z.string()).max(40).optional(),
});

export default defineEventHandler(async (event) => {
  const actor = await requirePermission(event, "users.manage");
  const role = await db.Role.first({ id: param(event) });
  if (!role || role.key === PLUGIN_ROLE) notFound("That role");
  const b = await readValid(event, body);
  const { added, removed } = await changeRole(actor, role, b);
  await recordActivity(event, { actor, action: "updated_role", entityType: "role", entityId: role.id, metadata: { name: b.name ?? role.name, added, removed } });
  return { ok: true };
});
