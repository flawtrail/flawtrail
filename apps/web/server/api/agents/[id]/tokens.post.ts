import { z } from "zod";

// Issue an API token for an agent. The secret is shown once, in this
// response; only its hash is stored.
const body = z.object({
  name: z.string().trim().min(1).max(80),
  scope: z.enum(["read", "write"]).default("write"),
  expiresInDays: z.number().int().min(1).max(365).optional(),
});

export default defineEventHandler(async (event) => {
  const actor = await requirePermission(event, "agents.manage");
  await throttle(event, `token:${actor.id}`, { limit: 20, windowMs: 10 * 60_000, lockMs: 60_000 });
  const id = param(event);
  const b = await readValid(event, body);
  const agent = await prisma.user.findFirst({ where: { id, kind: "agent" } });
  if (!agent) notFound("That agent");
  if (isConnectedApp(agent.email)) throw createError({ statusCode: 409, statusMessage: "This agent belongs to a connected app and gets no tokens. Create an agent for scripts." });
  if (!agent.isActive) throw createError({ statusCode: 409, statusMessage: "Switch the agent on before issuing it a token." });
  if (await engagementsBeyond(actor, id)) deny("This agent is on an engagement that you can't open, and a token of it could. Ask somebody who can.");
  const t = newApiToken();
  const expiresAt = b.expiresInDays ? new Date(Date.now() + b.expiresInDays * 86_400_000) : null;
  const row = await prisma.apiToken.create({ data: { name: b.name, prefix: t.prefix, tokenHash: t.hash, userId: agent.id, scope: b.scope, expiresAt, createdById: actor.id } });
  await recordActivity(event, { actor, action: "issued_token", entityType: "token", entityId: row.id, metadata: { agent: agent.name, agentId: agent.id, name: row.name, scope: row.scope, expiresAt: expiresAt?.toISOString() ?? null } });
  setResponseStatus(event, 201);
  return { id: row.id, name: row.name, prefix: row.prefix, scope: row.scope, expiresAt: expiresAt?.toISOString() ?? null, createdAt: row.createdAt.toISOString(), secret: t.secret };
});
