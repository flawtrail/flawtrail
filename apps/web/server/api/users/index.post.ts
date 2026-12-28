import { z } from "zod";
import { BUILTIN_ROLES, PLUGIN_ROLE } from "@flawtrail/core";
import { hashPassword } from "@flawtrail/db";

const body = z.object({
  email: z.string().trim().toLowerCase().email().max(200),
  name: z.string().trim().min(1).max(120),
  title: z.string().trim().max(120).default(""),
  roleId: z.string().min(1),
  /** Consultants: the consultancy they work for. */
  vendorId: z.string().min(1).max(64).nullish(),
  /** Somebody at a customer; or a colleague who works for some customers only. */
  ...belongsShape,
  /** Leave empty for people who sign in with Microsoft or single sign-on. */
  password: z.string().max(500).default(""),
});

const AGENT_ROLES = new Set(BUILTIN_ROLES.filter((r) => r.agent).map((r) => r.key));

// Adds a person. AI agents are created under Settings → Agents instead.
export default defineEventHandler(async (event) => {
  const actor = await requirePermission(event, "users.manage");
  const b = await readValid(event, body);
  if (b.password && b.password.length < PASSWORD_MIN) throw createError({ statusCode: 400, statusMessage: `Passwords need at least ${PASSWORD_MIN} characters.` });
  if (await prisma.user.findUnique({ where: { email: b.email } })) throw createError({ statusCode: 409, statusMessage: "Someone already has that email address." });
  const role = await prisma.role.findUnique({ where: { id: b.roleId } });
  if (!role || role.key === PLUGIN_ROLE) throw createError({ statusCode: 400, statusMessage: "Choose a role." });
  if (AGENT_ROLES.has(role.key)) throw createError({ statusCode: 400, statusMessage: "That role is for AI agents. Create agents under Settings → Agents and API keys." });
  assertWithinReach(actor, role.permissions, "You can't give somebody a role with more permissions than your own.");
  const vendor = b.vendorId ? await prisma.vendor.findUnique({ where: { id: b.vendorId } }) : null;
  if (b.vendorId && (!vendor || vendor.archived)) throw createError({ statusCode: 400, statusMessage: "That consultancy doesn't exist." });
  const belongs = { customerId: b.customerId ?? null, someCustomers: !b.customerId && !!b.someCustomers, worksFor: b.worksFor ?? [] };
  await assertBelongs(belongs, role, vendor?.id ?? null);
  const user = await prisma.user.create({
    data: { email: b.email, name: b.name, title: b.title, kind: "human", roleId: role.id, vendorId: vendor?.id ?? null, customerId: belongs.customerId, someCustomers: belongs.someCustomers, ...(belongs.someCustomers ? { worksFor: { create: [...new Set(belongs.worksFor)].map((customerId) => ({ customerId })) } } : {}), passwordHash: b.password ? await hashPassword(b.password) : null },
  });
  await recordActivity(event, { actor, action: "created_user", entityType: "user", entityId: user.id, metadata: { name: user.name, role: role.key, vendor: vendor?.name ?? null, ...(belongs.customerId ? { customer: belongs.customerId } : belongs.someCustomers ? { customers: belongs.worksFor } : {}), password: !!b.password } });
  return { id: user.id };
});
