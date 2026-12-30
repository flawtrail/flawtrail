import { always, count, type Where } from "@flawtrail/db";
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
export const ownRights = (me: SessionUser): NewToken["rights"] => [...(can(me, "findings.write") ? (["findings", "report", "log"] as const) : []), ...(can(me, "imports.run") ? (["imports"] as const) : []), ...(can(me, "engagements.manage") ? (["engagements"] as const) : []), ...(mayGiveThemes(me) ? (["themes"] as const) : []), ...(["inventory", "inventory_read"] as const).filter((r) => mayGiveInventory(me, r))];

/** Refuses what they can't do themselves. */
export async function checkOwnKey(me: SessionUser, b: NewToken): Promise<void> {
  if (!mayHaveKeys(me, await connectionRules())) throw sayError(403, "token.youMayNot");
  const may = ownRights(me);
  if (b.rights.some((r) => !may.includes(r))) throw sayError(403, "token.moreThanYou");
  await checkInventories(me, b.rights, b.inventoryOf, me.id);
  if (b.all) return;
  if (!b.engagementIds.length && !worksWithout(b.rights)) throw sayError(400, "agent.chooseEngagement");
  const ids = [...new Set(b.engagementIds)];
  if ((await count(db.Engagement.where((e) => e.id.in(ids)).where(writeScope(me)))) !== ids.length) throw sayError(409, "token.engagementsChanged");
}

/** Revokes one: somebody's own, or any for whoever manages agents. Doing it again changes nothing. */
export async function revokeKey(event: H3Event, actor: SessionUser, where: { id: string; userId?: string }): Promise<void> {
  const t = await db.ApiToken.where(where).select("id", "name", "prefix").include("user", (u) => always(u.select("id", "name", "kind"))).first();
  if (!t) throw sayError(404, "token.gone");
  const count = await db.ApiToken.where({ id: t.id, revokedAt: null }).updateAndCount({ revokedAt: new Date() });
  if (!count) return;
  const whose = t.user.kind === "agent" ? { agent: t.user.name, agentId: t.user.id } : t.user.id === actor.id ? {} : { person: t.user.name };
  await recordActivity(event, { actor, action: "revoked_token", entityType: "token", entityId: t.id, metadata: { ...whose, name: t.name, prefix: t.prefix } });
}

/** The keys of people that still count, the newest first. Never the secrets. */
export async function listOwnKeys(where: Where<"ApiToken">, reader: SessionUser) {
  const [rows, rules] = await Promise.all([
    db.ApiToken.where(where).where((a) => a.user.some({ kind: "human" })).where(stillOpen()).orderBy((a) => a.createdAt.desc()).limit(500).with(withOwner).all(),
    connectionRules(),
  ]);
  const inventories = await inventoriesFor(reader, rows);
  return Promise.all(
    rows.map(async (t) => {
      const caller = callerOfKey(t, rules);
      const reaches = caller && teamScope(caller);
      const [engagements, all] = reaches
        ? await Promise.all([db.Engagement.where(reaches).where(await engagementScope(reader)).orderBy((e) => e.code.asc()).select("id", "code", "title").all(), count(db.Engagement.where(reaches))])
        : [[], 0];
      return {
        id: t.id,
        name: t.name,
        prefix: t.prefix,
        person: { id: t.user.id, name: t.user.name },
        rights: t.rights,
        inventories: inventories(t),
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
