import { CUSTOMER_PERMISSIONS, EVERYWHERE_PERMISSIONS, OPEN_ENGAGEMENTS, hasPermission, type MemberRole, type OwnerRole, type Permission } from "@flawtrail/core";
import { ANY_INVENTORY, OWN_INVENTORY, reaches } from "@flawtrail/core/inventory";
import { and, or, type CollectionRowOf } from "@prisma/orm-postgres/orm-client";
import { db, type Db, type Row } from "./client";
import { allOf, always, anyOf, count, everything, has, hasAll, hasSome, nothing, type Condition, type On, type Where } from "./query";

type Engagement = Row<"Engagement">;
type Finding = Row<"Finding">;

// Who sees what. Everything that reads or changes an engagement or a finding
// goes through here, so the rules live in one place. The web app asks for every
// request (apps/web/server/utils/access.ts), and an email asks once more before
// it is sent:
//
// - The testing team (engagement members, and everyone with
//   engagements.view_all) sees an engagement in full: triage, drafts, QA,
//   internal comments, the journal.
// - System owners see only released findings on systems they own, the shared
//   discussion on them and the delivered report. Never drafts, never internal
//   threads. systems.view_all widens that to every system. Whoever was asked to
//   fix a finding sees that one too.
// - A group (Group in the schema) can own a system or fix a finding like a person
//   does, and then everybody in it does.
// - Consultants (no view_all) see only engagements they are members of.
// - Agents see the engagements they are members of, through the API. A key can
//   be limited to some of those, or open all that the owner of the agent writes
//   in. An agent that somebody connected by signing in sees what they chose for
//   it, and only while they could still choose it. An API key of a person opens
//   what they chose for it, of what they write in themselves.
//
// Around all of that are the walls between customers. An engagement and a system
// belong to one customer, or to the organisation itself. Whoever isn't let in
// there (Viewer.customers) sees none of it, not even when they are on the team,
// own the system or were asked to fix the finding, themselves or in a group. And people who work at a
// customer are never part of a team: they see what was released to them.

/** Who asks: a person, or an agent with what its token allows. */
export interface Viewer {
  id: string;
  permissions: readonly string[];
  /** The only customers they are let in to; null: not limited. */
  customers: readonly string[] | null;
  /** They work at a customer, not here. */
  outside: boolean;
  /** An agent's key that was limited: the only engagements it opens, of those the agent is on. */
  onlyIn?: readonly string[];
  /**
   * Whose access it is held to, as that is now: who connected an app, who owns an agent with a key for all of theirs, or whose
   * own API key it is. Then that is the same account as the viewer. `everywhere`: all they can write in, or else the engagements
   * they chose. `aiBlockedLabels`: what is kept away from AI stays closed, by the lead or by these classifications. Null: a person decided that it is open.
   */
  actsFor?: Viewer & { everywhere: boolean; engagementIds: string[]; direct: boolean; aiBlockedLabels: readonly string[] | null };
  /**
   * An agent, an app or a key that was let in to the asset inventory: whose (ids of customers, "own", or "*"), and who
   * let it in. It sees no more than they do now. Without this it sees none of it, whatever engagements it opens.
   */
  inventory?: { of: readonly string[]; through: Viewer };
}
const can = (user: Viewer, p: Permission) => hasPermission(user.permissions, p);

/** What `viewerOf` needs of a user: db.User.with(viewer). For more of them: a fragment that begins with select(...VIEWER, …). */
export const VIEWER = ["id", "customerId", "someCustomers"] as const;
export const viewer = db.User.fragment((u) => u.select(...VIEWER).include("worksFor", (w) => w.select("customerId")).include("role", (r) => always(r.select("permissions"))));

/** A user as the rules know them. The only place that says who is behind which wall. */
export function viewerOf(u: CollectionRowOf<ReturnType<typeof viewer>>): Omit<Viewer, "actsFor" | "onlyIn"> {
  const outside = !!u.customerId;
  const customers = outside ? [u.customerId!] : u.someCustomers ? u.worksFor.map((w) => w.customerId) : null;
  // A role can be edited later, so what it says is narrowed here too.
  const permissions = u.role.permissions.filter((p) => (outside ? CUSTOMER_PERMISSIONS.some((c) => c === p) : !customers || !EVERYWHERE_PERMISSIONS.some((e) => e === p)));
  return { id: u.id, permissions, customers, outside };
}

