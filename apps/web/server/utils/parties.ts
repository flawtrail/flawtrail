import type { OwnerRole } from "@flawtrail/core";
import { always, and, type CollectionRowOf, sql } from "@flawtrail/db";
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

const personSelect = db.User.fragment((u) => u.select("id", "name", "title"));
const groupSelect = db.Group.fragment((g) => g.select("id", "name"));
export const ownersSelect = db.System.fragment((s) =>
  s
    .include("owners", (o) => o.select("role", "createdAt").include("user", (u) => always(u.with(personSelect))))
    .include("ownerGroups", (o) => o.select("role", "createdAt").include("group", (g) => always(g.with(groupSelect)))),
);
export const fixersSelect = db.Finding.fragment((f) =>
  f
    .include("fixers", (x) => x.select("createdAt").include("user", (u) => always(u.with(personSelect))))
    .include("fixerGroups", (x) => x.select("createdAt").include("group", (g) => always(g.with(groupSelect)))),
);
type Owners = Pick<CollectionRowOf<ReturnType<typeof ownersSelect>>, "owners" | "ownerGroups">;
type Fixers = Pick<CollectionRowOf<ReturnType<typeof fixersSelect>>, "fixers" | "fixerGroups">;

type Named = { id: string; name: string };
const inOrder = <T extends { createdAt: Date }>(rows: T[]) => rows.sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
const personOf = (u: Named & { title: string }): Party => ({ kind: "person", id: u.id, name: u.name, title: u.title });
const groupOf = (g: Named): Party => ({ kind: "group", id: g.id, name: g.name, title: "" });

/** Who looks after a system, the first who got it first. */
export const ownerList = (s: Owners): (Party & { role: OwnerRole })[] =>
  inOrder([...s.owners.map((o) => ({ ...o, who: personOf(o.user) })), ...s.ownerGroups.map((o) => ({ ...o, who: groupOf(o.group) }))]).map((o) => ({ ...o.who, role: o.role === "technical" ? "technical" : "owner" }));

/** Who was asked to fix a finding, the first who was asked first. */
export const fixerList = (f: Fixers): Party[] =>
  inOrder([...f.fixers.map((x) => ({ ...x, who: personOf(x.user) })), ...f.fixerGroups.map((x) => ({ ...x, who: groupOf(x.group) }))]).map((x) => x.who);

/** The same for many findings at once. */
export async function fixersPer(findingIds: string[]): Promise<Map<string, Party[]>> {
  const rows = await db.rows(
    sql`
      SELECT "findingId", 'person' AS kind, id, name, title, f."createdAt" AS since
      FROM "FindingFixer" f JOIN "User" ON id = "userId" WHERE "findingId" = ANY(${findingIds}::text[])
      UNION ALL
      SELECT "findingId", 'group', id, name, '', f."createdAt"
      FROM "FindingFixerGroup" f JOIN "Group" ON id = "groupId" WHERE "findingId" = ANY(${findingIds}::text[])
      ORDER BY since, kind DESC`,
    { findingId: "text", kind: "text", id: "text", name: "text", title: "text" },
  );
  const per = new Map(findingIds.map((id): [string, Party[]] => [id, []]));
  for (const { findingId, kind, ...who } of rows) per.get(findingId)!.push({ kind: kind as Party["kind"], ...who });
  return per;
}

export const sameParty = (a: PartyRef, b: PartyRef) => a.kind === b.kind && a.id === b.id;
export const idsOf = (list: PartyRef[], kind: PartyRef["kind"]) => list.filter((p) => p.kind === kind).map((p) => p.id);
export const partyNames = (list: { name: string }[]) => list.map((p) => p.name).join(", ");

/** The people and groups of a list that this person can give something of this customer (null: the organisation itself). All of them, or it is refused. */
export async function requireParties(user: SessionUser, list: PartyRef[], customerId: string | null, refusal: string): Promise<Party[]> {
  const [people, groups] = await Promise.all([
    db.User.where((u) => and(u.id.in(idsOf(list, "person")), u.isActive.eq(true), u.kind.eq("human"), peopleNear(user)(u), peopleFor(customerId)(u))).with(personSelect).all(),
    db.Group.where((g) => and(g.id.in(idsOf(list, "group")), peopleNear(user)(g), groupsFor(customerId)(g))).with(groupSelect).all(),
  ]);
  const known = [...people.map(personOf), ...groups.map(groupOf)];
  return list.map((p) => {
    const found = known.find((k) => sameParty(k, p));
    if (!found) throw createError({ statusCode: 400, statusMessage: refusal });
    return found;
  });
}
