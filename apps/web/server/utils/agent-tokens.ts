import { TOKEN_RIGHTS } from "@flawtrail/core";
import { addAll, type CollectionRowOf, count, type Db } from "@flawtrail/db";
import type { H3Event } from "h3";
import { z } from "zod";
import { ACCOUNT, type SessionUser } from "./auth";
import { checkInventories, letSourceIn, opensInventory, whoseInventories } from "./key-inventories";
import { sayError } from "./say";

// Making an API key: what it may do, where it works and for how long, chosen in
// one go (Settings > Agents and API keys). This is for the key of an agent; own-keys.ts
// has those that people make for themselves. Whoever makes one can't give more
// than they have themselves: they see every engagement that it opens, can change
// the team of those the agent isn't on yet, and when it may create engagements,
// they plan them too and reach the customers it reaches.

export const newTokenSchema = z.object({
  name: z.string().trim().min(1).max(80),
  /** Besides reading. */
  rights: z.array(z.enum(TOKEN_RIGHTS)).max(TOKEN_RIGHTS.length),
  /** It opens all that its owner can write in, now and later. Otherwise only `engagementIds`, and what it makes. Said in so many words: nothing chosen is never everything. */
  all: z.boolean(),
  /** An agent goes on the team of those it isn't on yet. */
  engagementIds: z.array(z.string().max(64)).max(200).default([]),
  /** Whose asset inventory it opens, when it has a right to that: ids of customers, "own" for the organisation's, or "*" for all that whoever makes the key can open. */
  inventoryOf: z.array(z.string().max(64)).max(200).default([]),
  expiresInDays: z.number().int().min(1).max(365).optional(),
});
export type NewToken = z.infer<typeof newTokenSchema>;
/** Whether a key is of use without an engagement: it makes them, or has report themes or an asset inventory to work on, which belong to none. */
export const worksWithout = (rights: NewToken["rights"]): boolean => rights.includes("engagements") || rights.includes("themes") || opensInventory(rights);
type Owner = CollectionRowOf<ReturnType<typeof ACCOUNT>>;

/** Who can own an agent: somebody of ours. */
export async function requireOwner(id: string): Promise<Owner> {
  const owner = await db.User.where({ id, kind: "human", isActive: true, customerId: null }).with(ACCOUNT).first();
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
  if (b.rights.includes("themes")) {
    if (!mayGiveThemes(actor)) throw sayError(403, "agent.youMayNotDesign");
    if (owner?.vendorId) throw sayError(403, "agent.notForConsultancies");
  }
  if (opensInventory(b.rights) && owner?.vendorId) throw sayError(403, "agent.noInventoryForConsultancies");
  await checkInventories(actor, b.rights, b.inventoryOf, agentId);
  if (b.all) {
    // It isn't put on any team now: it joins one when it starts to work there.
    if (!owner) throw sayError(409, "agent.chooseOwner");
    if (!mayFollow(owner, actor)) throw sayError(403, "agent.ownerOpensMore", { name: owner.name });
    return [];
  }
  if (!b.engagementIds.length && !worksWithout(b.rights)) throw sayError(400, "agent.chooseEngagement");

  const ids = [...new Set(b.engagementIds)];
  const on = agentId ? await db.Engagement.where((e) => e.id.in(ids)).where((e) => e.members.some({ userId: agentId })).where(fullScope(actor)).select("id").all() : [];
  const join = ids.filter((id) => !on.some((e) => e.id === id));
  if ((await count(db.Engagement.where((e) => e.id.in(join)).where(planScope(actor)))) !== join.length) throw sayError(409, "agent.engagementsChanged");
  return join;
}

/** Makes the key that `checkToken` or `checkOwnKey` let through, for an agent or a person. The secret is only in what this answers. */
export async function issueToken(tx: Db, actor: SessionUser, holder: { id: string; name: string }, b: NewToken, join: string[] = []) {
  const t = newApiToken();
  const userId = holder.id;
  await addAll(tx, "EngagementMember", join.map((engagementId) => ({ engagementId, userId, role: "agent" })), { skip: true });
  await letSourceIn(tx, holder, b.rights, b.inventoryOf);
  const row = await tx.ApiToken.create({
    name: b.name,
    prefix: t.prefix,
    tokenHash: t.hash,
    userId,
    rights: TOKEN_RIGHTS.filter((r) => b.rights.includes(r)),
    followsOwner: b.all,
    engagementIds: b.all ? [] : [...new Set(b.engagementIds)],
    inventoryOf: whoseInventories(b.rights, b.inventoryOf),
    expiresAt: b.expiresInDays ? new Date(Date.now() + b.expiresInDays * 86_400_000) : null,
    createdById: actor.id,
  });
  return { row, secret: t.secret };
}
type Issued = Awaited<ReturnType<typeof issueToken>>;

/** Writes it down, and says what the person gets to see. `agent`: whose key it is, when it isn't their own. */
export async function tokenIssued(event: H3Event, actor: SessionUser, agent: { id: string; name: string } | null, { row, secret }: Issued, join: string[] = []) {
  const expiresAt = row.expiresAt?.toISOString() ?? null;
  await recordActivity(event, { actor, action: "issued_token", entityType: "token", entityId: row.id, metadata: { ...(agent && { agent: agent.name, agentId: agent.id }), name: row.name, may: ["read", ...row.rights], engagements: row.followsOwner ? `all that ${agent ? "its owner" : "they"} can write in` : row.engagementIds.length, ...(row.inventoryOf.length && { inventories: row.inventoryOf.includes("*") ? "all" : row.inventoryOf.length }), expiresAt } });
  for (const engagementId of join) await recordActivity(event, { actor, action: "updated_team", entityType: "engagement", entityId: engagementId, engagementId, metadata: { added: [agent!.name] } });
  return { id: row.id, name: row.name, prefix: row.prefix, rights: row.rights, reach: reachOf(row), engagementIds: row.engagementIds, inventoryOf: row.inventoryOf, expiresAt, createdAt: row.createdAt.toISOString(), secret };
}

/** Where a key works. owner: in all that its owner can write in. teams: wherever its agent is on the team, which no new key does. some: in those chosen for it. */
export const reachOf = (t: { followsOwner: boolean; everywhere: boolean }): "owner" | "teams" | "some" => (t.followsOwner ? "owner" : t.everywhere ? "teams" : "some");