/** Whether they are let in to a customer. What is the organisation's own (null) is for those who aren't limited. */
export const letIn = (user: Pick<Viewer, "customers">, customerId: string | null): boolean => !user.customers || (!!customerId && user.customers.includes(customerId));

/** Whatever belongs to a customer, or to the organisation itself (null). */
type Belongs = Pick<On<"Engagement">, "customerId">;

/** Prisma filter for engagements and systems: those behind walls that this person is let in to. */
export const wall =
  (user: Pick<Viewer, "customers">) =>
  (row: Belongs): Condition =>
    user.customers ? row.customerId.in([...user.customers]) : everything();

export type View = "full" | "released";

export interface EngagementAccess {
  engagement: Engagement;
  role: MemberRole | null;
  view: View;
  /** Write findings, evidence, notes and report sections. */
  canWrite: boolean;
  /** Approve findings in QA. */
  canReview: boolean;
  /** Scope, sections, checklists, status and team. */
  canManage: boolean;
  /** Deliver the report and release findings. */
  canDeliver: boolean;
  /** Make the customer letter and links to the report, also after the engagement was closed. */
  canSendLetter: boolean;
  /** Lock it away with a passphrase, and unlock it. This one stays while everything else is refused. */
  canLock: boolean;
  /** Released view: the systems whose findings this person may see (null = all). */
  systemIds: string[] | null;
}

const CLOSED = new Set(["closed", "cancelled"]);
export const isClosedEngagement = (status: string): boolean => CLOSED.has(status);
const RELEASED_STATES = new Set(["delivered", "closed"]);
/** Member roles that may write findings, for people whose own role allows it. */
const WRITERS: MemberRole[] = ["lead", "tester", "reviewer"];

/** Security leads and admins: manage every engagement. */
export function managesAll(user: Viewer): boolean {
  return can(user, "engagements.manage") && can(user, "engagements.view_all");
}

/** Who may change an engagement's team, dates and scope: whoever manages all of them, and its lead until it is closed. */
export const managesEngagement = (user: Viewer, status: string, role: string | null | undefined): boolean => managesAll(user) || (!isClosedEngagement(status) && role === "lead");

/** An app or a key that is held to somebody's access, or to some engagements: it sees what `teamScope` says, and nothing beside that. */
const heldToTeams = (user: Viewer): boolean => !!user.actsFor || !!user.onlyIn;

/** An API key of a person. It is on no team itself: they are. */
const ownKey = (user: Viewer): boolean => user.actsFor?.id === user.id;
/** It works in an engagement without being on the team. */
export const needsNoTeam = (user: Viewer): boolean => !!user.actsFor?.everywhere || ownKey(user);

/** Prisma filter: engagements this person can write findings in, as long as those are open. */
function writerIn(user: Viewer): Where<"Engagement"> {
  if (!can(user, "findings.write") || user.outside) return nothing;
  return (e) => and(wall(user)(e), managesAll(user) ? everything() : e.members.some((m) => and(m.userId.eq(user.id), m.role.in(WRITERS))));
}

/** Prisma filter: engagements that aren't kept away from AI, by a lead or by their classification. */
export const aiMayRead = (blockedLabels: readonly string[]): Where<"Engagement"> => (e) => and(e.aiExcluded.eq(false), e.label.notIn([...blockedLabels]));

/**
 * Prisma filter: engagements this account is on the team of. For one that is held
 * to somebody's access (`actsFor`) they must also be among those chosen for it,
 * unless it was let in everywhere. Either way that person must still be able to
 * write there, and nobody keeps them away from AI. So it loses an engagement the
 * moment one of these changes, without anybody having to think of the app or key.
 *
 * Nobody can tell whether an app is an AI: its name is only what it says. So each
 * one is kept out like an agent, except one that writes in somebody's name: they
 * said that they work in it themselves. A key that opens everything is kept out
 * too, and one for some engagements isn't: a person ticked those.
 */
export function teamScope(user: Viewer): Where<"Engagement"> {
  if (user.outside) return nothing;
  const member: Where<"Engagement"> = (e) => and(wall(user)(e), e.members.some({ userId: user.id }), user.onlyIn ? e.id.in([...user.onlyIn]) : everything());
  const person = user.actsFor;
  if (!person) return member;
  const chosen: Where<"Engagement"> = (e) => e.id.in(person.engagementIds);
  return allOf<On<"Engagement">>(...(person.everywhere ? [wall(user)] : ownKey(user) ? [chosen] : [member, chosen]), ...(person.aiBlockedLabels ? [aiMayRead(person.aiBlockedLabels)] : []), writerIn(person));
}

