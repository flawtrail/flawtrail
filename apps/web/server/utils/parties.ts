import type { OwnerRole } from "@flawtrail/core";
import type { Prisma } from "@flawtrail/db";
import { z } from "zod";
import type { SessionUser } from "./auth";

// Who looks after a system, and who fixes a finding: people and groups, in one
// list. What a group gets, everybody in it gets (packages/db/src/access.ts).

export const partySchema = z.object({ kind: z.enum(["person", "group"]), id: z.string().max(64) });
export type PartyRef = z.infer<typeof partySchema>;
export interface Party extends PartyRef {
  name: string;
  /** What a person does. A group has none. */
  title: string;
}

const personSelect = { select: { id: true, name: true, title: true } } as const;
const groupSelect = { select: { id: true, name: true } } as const;
export const ownersSelect = {
  owners: { select: { role: true, createdAt: true, user: personSelect } },
  ownerGroups: { select: { role: true, createdAt: true, group: groupSelect } },
} satisfies Prisma.SystemSelect;
export const fixersSelect = {
  fixers: { select: { createdAt: true, user: personSelect } },
  fixerGroups: { select: { createdAt: true, group: groupSelect } },
} satisfies Prisma.FindingSelect;

type Named = { id: string; name: string };
const inOrder = <T extends { createdAt: Date }>(rows: T[]) => rows.sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
const personOf = (u: Named & { title: string }): Party => ({ kind: "person", id: u.id, name: u.name, title: u.title });
const groupOf = (g: Named): Party => ({ kind: "group", id: g.id, name: g.name, title: "" });

/** Who looks after a system, the first who got it first. */
export const ownerList = (s: Prisma.SystemGetPayload<{ select: typeof ownersSelect }>): (Party & { role: OwnerRole })[] =>
  inOrder([...s.owners.map((o) => ({ ...o, who: personOf(o.user) })), ...s.ownerGroups.map((o) => ({ ...o, who: groupOf(o.group) }))]).map((o) => ({ ...o.who, role: o.role === "technical" ? "technical" : "owner" }));

/** Who was asked to fix a finding, the first who was asked first. */
export const fixerList = (f: Prisma.FindingGetPayload<{ select: typeof fixersSelect }>): Party[] =>
  inOrder([...f.fixers.map((x) => ({ ...x, who: personOf(x.user) })), ...f.fixerGroups.map((x) => ({ ...x, who: groupOf(x.group) }))]).map((x) => x.who);

export const sameParty = (a: PartyRef, b: PartyRef) => a.kind === b.kind && a.id === b.id;
export const idsOf = (list: PartyRef[], kind: PartyRef["kind"]) => list.filter((p) => p.kind === kind).map((p) => p.id);
export const partyNames = (list: { name: string }[]) => list.map((p) => p.name).join(", ");

/** The people and groups of a list that this person can give something of this customer (null: the organisation itself). All of them, or it is refused. */
export async function requireParties(user: SessionUser, list: PartyRef[], customerId: string | null, refusal: string): Promise<Party[]> {
  const [people, groups] = await Promise.all([
    prisma.user.findMany({ where: { AND: [{ id: { in: idsOf(list, "person") }, isActive: true, kind: "human" }, peopleNear(user), peopleFor(customerId)] }, ...personSelect }),
    prisma.group.findMany({ where: { AND: [{ id: { in: idsOf(list, "group") } }, peopleNear(user), groupsFor(customerId)] }, ...groupSelect }),
  ]);
  const known = [...people.map(personOf), ...groups.map(groupOf)];
  return list.map((p) => {
    const found = known.find((k) => sameParty(k, p));
    if (!found) throw createError({ statusCode: 400, statusMessage: refusal });
    return found;
  });
}
