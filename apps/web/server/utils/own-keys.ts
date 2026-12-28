import type { Prisma } from "@flawtrail/db";
import type { H3Event } from "h3";
import { z } from "zod";
import type { SessionUser } from "./auth";
import { sayError } from "./say";

// API keys that people make for themselves, for a script or a tool they work in.
// One works as the person who made it: what it sends is theirs, and it never does
// or reaches more than they do right now (callerOfKey in auth.ts). Who may have
// them is the same rule as for connecting an app. It opens only /api/v1. No page,
// and nothing a page asks, takes a key, so a key can't make another one.

/** `password`: when they signed in a while ago. A key works for longer than a session, so an open one isn't enough. */
export const newOwnKeySchema = newTokenSchema.extend({ password: z.string().max(500).default("") });

/** Besides reading: what they could let a key do. */
export const ownRights = (me: SessionUser): NewToken["rights"] => [...(can(me, "findings.write") ? (["findings", "report", "log"] as const) : []), ...(can(me, "imports.run") ? (["imports"] as const) : []), ...(can(me, "engagements.manage") ? (["engagements"] as const) : [])];

/** Refuses what they can't do themselves. */
export async function checkOwnKey(me: SessionUser, b: NewToken): Promise<void> {
  if (!mayHaveKeys(me, await connectionRules())) throw sayError(403, "token.youMayNot");
  const may = ownRights(me);
  if (b.rights.some((r) => !may.includes(r))) throw sayError(403, "token.moreThanYou");
  if (b.all) return;
  if (!b.engagementIds.length && !b.rights.includes("engagements")) throw sayError(400, "agent.chooseEngagement");
  const ids = [...new Set(b.engagementIds)];
  if ((await prisma.engagement.count({ where: { AND: [{ id: { in: ids } }, writeScope(me)] } })) !== ids.length) throw sayError(409, "token.engagementsChanged");
}

/** Revokes one: somebody's own, or any for whoever manages agents. Doing it again changes nothing. */
export async function revokeKey(event: H3Event, actor: SessionUser, where: { id: string; userId?: string }): Promise<void> {
  const t = await prisma.apiToken.findFirst({ where, select: { id: true, name: true, prefix: true, user: { select: { id: true, name: true, kind: true } } } });
  if (!t) throw sayError(404, "token.gone");
  const { count } = await prisma.apiToken.updateMany({ where: { id: t.id, revokedAt: null }, data: { revokedAt: new Date() } });
  if (!count) return;
  const whose = t.user.kind === "agent" ? { agent: t.user.name, agentId: t.user.id } : t.user.id === actor.id ? {} : { person: t.user.name };
  await recordActivity(event, { actor, action: "revoked_token", entityType: "token", entityId: t.id, metadata: { ...whose, name: t.name, prefix: t.prefix } });
}

/** The keys of people that still count, the newest first. Never the secrets. */
export async function listOwnKeys(where: Prisma.ApiTokenWhereInput, reader: SessionUser) {
  const [rows, rules] = await Promise.all([
    prisma.apiToken.findMany({ where: { AND: [where, { user: { kind: "human" } }, stillOpen()] }, orderBy: { createdAt: "desc" }, take: 500, include: withOwner() }),
    connectionRules(),
  ]);
  return Promise.all(
    rows.map(async (t) => {
      const caller = callerOfKey(t, rules);
      const reaches = caller && teamScope(caller);
      const [engagements, all] = reaches
        ? await Promise.all([prisma.engagement.findMany({ where: { AND: [reaches, await engagementScope(reader)] }, orderBy: { code: "asc" }, select: { id: true, code: true, title: true } }), prisma.engagement.count({ where: reaches })])
        : [[], 0];
      return {
        id: t.id,
        name: t.name,
        prefix: t.prefix,
        person: { id: t.user.id, name: t.user.name },
        rights: t.rights,
        reach: reachOf(t),
        /** What it reaches now, which can be less than what was chosen. */
        engagements,
        /** Others it reaches, which the reader can't open. */
        beyond: all - engagements.length,
        /** Whether it works now. Being deactivated or losing the right stops it, and getting that back starts it again. */
        works: !!caller,
        createdAt: t.createdAt.toISOString(),
        lastUsedAt: t.lastUsedAt?.toISOString() ?? null,
        lastUsedIp: t.lastUsedIp,
        expiresAt: t.expiresAt?.toISOString() ?? null,
      };
    }),
  );
}