/** Prisma filter: engagements this person sees all of. The other ones they can open show what was delivered. */
export const fullScope = (user: Viewer): Where<"Engagement"> => (!heldToTeams(user) && can(user, "engagements.view_all") ? wall(user) : teamScope(user));

/** Prisma filter: open engagements whose team and dates this person can change. */
export function planScope(user: Viewer): Where<"Engagement"> {
  if (user.outside || heldToTeams(user)) return nothing;
  return (e) => and(e.status.in(OPEN_ENGAGEMENTS), e.lock.eq(""), wall(user)(e), managesAll(user) ? everything() : e.members.some({ userId: user.id, role: "lead" }));
}

/**
 * Somebody at a customer who sees all that was delivered there. They work on
 * those fixes like an owner does, so a customer needs no owner per system.
 */
export const isContact = (user: Viewer): boolean => user.outside && can(user, "systems.view_all") && can(user, "remediation.manage");
/** The same as a Prisma filter: whoever follows the fixes at a customer. */
export const contactsAt = (customerId: string): Where<"User"> => (u) => and(u.isActive.eq(true), u.customerId.eq(customerId), u.role.some((r) => hasAll(r.permissions, ["systems.view_all", "remediation.manage"])));

// Somebody is on a system or on a fix by name, or because a group they are in is.
const theirGroup = (userId: string): Where<"Group"> => (g) => g.members.some({ userId });
/** Prisma filter: the systems somebody looks after. */
export const lookedAfterBy = (userId: string): Where<"System"> => (s) => or(s.owners.some({ userId }), s.ownerGroups.some((o) => o.group.some(theirGroup(userId))));
/** Prisma filter: the findings somebody was asked to fix. */
export const givenTo = (userId: string): Where<"Finding"> => (f) => or(f.fixers.some({ userId }), f.fixerGroups.some((x) => x.group.some(theirGroup(userId))));
/** Prisma filter: who looks after one of these systems. */
export const ownersOf = (system: Where<"System">): Where<"User"> => (u) =>
  or(u.ownedSystems.some((o) => o.system.some(system)), u.groups.some((m) => m.group.some((g) => g.systems.some((o) => o.system.some(system)))));
/** Prisma filter: who was asked to fix one of these findings. */
export const fixersOf = (finding: Where<"Finding">): Where<"User"> => (u) =>
  or(u.fixes.some((x) => x.finding.some(finding)), u.groups.some((m) => m.group.some((g) => g.fixes.some((x) => x.finding.some(finding)))));

/** What somebody is on a system: an owner, technical, or nothing. */
export async function ownerRoleOn(db: Db, userId: string, systemId: string): Promise<OwnerRole | null> {
  const [person, groups] = await Promise.all([
    db.SystemOwner.where({ systemId, userId }).select("role").first(),
    db.SystemOwnerGroup.where((o) => and(o.systemId.eq(systemId), o.group.some(theirGroup(userId)))).select("role").all(),
  ]);
  const roles = [...(person ? [person] : []), ...groups].map((o) => o.role);
  return roles.includes("owner") ? "owner" : roles.length ? "technical" : null;
}

/** Prisma filter: released findings whose fix is this person's to follow. */
export const fixScope =
  (user: Viewer): Where<"Finding"> =>
  (f) =>
    and(
      f.releasedAt.isNotNull(),
      user.customers ? f.engagement.some(wall(user)) : everything(),
      isContact(user) ? everything() : or(f.system.some(lookedAfterBy(user.id)), givenTo(user.id)(f)),
    );

/** Prisma filter for people and groups: the organisation's own, and those of customers this person is let in to. Somebody at a customer: only theirs. */
export const peopleNear =
  (user: Viewer) =>
  (row: Belongs): Condition =>
    user.outside ? wall(user)(row) : user.customers ? or(row.customerId.isNull(), wall(user)(row)) : everything();

/** Prisma filter: the people this person can look up. The security team sees everyone, others only themselves. */
export const peopleScope = (user: Viewer): Where<"User"> => (u) =>
  and(u.isActive.eq(true), u.kind.eq("human"), can(user, "engagements.view_all") || can(user, "engagements.manage") ? peopleNear(user)(u) : u.id.eq(user.id));

