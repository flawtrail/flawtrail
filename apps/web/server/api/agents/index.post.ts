import { randomBytes } from "node:crypto";
import { z } from "zod";

// Create an agent account, with its first token when that comes along. It
// signs in only with API tokens (no password).
const body = z.object({
  name: z.string().trim().min(1).max(120),
  description: z.string().trim().max(1000).default(""),
  ownerId: z.string().max(64).nullable().optional(),
  token: newTokenSchema.optional(),
});

export default defineEventHandler(async (event) => {
  const actor = await requirePermission(event, "agents.manage");
  await throttle(event, `token:${actor.id}`, { limit: 20, windowMs: 10 * 60_000, lockMs: 60_000 });
  const b = await readValid(event, body);
  const role = await prisma.role.findUnique({ where: { key: "agent" } });
  if (!role) throw sayError(409, "agent.roleMissing");
  const owner = await requireOwner(b.ownerId ?? actor.id);
  const join = b.token ? await checkToken(actor, b.token, null, owner) : [];
  const slug = b.name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || "agent";
  const { agent, issued } = await prisma.$transaction(async (tx) => {
    const agent = await tx.user.create({
      data: {
        kind: "agent",
        name: b.name,
        description: b.description,
        email: `${slug}-${randomBytes(4).toString("hex")}@agents.invalid`,
        passwordHash: null,
        roleId: role.id,
        ownerId: owner.id,
        title: "AI agent",
      },
    });
    return { agent, issued: b.token ? await issueToken(tx, actor, agent.id, b.token, join) : null };
  });
  await recordActivity(event, { actor, action: "created_agent", entityType: "user", entityId: agent.id, metadata: { name: agent.name } });
  const token = issued && (await tokenIssued(event, actor, agent, issued, join));
  setResponseStatus(event, 201);
  return { id: agent.id, name: agent.name, description: agent.description, ownerId: agent.ownerId, isActive: agent.isActive, token };
});
