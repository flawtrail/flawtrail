import { TOKEN_RIGHTS } from "@flawtrail/core";
import type { Prisma } from "@flawtrail/db";
import type { H3Event } from "h3";
import { z } from "zod";
import { ACCOUNT, type SessionUser } from "./auth";
import { sayError } from "./say";

// Making a token for an agent: what it may do, where it works and for how long,
// chosen in one go (Settings > Agents and tokens). Whoever makes one can't give
// more than they have themselves: they see every engagement that it opens, can
// change the team of those the agent isn't on yet, and when the token may make
// engagements, they plan them too and reach the customers it reaches.

export const newTokenSchema = z.object({
  name: z.string().trim().min(1).max(80),
  /** Besides reading. */
  rights: z.array(z.enum(TOKEN_RIGHTS)).max(TOKEN_RIGHTS.length),
  /** It opens all that the agent is on, also what comes later. Otherwise only `engagementIds`. */
  everywhere: z.boolean(),
  /** The agent goes on the team of those it isn't on yet. */
  engagementIds: z.array(z.string().max(64)).max(200).default([]),
  expiresInDays: z.number().int().min(1).max(365).optional(),
});
export type NewToken = z.infer<typeof newTokenSchema>;
type Owner = Prisma.UserGetPayload<{ select: typeof ACCOUNT }>;

/** Who can look after an agent: somebody of ours. */
export async function requireOwner(id: string): Promise<Owner> {
  const owner = await prisma.user.findFirst({ where: { id, kind: "human", isActive: true, customerId: null }, select: ACCOUNT });
  if (!owner) throw sayError(400, "agent.chooseOwner");
  return owner;
}

/** Refuses what this person can't give. Answers with the engagements whose team the agent has to join. `agentId` is null for one that is made now. */
export async function checkToken(actor: SessionUser, b: NewToken, agentId: string | null, owner: Owner | null): Promise<string[]> {
  const makes = b.rights.includes("engagements");
  if (makes) {
    if (!can(actor, "engagements.manage")) throw sayError(403, "agent.youMayNotPlan");
    if (!owner) throw sayError(409, "agent.nobodyLeads");
    if (!mayLeadFor(owner)) throw sayError(409, "agent.ownerMayNotPlan", { name: owner.name });
    if (reachesMore(owner, actor)) throw sayError(403, "agent.ownerReachesMore", { name: owner.name });
  }
  if (!b.everywhere && !b.engagementIds.length && !makes) throw sayError(400, "agent.chooseEngagement");
  if (b.everywhere && agentId && (await engagementsBeyond(actor, agentId))) throw sayError(403, "agent.beyondYou");

  const ids = [...new Set(b.engagementIds)];
  const on = agentId ? await prisma.engagement.findMany({ where: { AND: [{ id: { in: ids } }, { members: { some: { userId: agentId } } }, fullScope(actor)] }, select: { id: true } }) : [];
  const join = ids.filter((id) => !on.some((e) => e.id === id));
  if ((await prisma.engagement.count({ where: { AND: [{ id: { in: join } }, planScope(actor)] } })) !== join.length) throw sayError(409, "agent.engagementsChanged");
  return join;
}

/** Makes the token that `checkToken` let through. The secret is only in what this answers. */
export async function issueToken(tx: Prisma.TransactionClient, actor: SessionUser, agentId: string, b: NewToken, join: string[]) {
  const t = newApiToken();
  await tx.engagementMember.createMany({ data: join.map((engagementId) => ({ engagementId, userId: agentId, role: "agent" })), skipDuplicates: true });
  const row = await tx.apiToken.create({
    data: {
      name: b.name,
      prefix: t.prefix,
      tokenHash: t.hash,
      userId: agentId,
      rights: TOKEN_RIGHTS.filter((r) => b.rights.includes(r)),
      everywhere: b.everywhere,
      engagementIds: b.everywhere ? [] : [...new Set(b.engagementIds)],
      expiresAt: b.expiresInDays ? new Date(Date.now() + b.expiresInDays * 86_400_000) : null,
      createdById: actor.id,
    },
  });
  return { row, secret: t.secret };
}
type Issued = Awaited<ReturnType<typeof issueToken>>;

/** Writes it down, and says what the person gets to see. */
export async function tokenIssued(event: H3Event, actor: SessionUser, agent: { id: string; name: string }, { row, secret }: Issued, join: string[]) {
  const expiresAt = row.expiresAt?.toISOString() ?? null;
  await recordActivity(event, { actor, action: "issued_token", entityType: "token", entityId: row.id, metadata: { agent: agent.name, agentId: agent.id, name: row.name, may: ["read", ...row.rights], engagements: row.everywhere ? "all it is on" : row.engagementIds.length, expiresAt } });
  for (const engagementId of join) await recordActivity(event, { actor, action: "updated_team", entityType: "engagement", entityId: engagementId, engagementId, metadata: { added: [agent.name] } });
  return { id: row.id, name: row.name, prefix: row.prefix, rights: row.rights, everywhere: row.everywhere, engagementIds: row.engagementIds, expiresAt, createdAt: row.createdAt.toISOString(), secret };
}