/** Whether they may look colleagues up by name, to give them something to do. */
export const looksUp = (user: Viewer): boolean => (["remediation.manage", "engagements.manage", "systems.manage", "users.manage"] as const).some((p) => can(user, p));

/** Prisma filters for people and groups: those this person could give something to do. */
const canAsk =
  (user: Viewer) =>
  (row: Belongs): Condition =>
    user.outside
      ? wall(user)(row)
      : or(looksUp(user) ? row.customerId.isNull() : nothing(), can(user, "engagements.manage") || can(user, "users.manage") ? and(row.customerId.isNotNull(), wall(user)(row)) : nothing());

/**
 * Prisma filter: the people and agents whose card this person can open, with how
 * to reach them. That is whoever they share work with: the team of the engagements
 * they see, who led what was delivered to them, who owns the systems they see and
 * who works on those fixes. Around a test that was asked for: the team reaches who
 * asked and who answers the technical questions, and those two reach the lead. And
 * whoever they can look up anyway.
 */
export async function contactScope(user: Viewer): Promise<Where<"User">> {
  if (heldToTeams(user)) return nothing;
  // A group of ours can look after a customer's system. Its people see those of them who are let in there.
  const here: Where<"User"> = user.outside ? peopleFor(user.customers![0]!) : everything;
  const planned: Where<"TestRequest"> = (r) => r.engagement.some(fullScope(user));
  const mine: Where<"TestRequest"> = (r) => and(wall(user)(r), or(r.askedById.eq(user.id), r.contactId.eq(user.id)));
  const opened = await engagementScope(user);
  const seen = await findingScope(user);
  return (u) =>
    and(
      u.kind.in(["human", "agent"]),
      or(
        u.id.eq(user.id),
        and(u.kind.eq("human"), canAsk(user)(u)),
        u.memberships.some((m) => m.engagement.some(fullScope(user))),
        u.memberships.some((m) => and(m.role.eq("lead"), m.engagement.some(opened))),
        u.testsAsked.some(planned),
        u.testContact.some(planned),
        u.memberships.some((m) => and(m.role.eq("lead"), m.engagement.some((e) => e.askedFor.some(mine)))),
        and(here(u), ownersOf(systemScope(user))(u)),
        and(here(u), fixersOf(seen)(u)),
      ),
    );
}

/** Prisma filter: the groups this person can know of. Their own, those on the systems and fixes they see, and those they could give something to do. */
export async function groupScope(user: Viewer): Promise<Where<"Group">> {
  if (heldToTeams(user)) return nothing;
  const seen = await findingScope(user);
  return (g) => or(g.members.some({ userId: user.id }), canAsk(user)(g), g.systems.some((o) => o.system.some(systemScope(user))), g.fixes.some((x) => x.finding.some(seen)));
}

/** Prisma filter: colleagues who are let in to a customer (null: to what is the organisation's own). */
export const staffFor = (customerId: string | null): Where<"User"> => (u) =>
  and(u.customerId.isNull(), or(u.someCustomers.eq(false), customerId ? u.worksFor.some({ customerId }) : nothing()));

/** Prisma filter: who can own one of its systems or fix its findings. Those colleagues, and whoever works there. */
export const peopleFor = (customerId: string | null): Where<"User"> => (customerId ? (u) => or(staffFor(customerId)(u), u.customerId.eq(customerId)) : staffFor(null));

/** Prisma filter: groups that can do the same. A customer's own, or one of ours: there, only those in it who are let in see anything. */
export const groupsFor = (customerId: string | null): Where<"Group"> => (g) => or(g.customerId.isNull(), customerId ? g.customerId.eq(customerId) : nothing());

/** Prisma filter: who can be in a group of this customer (null: of the organisation itself). What they see through it stays behind their own wall. */
export const membersFor = (customerId: string | null): Where<"User"> => (u) => and(u.kind.eq("human"), customerId ? peopleFor(customerId)(u) : u.customerId.isNull());
/** The same from the other side: the groups somebody can be in. */
export const groupsWith = (p: { id: string; customerId: string | null; someCustomers: boolean }): Where<"Group"> => (g) =>
  p.customerId ? g.customerId.eq(p.customerId) : p.someCustomers ? or(g.customerId.isNull(), g.customer.some((c) => c.staff.some({ userId: p.id }))) : everything();

