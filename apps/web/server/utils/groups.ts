import { addAll, always, and, count, type Db, everything, holds, not, same, there, type Where } from "@flawtrail/db";
import type { H3Event } from "h3";
import { z } from "zod";
import type { SessionUser } from "./auth";
import type { ResolvedProvider } from "./auth-providers";

// Groups of people. In one with a `source` the sign-in service says who is in
// it: that is read when somebody signs in there, and nobody changes it here.

export interface SeenGroup {
  /** The object ID in Entra; a name, a path or an ID elsewhere. */
  id: string;
  /** "" when the service doesn't say. */
  name: string;
}

/** Whoever says it signs people in here: of an older address of the service nothing counts any more. */
const issuerOf = (p: Pick<ResolvedProvider, "id" | "issuer">) => (p.id === "oidc" ? p.issuer.replace(/\/+$/, "") : "");
export const identityKey = (p: Pick<ResolvedProvider, "id" | "issuer">, subject: string) => ({ provider: p.id, issuer: issuerOf(p), subject });

export const cleanGroupId = (source: string, id: string) => (source === "microsoft" ? id.trim().toLowerCase() : id.trim());

/**
 * Somebody signed in, and this is what the service says they are in. Groups that
 * people are added to here stay as they are.
 */
export async function syncGroups(event: H3Event, p: ResolvedProvider, userId: string, theirs: SeenGroup[]): Promise<void> {
  const change = await db.transaction(async (tx) => {
    const user = there(await tx.User.where({ id: userId }).select("id", "customerId", "someCustomers").first());
    const is = await tx.GroupMember.where((g) => and(g.userId.eq(userId), g.group.some({ source: p.id }))).select("groupId").include("group", (g) => always(g.select("id", "name"))).all();
    const should = await tx.Group.where((gr) => and(gr.source.eq(p.id), gr.externalId.in(theirs.map((g) => g.id)))).where(groupsWith(user)).select("id", "name").all();
    const added = should.filter((g) => !is.some((m) => m.group.id === g.id));
    const removed = is.map((m) => m.group).filter((g) => !should.some((s) => s.id === g.id));
    await addAll(tx, "GroupMember", added.map((g) => ({ groupId: g.id, userId })), { skip: true });
    await tx.GroupMember.where((gr) => and(gr.userId.eq(userId), gr.groupId.in(removed.map((g) => g.id)))).deleteAndCount();
    return { added, removed };
  });
  if (!change.added.length && !change.removed.length) return;
  await recordActivity(event, { actor: userId, action: "synced_groups", entityType: "user", entityId: userId, metadata: { via: p.label, added: partyNames(change.added), removed: partyNames(change.removed) } });
}

/** Who is in a group that a sign-in service keeps: everybody it said that about when they last signed in there. */
export async function membersSeen(tx: Db, p: ResolvedProvider, externalId: string, customerId: string | null): Promise<string[]> {
  const rows = await tx.OAuthIdentity.where((o) => and(o.provider.eq(p.id), o.issuer.eq(issuerOf(p)), holds(o.groups, [{ id: externalId }]), o.user.some(membersFor(customerId)))).select("userId").all();
  return [...new Set(rows.map((r) => r.userId))];
}

/** The groups a service has mentioned, with how many are in each, to choose from. */
export async function groupsSeen(p: ResolvedProvider): Promise<(SeenGroup & { people: number })[]> {
  const rows = await db.OAuthIdentity.where((o) => and(o.provider.eq(p.id), o.issuer.eq(issuerOf(p)), o.groupsAt.isNotNull())).limit(5000).select("groups").all();
  const seen = new Map<string, SeenGroup & { people: number }>();
  for (const g of rows.flatMap((r) => r.groups as unknown as SeenGroup[])) {
    const known = seen.get(g.id);
    if (known) known.people++;
    else seen.set(g.id, { ...g, people: 1 });
  }
  return [...seen.values()].sort((a, b) => (a.name || a.id).localeCompare(b.name || b.id)).slice(0, 500);
}

/** Refuse a second one of the same name for the same customer: nobody could tell them apart. */
export async function assertGroupNameFree(name: string, customerId: string | null, selfId: string | null) {
  const clash = await count(db.Group.where((g) => and(same(g.name, name), g.customerId.eq(customerId), (selfId ? g.id.neq(selfId) : everything()))));
  if (clash) throw createError({ statusCode: 409, statusMessage: `A group called "${name}" already exists.` });
}

/** Refuse a change to who is in a group that gets at something this person can't open: they could let themselves in. */
export async function assertGroupWithinReach(actor: SessionUser, groupId: string) {
  if (can(actor, "settings.manage")) return;
  const systems: Where<"System"> = (s) => s.ownerGroups.some({ groupId });
  const fixes: Where<"Finding"> = (f) => and(f.fixerGroups.some({ groupId }), f.releasedAt.isNotNull());
  const [all, seen, toFix, seenToFix] = await Promise.all([
    count(db.System.where(systems)),
    count(db.System.where(systems).where(systemScope(actor))),
    count(db.Finding.where(fixes)),
    count(db.Finding.where(fixes).where(await findingScope(actor))),
  ]);
  if (seen < all || seenToFix < toFix) deny("This group works on something you don't have access to, so only an administrator can change it.");
}

/** The people for a group, all of them, or it is refused. */
export async function requireMembers(ids: string[], customerId: string | null) {
  const people = await db.User.where((u) => and(u.id.in(ids), u.isActive.eq(true))).where(membersFor(customerId)).select("id", "name").all();
  if (people.length !== new Set(ids).size) throw createError({ statusCode: 400, statusMessage: customerId ? "Choose active people at this customer, or people in your organisation with access to it." : "Choose active people in your organisation." });
  return people;
}

/** Take somebody out of the groups they can't be in any more, because they now belong somewhere else. The names of those groups. */
export async function leaveOtherGroups(tx: Db, p: { id: string; customerId: string | null; someCustomers: boolean }): Promise<string[]> {
  // Otherwise every group is open to them.
  if (!p.customerId && !p.someCustomers) return [];
  const left = await tx.Group.where((g) => g.members.some({ userId: p.id })).where((g) => not(groupsWith(p)(g))).select("id", "name").all();
  await tx.GroupMember.where((gr) => and(gr.userId.eq(p.id), gr.groupId.in(left.map((g) => g.id)))).deleteAndCount();
  return left.map((g) => g.name);
}

/** Who is in a group: these people, or those the sign-in service says. */
export const membersShape = {
  source: z.enum(["", "microsoft", "oidc"]).optional(),
  externalId: z.string().trim().max(200).optional(),
  memberIds: z.array(z.string().max(64)).max(500).optional(),
};

/** `was`: people who are in it already, and needn't be checked again. */
export async function membersFrom(b: { source?: string; externalId?: string; memberIds?: string[] }, customerId: string | null, was: ReadonlySet<string> = new Set()) {
  const ids = [...new Set(b.memberIds ?? [])];
  if (!b.source) {
    await requireMembers(ids.filter((id) => !was.has(id)), customerId);
    return { source: "", externalId: "", members: async () => ids };
  }
  const p = (await loadAuthProviders()).find((x) => x.id === b.source);
  const externalId = cleanGroupId(b.source, b.externalId ?? "");
  if (!p?.groupSync) throw createError({ statusCode: 409, statusMessage: "Turn on Sync groups under Settings → Sign-in first." });
  if (!externalId) throw createError({ statusCode: 400, statusMessage: "Enter the group's ID or name in the sign-in service." });
  return { source: b.source, externalId, members: (tx: Db) => membersSeen(tx, p, externalId, customerId) };
}
