import { randomBytes } from "node:crypto";
import { z } from "zod";

// Create an agent account. It signs in only with API tokens (no password);
// add it to an engagement's team to let it work there.
const body = z.object({
  name: z.string().trim().min(1).max(120),
  description: z.string().trim().max(1000).default(""),
  ownerId: z.string().max(64).nullable().optional(),
});

export default defineEventHandler(async (event) => {
  const actor = await requirePermission(event, "agents.manage");
  const b = await readValid(event, body);
  const role = await prisma.role.findUnique({ where: { key: "agent" } });
  if (!role) throw createError({ statusCode: 409, statusMessage: "The agent role is missing. Restore it under Roles first." });
  if (b.ownerId) {
    const owner = await prisma.user.findFirst({ where: { id: b.ownerId, kind: "human", isActive: true, customerId: null } });
    if (!owner) throw createError({ statusCode: 400, statusMessage: "Choose an active person to look after this agent." });
  }
  const slug = b.name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || "agent";
  const agent = await prisma.user.create({
    data: {
      kind: "agent",
      name: b.name,
      description: b.description,
      email: `${slug}-${randomBytes(4).toString("hex")}@agents.invalid`,
      passwordHash: null,
      roleId: role.id,
      ownerId: b.ownerId ?? actor.id,
      title: "AI agent",
    },
  });
  await recordActivity(event, { actor, action: "created_agent", entityType: "user", entityId: agent.id, metadata: { name: agent.name } });
  setResponseStatus(event, 201);
  return { id: agent.id, name: agent.name, description: agent.description, ownerId: agent.ownerId, isActive: agent.isActive };
});