/** Prisma filter: the customers this person can know of. Testers without a view of everything: those they test for. */
export function customerScope(user: Viewer): Where<"Customer"> {
  const among: Where<"Customer"> = (c) => (user.customers ? c.id.in([...user.customers]) : everything());
  const wide = user.outside || ["engagements.view_all", "engagements.manage", "systems.view_all", "systems.manage"].some((p) => can(user, p as Permission));
  return wide ? among : (c) => and(among(c), c.engagements.some(teamScope(user)));
}

/** Prisma filter: report themes. One that is made for a customer can carry their name, so only who can know of them sees it. One that was never published is a draft for whoever makes themes. */
export const themeScope = (user: Viewer): Where<"Theme"> => (t) => {
  if (user.outside) return nothing();
  const makes = can(user, "themes.manage");
  return and(makes ? everything() : t.latestVersionId.isNotNull(), makes && !user.customers ? everything() : or(t.customers.none(), t.customers.some(customerScope(user))));
};
/** The ones a report can be given: a draft that nobody published yet isn't among them. */
export const themesToChoose = (user: Viewer): Where<"Theme"> => (t) => and(themeScope(user)(t), and(t.archived.eq(false), t.latestVersionId.isNotNull()));

export async function ownedSystemIds(db: Db, user: Viewer): Promise<string[]> {
  const rows = await db.System.where(wall(user)).where(lookedAfterBy(user.id)).select("id").all();
  return rows.map((s) => s.id);
}

export async function engagementAccessFor(db: Db, user: Viewer, engagement: Engagement): Promise<EngagementAccess | null> {
  if (!letIn(user, engagement.customerId)) return null;
  if (heldToTeams(user) && !(await count(db.Engagement.where({ id: engagement.id }).where(teamScope(user))))) return null;
  // Somebody's own key works like an agent there, whatever they are on the team themselves.
  const member = user.outside || ownKey(user) ? null : await db.EngagementMember.where({ engagementId: engagement.id, userId: user.id }).select("role").first();
  // What was let in everywhere works there before it is on the team.
  const role = (member?.role ?? (needsNoTeam(user) ? "agent" : null)) as MemberRole | null;
  const all = managesAll(user);
  // While it is locked away, on its way there or open for reading, nothing in it changes.
  const still = !engagement.lock;
  const open = still && !isClosedEngagement(engagement.status);
  const delivers = still && can(user, "reports.deliver") && (role === "lead" || role === "reviewer" || all);

  if (role || all || can(user, "engagements.view_all")) {
    const writer = !!role && WRITERS.includes(role);
    return {
      engagement,
      role,
      view: "full",
      canWrite: open && can(user, "findings.write") && (writer || all),
      canReview: open && can(user, "findings.review") && (role === "lead" || role === "reviewer" || all),
      canManage: still && managesEngagement(user, engagement.status, role),
      canDeliver: open && delivers,
      canSendLetter: delivers,
      canLock: can(user, "engagements.lock") && !user.actsFor && (role === "lead" || all),
      systemIds: null,
    };
  }

  // Owners and management: the delivered report and released findings only.
  if (!RELEASED_STATES.has(engagement.status)) return null;
  const linked = await db.EngagementSystem.where({ engagementId: engagement.id }).select("systemId").all();
  if (can(user, "systems.view_all")) return released(engagement, null);
  const owned = new Set(await ownedSystemIds(db, user));
  const mine = linked.map((l) => l.systemId).filter((id) => owned.has(id));
  return mine.length ? released(engagement, mine) : null;
}

function released(engagement: Engagement, systemIds: string[] | null): EngagementAccess {
  return { engagement, role: null, view: "released", canWrite: false, canReview: false, canManage: false, canDeliver: false, canSendLetter: false, canLock: false, systemIds };
}

/** Prisma filter: engagements this person can open. */
export async function engagementScope(user: Viewer): Promise<Where<"Engagement">> {
  if (heldToTeams(user)) return teamScope(user);
  if (can(user, "engagements.view_all")) return wall(user);
  const delivered: Where<"Engagement"> = (e) =>
    and(e.status.in([...RELEASED_STATES]), can(user, "systems.view_all") ? everything() : e.systems.some((x) => x.system.some(lookedAfterBy(user.id))));
  return allOf<On<"Engagement">>(wall(user), anyOf(teamScope(user), delivered));
}

/** Prisma filter: engagements this person can still change something in. Delivered ones too, until they are closed. */
export const editScope = (user: Viewer): Where<"Engagement"> => (e) => and(e.status.notIn([...CLOSED]), e.lock.eq(""), writerIn(user)(e));

