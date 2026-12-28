import { z } from "zod";
import { BUILTIN_ROLES, PLUGIN_ROLE } from "@flawtrail/core";
import { addAll, hashPassword, there } from "@flawtrail/db";

const body = z.object({
  name: z.string().trim().min(1).max(120).optional(),
  title: z.string().trim().max(120).optional(),
  phone: phoneSchema.optional(),
  roleId: z.string().min(1).optional(),
  isActive: z.boolean().optional(),
  /** Consultants: the consultancy they work for (null: in-house). */
  vendorId: z.string().min(1).max(64).nullable().optional(),
  /** Somebody at a customer; or a colleague who works for some customers only. */
  ...belongsShape,
  /** Set a new password ("" removes password sign-in). */
  password: z.string().max(500).optional(),
});

export default defineEventHandler(async (event) => {
  const actor = await requirePermission(event, "users.manage");
  const id = param(event);
  const target = await db.User.where({ id }).include("role").include("worksFor", (c) => c.select("customerId")).first();
  if (!target || target.kind === "plugin") notFound("That person");
  await assertPersonWithinReach(actor, id);
  const b = await readValid(event, body);
  if (b.password && b.password.length < PASSWORD_MIN) throw createError({ statusCode: 400, statusMessage: `Passwords need at least ${PASSWORD_MIN} characters.` });
  const role = b.roleId ? await db.Role.first({ id: b.roleId }) : null;
  if (b.roleId && (!role || role.key === PLUGIN_ROLE)) throw createError({ statusCode: 400, statusMessage: "Choose a role." });
  if (role) assertWithinReach(actor, role.permissions, "You can't give somebody a role with more permissions than your own.");
  const agentRole = !!role && !!BUILTIN_ROLES.find((r) => r.key === role.key)?.agent;
  if (role && agentRole !== (target.kind === "agent")) {
    throw createError({ statusCode: 400, statusMessage: target.kind === "agent" ? "Agents must have an agent role." : "That role is for AI agents." });
  }
  if (target.kind === "agent" && b.password !== undefined) throw createError({ statusCode: 400, statusMessage: "Agents don't have passwords. They use API keys." });
  // Your own asks for the current one first (api/account/password.post.ts).
  if (b.password !== undefined && id === actor.id) throw createError({ statusCode: 409, statusMessage: "Change your own password under Your account." });
  if (b.vendorId) {
    const vendor = await db.Vendor.first({ id: b.vendorId });
    if (!vendor || vendor.archived) throw createError({ statusCode: 400, statusMessage: "That consultancy doesn't exist." });
  }
  const customerId = b.customerId === undefined ? target.customerId : b.customerId;
  const belongs = { customerId, someCustomers: !customerId && (b.someCustomers ?? target.someCustomers), worksFor: b.worksFor ?? target.worksFor.map((w) => w.customerId) };
  const moved = b.customerId !== undefined || b.someCustomers !== undefined || b.worksFor !== undefined;
  if (moved && target.kind === "agent") throw createError({ statusCode: 400, statusMessage: "Agents only have access to the engagements they are added to." });
  if (moved || role || b.vendorId) await assertBelongs(belongs, role ?? target.role, b.vendorId === undefined ? target.vendorId : b.vendorId);
  if (moved) await assertNothingLeftBehind(id, belongs);
  if (b.isActive === false && id === actor.id) throw createError({ statusCode: 409, statusMessage: "You can't deactivate your own account." });
  const everywhere = !belongs.customerId && !belongs.someCustomers;
  if (b.isActive === false || b.roleId || !everywhere) await assertAdminRemains({ userId: id, active: b.isActive !== false && everywhere, roleId: b.roleId });
  if (id === actor.id && !everywhere) throw createError({ statusCode: 409, statusMessage: "You can't remove your own access to the other customers." });

  const passwordHash = b.password === undefined ? undefined : b.password ? await hashPassword(b.password) : null;
  const leftGroups = await db.transaction(async (tx) => {
    there(
      await tx.User.where({ id }).updateFirst({
        name: b.name,
        title: b.title,
        phone: b.phone,
        roleId: b.roleId,
        isActive: b.isActive,
        vendorId: b.vendorId,
        ...(moved && { customerId: belongs.customerId, someCustomers: belongs.someCustomers }),
        passwordHash,
      }),
    );
    if (!moved) return [];
    await tx.CustomerStaff.where({ userId: id }).deleteAndCount();
    if (belongs.someCustomers) await addAll(tx, "CustomerStaff", [...new Set(belongs.worksFor)].map((customerId) => ({ customerId, userId: id })));
    return leaveOtherGroups(tx, { id, customerId: belongs.customerId, someCustomers: belongs.someCustomers });
  });
  // Losing access or a password reset ends every open session.
  if (b.isActive === false || b.password !== undefined || (b.roleId && b.roleId !== target.roleId)) await revokeUserSessions(id, id === actor.id ? currentSessionId(event) : null);
  if (b.password !== undefined) await endConnectionsOf(id, "admin");

  // What is open in the live editors counts from now on too.
  if (moved) await collabRooms.recheck();

  const action = b.isActive === false ? "deactivated_user" : "updated_user";
  await recordActivity(event, { actor, action, entityType: "user", entityId: id, metadata: { name: b.name ?? target.name, changed: Object.keys(b).filter((k) => k !== "password").concat(b.password !== undefined ? ["password"] : []), leftGroups: leftGroups.join(", ") } });
  return { leftGroups };
});