/** Prisma filter: released findings this person can move along (canRemediate below). */
export function remediateScope(user: Viewer): Where<"Finding"> {
  const unlocked: Where<"Finding"> = (f) => f.engagement.some((e) => and(wall(user)(e), e.lock.eq("")));
  if (managesAll(user)) return (f) => and(f.releasedAt.isNotNull(), unlocked(f));
  return can(user, "remediation.manage") ? allOf(fixScope(user), unlocked) : nothing;
}

/** Prisma filter: open engagements this person can write findings in. */
export const writeScope = (user: Viewer): Where<"Engagement"> => (e) => and(e.status.in(OPEN_ENGAGEMENTS), e.lock.eq(""), writerIn(user)(e));

/**
 * Prisma filter: findings this person can see across engagements. The team
 * sees findings of engagements it can open in full; owners see released
 * findings on their systems.
 */
export async function findingScope(user: Viewer): Promise<Where<"Finding">> {
  const theirs: Where<"Finding"> = (f) => f.engagement.some(teamScope(user));
  if (heldToTeams(user)) return theirs;
  const inside: Where<"Finding"> = user.customers ? (f) => f.engagement.some(wall(user)) : everything;
  if (can(user, "engagements.view_all")) return inside;
  return allOf(inside, anyOf(theirs, can(user, "systems.view_all") ? (f) => f.releasedAt.isNotNull() : fixScope(user)));
}

/** The same for what stays of findings that are locked away (LockedFinding). */
export async function lockedFindingScope(db: Db, user: Viewer): Promise<Where<"LockedFinding">> {
  const theirs: Where<"LockedFinding"> = (f) => f.engagement.some(teamScope(user));
  if (heldToTeams(user)) return theirs;
  const inside: Where<"LockedFinding"> = (f) => (user.customers ? f.engagement.some(wall(user)) : everything());
  if (can(user, "engagements.view_all")) return inside;
  const released: Where<"LockedFinding"> = (f) => f.releasedAt.isNotNull();
  if (can(user, "systems.view_all")) return allOf(inside, anyOf(theirs, released));
  const groups = (await db.GroupMember.where({ userId: user.id }).select("groupId").all()).map((g) => g.groupId);
  const toFix: Where<"LockedFinding"> = (f) => or(f.system.some(lookedAfterBy(user.id)), has(f.fixerIds, user.id), hasSome(f.groupIds, groups));
  return allOf(inside, anyOf(theirs, allOf(released, toFix)));
}

/** Prisma filter: systems this person can see. All for the security team; for others their own and those of the engagements they are on. */
export function systemScope(user: Viewer): Where<"System"> {
  const tested: Where<"System"> = (s) => s.engagements.some((x) => x.engagement.some(teamScope(user)));
  if (heldToTeams(user)) return tested;
  if (can(user, "systems.view_all") || can(user, "engagements.view_all")) return wall(user);
  return allOf<On<"System">>(wall(user), anyOf(lookedAfterBy(user.id), tested));
}

// ---------------------------------------------------------------------------
// Asset inventory: Settings > Asset inventory > Access has a line for each of these permissions and a column per role.

/** Prisma filter: what belongs to one of these inventories. */
const inventoryOf =
  (of: readonly string[]) =>
  (row: Belongs): Condition =>
    of.includes(ANY_INVENTORY) ? everything() : or(row.customerId.in(of.filter((id) => id !== OWN_INVENTORY)), of.includes(OWN_INVENTORY) ? row.customerId.isNull() : nothing());

/** Whether they see all of the inventory of whoever they are let in to. Others see the assets of the systems they can see. */
export const seesAllAssets = (user: Viewer): boolean => (user.inventory ? seesAllAssets(user.inventory.through) : can(user, "inventory.view_all"));

/** Prisma filter: assets this person can see. Seeing an engagement, or being an agent in one, opens none of them. */
export function inventoryScope(user: Viewer): Where<"InventoryAsset"> {
  if (user.inventory) return allOf<On<"InventoryAsset">>(inventoryOf(user.inventory.of), inventoryScope(user.inventory.through));
  if (heldToTeams(user)) return nothing;
  if (can(user, "inventory.view_all")) return wall(user);
  return can(user, "inventory.view") ? (a) => and(wall(user)(a), a.system.some(systemScope(user))) : nothing;
}

/** Whether there can be anything for them in the inventory of this customer (null: of the organisation itself). */
export const inInventory = (user: Viewer, customerId: string | null): boolean =>
  user.inventory ? reaches(user.inventory.of, customerId) && inInventory(user.inventory.through, customerId) : !heldToTeams(user) && letIn(user, customerId) && (can(user, "inventory.view") || can(user, "inventory.view_all"));

/** Prisma filter: the customers whose inventory they can open. */
export const inventoryCustomers = (user: Viewer): Where<"Customer"> => {
  if (user.inventory) return allOf<On<"Customer">>((c) => (user.inventory!.of.includes(ANY_INVENTORY) ? everything() : c.id.in([...user.inventory!.of])), inventoryCustomers(user.inventory.through));
  const among: Where<"Customer"> = (c) => (user.customers ? c.id.in([...user.customers]) : everything());
  if (!heldToTeams(user) && can(user, "inventory.view_all")) return among;
  return (c) => and(among(c), c.assets.some(inventoryScope(user)));
};

/**
 * Prisma filter: reports in the shared inbox. Everyone sees their own. Whoever
 * sorts it sees all of them, or, when they work for some customers only, those
 * that name a system of these.
 */
export function inboxScope(user: Viewer): Where<"InboxItem"> {
  if (!can(user, "inbox.triage")) return (i) => i.reporterId.eq(user.id);
  return (i) => (user.customers ? or(i.reporterId.eq(user.id), i.system.some(wall(user))) : everything());
}

// ---------------------------------------------------------------------------
// Findings

export interface FindingAccess {
  finding: Finding;
  engagement: EngagementAccess;
  view: View;
  canEdit: boolean;
  canReview: boolean;
  /** They were asked to fix it. */
  isFixer: boolean;
  /** Owner side: status, fixers, ticket, request retest. */
  canRemediate: boolean;
  canAcceptRisk: boolean;
  /** Tester side: record a retest result, mark false positive. */
  canRetest: boolean;
  /** Internal threads (team only) and shared threads (with the owners and fixers). */
  canSeeInternal: boolean;
  canComment: boolean;
}

export async function findingAccessFor(db: Db, user: Viewer, finding: Finding): Promise<FindingAccess | null> {
  const engagement = await db.Engagement.first({ id: finding.engagementId });
  if (!engagement || !letIn(user, engagement.customerId)) return null;
  const ea = await engagementAccessFor(db, user, engagement);
  // Not what the person behind it owns or fixes elsewhere.
  if (!ea && heldToTeams(user)) return null;
  const isReleased = !!finding.releasedAt;
  const owner = finding.systemId ? await ownerRoleOn(db, user.id, finding.systemId) : null;
  const all = managesAll(user);

  // Whoever an owner asked to fix it sees it too, and can move it along.
  const isFixer = isReleased && (await count(db.Finding.where({ id: finding.id }).where(givenTo(user.id)))) > 0;
  let view: View | null = null;
  if (ea?.view === "full") view = "full";
  else if (isReleased && (owner || isFixer || can(user, "systems.view_all"))) view = "released";
  if (!view) return null;

  const still = !engagement.lock;
  const tester = still && view === "full" && can(user, "retests.perform") && (ea?.role === "lead" || ea?.role === "tester" || ea?.role === "reviewer" || can(user, "engagements.view_all"));
  return {
    finding,
    engagement: ea ?? released(engagement, null),
    view,
    canEdit: view === "full" && !!ea?.canWrite,
    canReview: view === "full" && !!ea?.canReview,
    isFixer,
    canRemediate: still && isReleased && (((!!owner || isFixer) && can(user, "remediation.manage")) || isContact(user) || all),
    canAcceptRisk: still && isReleased && (((owner === "owner" || isContact(user)) && can(user, "risk.accept")) || all),
    canRetest: isReleased && tester,
    canSeeInternal: view === "full",
    canComment: still && can(user, "comments.write") && (view === "full" || isReleased),
  };
}

/**
 * The engagement of a finding that is locked away, for somebody who could open that finding
 * before: they are told where it went. For everybody else it doesn't exist, as ever.
 */
export async function lockedFindingFor(db: Db, user: Viewer, id: string): Promise<Engagement | null> {
  const mark = await db.LockedFinding.where({ id }).where(await lockedFindingScope(db, user)).select("id").include("engagement").first();
  return mark?.engagement ?? null;
}
