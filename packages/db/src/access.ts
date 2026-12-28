import { CUSTOMER_PERMISSIONS, EVERYWHERE_PERMISSIONS, OPEN_ENGAGEMENTS, hasPermission, type MemberRole, type OwnerRole, type Permission } from "@flawtrail/core";
import type { Engagement, Finding, Prisma, PrismaClient } from "./generated/client";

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
}
const can = (user: Viewer, p: Permission) => hasPermission(user.permissions, p);

/** What `viewerOf` needs of a user. */
export const VIEWER = { id: true, customerId: true, someCustomers: true, worksFor: { select: { customerId: true } }, role: { select: { permissions: true } } } satisfies Prisma.UserSelect;

/** A user as the rules know them. The only place that says who is behind which wall. */
export function viewerOf(u: Prisma.UserGetPayload<{ select: typeof VIEWER }>): Omit<Viewer, "actsFor" | "onlyIn"> {
  const outside = !!u.customerId;
  const customers = outside ? [u.customerId!] : u.someCustomers ? u.worksFor.map((w) => w.customerId) : null;
  // A role can be edited later, so what it says is narrowed here too.
  const permissions = u.role.permissions.filter((p) => (outside ? CUSTOMER_PERMISSIONS.some((c) => c === p) : !customers || !EVERYWHERE_PERMISSIONS.some((e) => e === p)));
  return { id: u.id, permissions, customers, outside };
}

/** Whether they are let in to a customer. What is the organisation's own (null) is for those who aren't limited. */
export const letIn = (user: Pick<Viewer, "customers">, customerId: string | null): boolean => !user.customers || (!!customerId && user.customers.includes(customerId));

/** Prisma filter for engagements and systems: those behind walls that this person is let in to. */
export const wall = (user: Pick<Viewer, "customers">): { customerId?: { in: string[] } } => (user.customers ? { customerId: { in: [...user.customers] } } : {});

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

const NONE = { id: { in: [] as string[] } };

/** An app or a key that is held to somebody's access, or to some engagements: it sees what `teamScope` says, and nothing beside that. */
const heldToTeams = (user: Viewer): boolean => !!user.actsFor || !!user.onlyIn;

/** An API key of a person. It is on no team itself: they are. */
const ownKey = (user: Viewer): boolean => user.actsFor?.id === user.id;
/** It works in an engagement without being on the team. */
export const needsNoTeam = (user: Viewer): boolean => !!user.actsFor?.everywhere || ownKey(user);

/** Prisma filter: engagements this person can write findings in, as long as those are open. */
function writerIn(user: Viewer): Prisma.EngagementWhereInput {
  if (!can(user, "findings.write") || user.outside) return NONE;
  return { ...wall(user), ...(managesAll(user) ? {} : { members: { some: { userId: user.id, role: { in: WRITERS } } } }) };
}

/** Prisma filter: engagements that aren't kept away from AI, by a lead or by their classification. */
export const aiMayRead = (blockedLabels: readonly string[]): Prisma.EngagementWhereInput => ({ aiExcluded: false, label: { notIn: [...blockedLabels] } });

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
export function teamScope(user: Viewer): Prisma.EngagementWhereInput {
  if (user.outside) return NONE;
  const member = { ...wall(user), members: { some: { userId: user.id } }, ...(user.onlyIn && { id: { in: [...user.onlyIn] } }) };
  const person = user.actsFor;
  if (!person) return member;
  const chosen = { id: { in: person.engagementIds } };
  return { AND: [...(person.everywhere ? [wall(user)] : ownKey(user) ? [chosen] : [member, chosen]), ...(person.aiBlockedLabels ? [aiMayRead(person.aiBlockedLabels)] : []), writerIn(person)] };
}

/** Prisma filter: engagements this person sees all of. The other ones they can open show what was delivered. */
export const fullScope = (user: Viewer): Prisma.EngagementWhereInput => (!heldToTeams(user) && can(user, "engagements.view_all") ? wall(user) : teamScope(user));

/** Prisma filter: open engagements whose team and dates this person can change. */
export function planScope(user: Viewer): Prisma.EngagementWhereInput {
  if (user.outside || heldToTeams(user)) return NONE;
  return { status: { in: OPEN_ENGAGEMENTS }, lock: "", ...wall(user), ...(managesAll(user) ? {} : { members: { some: { userId: user.id, role: "lead" } } }) };
}

/**
 * Somebody at a customer who sees all that was delivered there. They work on
 * those fixes like an owner does, so a customer needs no owner per system.
 */
export const isContact = (user: Viewer): boolean => user.outside && can(user, "systems.view_all") && can(user, "remediation.manage");
/** The same as a Prisma filter: whoever follows the fixes at a customer. */
export const contactsAt = (customerId: string): Prisma.UserWhereInput => ({ isActive: true, customerId, role: { permissions: { hasEvery: ["systems.view_all", "remediation.manage"] } } });

// Somebody is on a system or on a fix by name, or because a group they are in is.
const theirGroup = (userId: string) => ({ group: { members: { some: { userId } } } });
/** Prisma filter: the systems somebody looks after. */
export const lookedAfterBy = (userId: string): Prisma.SystemWhereInput => ({ OR: [{ owners: { some: { userId } } }, { ownerGroups: { some: theirGroup(userId) } }] });
/** Prisma filter: the findings somebody was asked to fix. */
export const givenTo = (userId: string): Prisma.FindingWhereInput => ({ OR: [{ fixers: { some: { userId } } }, { fixerGroups: { some: theirGroup(userId) } }] });
/** Prisma filter: who looks after one of these systems. */
export const ownersOf = (system: Prisma.SystemWhereInput): Prisma.UserWhereInput => ({ OR: [{ ownedSystems: { some: { system } } }, { groups: { some: { group: { systems: { some: { system } } } } } }] });
/** Prisma filter: who was asked to fix one of these findings. */
export const fixersOf = (finding: Prisma.FindingWhereInput): Prisma.UserWhereInput => ({ OR: [{ fixes: { some: { finding } } }, { groups: { some: { group: { fixes: { some: { finding } } } } } }] });

/** What somebody is on a system: an owner, technical, or nothing. */
export async function ownerRoleOn(prisma: PrismaClient, userId: string, systemId: string): Promise<OwnerRole | null> {
  const [person, groups] = await Promise.all([
    prisma.systemOwner.findUnique({ where: { systemId_userId: { systemId, userId } }, select: { role: true } }),
    prisma.systemOwnerGroup.findMany({ where: { systemId, ...theirGroup(userId) }, select: { role: true } }),
  ]);
  const roles = [...(person ? [person] : []), ...groups].map((o) => o.role);
  return roles.includes("owner") ? "owner" : roles.length ? "technical" : null;
}

/** Prisma filter: released findings whose fix is this person's to follow. */
export function fixScope(user: Viewer): Prisma.FindingWhereInput {
  const inside = user.customers ? { engagement: wall(user) } : {};
  return { releasedAt: { not: null }, ...inside, ...(isContact(user) ? {} : { OR: [{ system: lookedAfterBy(user.id) }, givenTo(user.id)] }) };
}

/** Prisma filter for people and groups: the organisation's own, and those of customers this person is let in to. Somebody at a customer: only theirs. */
export const peopleNear = (user: Viewer): { customerId?: { in: string[] }; OR?: { customerId?: { in: string[] } | null }[] } => (user.outside ? wall(user) : user.customers ? { OR: [{ customerId: null }, wall(user)] } : {});

/** Prisma filter: the people this person can look up. The security team sees everyone, others only themselves. */
export const peopleScope = (user: Viewer): Prisma.UserWhereInput => ({ isActive: true, kind: "human", ...(can(user, "engagements.view_all") || can(user, "engagements.manage") ? peopleNear(user) : { id: user.id }) });

/** Whether they may look colleagues up by name, to give them something to do. */
export const looksUp = (user: Viewer): boolean => (["remediation.manage", "engagements.manage", "systems.manage", "users.manage"] as const).some((p) => can(user, p));

/** Prisma filters for people and groups: those this person could give something to do. */
const canAsk = (user: Viewer) =>
  user.outside
    ? [wall(user)]
    : [...(looksUp(user) ? [{ customerId: null }] : []), ...(can(user, "engagements.manage") || can(user, "users.manage") ? [{ AND: [{ customerId: { not: null } }, wall(user)] }] : [])];

/**
 * Prisma filter: the people and agents whose card this person can open, with how
 * to reach them. That is whoever they share work with: the team of the engagements
 * they see, who led what was delivered to them, who owns the systems they see and
 * who works on those fixes. Around a test that was asked for: the team reaches who
 * asked and who answers the technical questions, and those two reach the lead. And
 * whoever they can look up anyway.
 */
export async function contactScope(user: Viewer): Promise<Prisma.UserWhereInput> {
  if (heldToTeams(user)) return NONE;
  // A group of ours can look after a customer's system. Its people see those of them who are let in there.
  const here = user.outside ? peopleFor(user.customers![0]!) : {};
  const planned: Prisma.TestRequestWhereInput = { engagementId: { not: null }, engagement: { is: fullScope(user) } };
  return {
    kind: { in: ["human", "agent"] },
    OR: [
      { id: user.id },
      ...canAsk(user).map((near) => ({ AND: [{ kind: "human" }, near] })),
      { memberships: { some: { engagement: fullScope(user) } } },
      { memberships: { some: { role: "lead", engagement: await engagementScope(user) } } },
      { testsAsked: { some: planned } },
      { testContact: { some: planned } },
      { memberships: { some: { role: "lead", engagement: { askedFor: { is: { ...wall(user), OR: [{ askedById: user.id }, { contactId: user.id }] } } } } } },
      { AND: [here, ownersOf(systemScope(user))] },
      { AND: [here, fixersOf(await findingScope(user))] },
    ],
  };
}

/** Prisma filter: the groups this person can know of. Their own, those on the systems and fixes they see, and those they could give something to do. */
export async function groupScope(user: Viewer): Promise<Prisma.GroupWhereInput> {
  if (heldToTeams(user)) return NONE;
  return {
    OR: [
      { members: { some: { userId: user.id } } },
      ...canAsk(user),
      { systems: { some: { system: systemScope(user) } } },
      { fixes: { some: { finding: await findingScope(user) } } },
    ],
  };
}

/** Prisma filter: colleagues who are let in to a customer (null: to what is the organisation's own). */
export const staffFor = (customerId: string | null): Prisma.UserWhereInput => ({
  customerId: null,
  OR: [{ someCustomers: false }, ...(customerId ? [{ worksFor: { some: { customerId } } }] : [])],
});

/** Prisma filter: who can own one of its systems or fix its findings. Those colleagues, and whoever works there. */
export const peopleFor = (customerId: string | null): Prisma.UserWhereInput => (customerId ? { OR: [staffFor(customerId), { customerId }] } : staffFor(null));

/** Prisma filter: groups that can do the same. A customer's own, or one of ours: there, only those in it who are let in see anything. */
export const groupsFor = (customerId: string | null): Prisma.GroupWhereInput => ({ OR: [{ customerId: null }, ...(customerId ? [{ customerId }] : [])] });

/** Prisma filter: who can be in a group of this customer (null: of the organisation itself). What they see through it stays behind their own wall. */
export const membersFor = (customerId: string | null): Prisma.UserWhereInput => ({ kind: "human", ...(customerId ? peopleFor(customerId) : { customerId: null }) });
/** The same from the other side: the groups somebody can be in. */
export const groupsWith = (p: { id: string; customerId: string | null; someCustomers: boolean }): Prisma.GroupWhereInput =>
  p.customerId ? { customerId: p.customerId } : p.someCustomers ? { OR: [{ customerId: null }, { customer: { staff: { some: { userId: p.id } } } }] } : {};

/** Prisma filter: the customers this person can know of. Testers without a view of everything: those they test for. */
export function customerScope(user: Viewer): Prisma.CustomerWhereInput {
  const among = user.customers ? { id: { in: [...user.customers] } } : {};
  const wide = user.outside || ["engagements.view_all", "engagements.manage", "systems.view_all", "systems.manage"].some((p) => can(user, p as Permission));
  return wide ? among : { ...among, engagements: { some: teamScope(user) } };
}

/** Prisma filter: report themes. One that is made for a customer can carry their name. */
export const themeScope = (user: Viewer): Prisma.ThemeWhereInput => (user.outside ? { id: { in: [] } } : user.customers ? { OR: [{ customers: { none: {} } }, { customers: { some: { id: { in: [...user.customers] } } } }] } : {});

export async function ownedSystemIds(prisma: PrismaClient, user: Viewer): Promise<string[]> {
  const rows = await prisma.system.findMany({ where: { AND: [wall(user), lookedAfterBy(user.id)] }, select: { id: true } });
  return rows.map((s) => s.id);
}

export async function engagementAccessFor(prisma: PrismaClient, user: Viewer, engagement: Engagement): Promise<EngagementAccess | null> {
  if (!letIn(user, engagement.customerId)) return null;
  if (heldToTeams(user) && !(await prisma.engagement.count({ where: { AND: [{ id: engagement.id }, teamScope(user)] } }))) return null;
  // Somebody's own key works like an agent there, whatever they are on the team themselves.
  const member = user.outside || ownKey(user) ? null : await prisma.engagementMember.findUnique({ where: { engagementId_userId: { engagementId: engagement.id, userId: user.id } } });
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
  const linked = await prisma.engagementSystem.findMany({ where: { engagementId: engagement.id }, select: { systemId: true } });
  if (can(user, "systems.view_all")) return released(engagement, null);
  const owned = new Set(await ownedSystemIds(prisma, user));
  const mine = linked.map((l) => l.systemId).filter((id) => owned.has(id));
  return mine.length ? released(engagement, mine) : null;
}

function released(engagement: Engagement, systemIds: string[] | null): EngagementAccess {
  return { engagement, role: null, view: "released", canWrite: false, canReview: false, canManage: false, canDeliver: false, canSendLetter: false, canLock: false, systemIds };
}

/**
 * Prisma filter: engagements this person can open. It is empty for somebody who
 * sees all of them, and Prisma leaves an empty filter out of an OR, so in an OR
 * write `engagement: { is: scope }`. The same goes for the other scopes.
 */
export async function engagementScope(user: Viewer): Promise<Prisma.EngagementWhereInput> {
  if (heldToTeams(user)) return teamScope(user);
  if (can(user, "engagements.view_all")) return wall(user);
  const or: Prisma.EngagementWhereInput[] = [teamScope(user)];
  if (can(user, "systems.view_all")) or.push({ status: { in: [...RELEASED_STATES] } });
  else or.push({ status: { in: [...RELEASED_STATES] }, systems: { some: { system: lookedAfterBy(user.id) } } });
  return { ...wall(user), OR: or };
}

/** Prisma filter: engagements this person can still change something in. Delivered ones too, until they are closed. */
export const editScope = (user: Viewer): Prisma.EngagementWhereInput => ({ status: { notIn: [...CLOSED] }, lock: "", ...writerIn(user) });

/** Prisma filter: released findings this person can move along (canRemediate below). */
export function remediateScope(user: Viewer): Prisma.FindingWhereInput {
  if (managesAll(user)) return { releasedAt: { not: null }, engagement: { ...wall(user), lock: "" } };
  return can(user, "remediation.manage") ? { ...fixScope(user), engagement: { ...wall(user), lock: "" } } : NONE;
}

/** Prisma filter: open engagements this person can write findings in. */
export function writeScope(user: Viewer): Prisma.EngagementWhereInput {
  return { status: { in: OPEN_ENGAGEMENTS }, lock: "", ...writerIn(user) };
}

/**
 * Prisma filter: findings this person can see across engagements. The team
 * sees findings of engagements it can open in full; owners see released
 * findings on their systems.
 */
export async function findingScope(user: Viewer): Promise<Prisma.FindingWhereInput> {
  if (heldToTeams(user)) return { engagement: teamScope(user) };
  const inside: Prisma.FindingWhereInput = user.customers ? { engagement: wall(user) } : {};
  if (can(user, "engagements.view_all")) return inside;
  const or: Prisma.FindingWhereInput[] = [{ engagement: teamScope(user) }];
  if (can(user, "systems.view_all")) or.push({ releasedAt: { not: null } });
  else or.push(fixScope(user));
  return { ...inside, OR: or };
}

/** The same for what stays of findings that are locked away (LockedFinding). */
export async function lockedFindingScope(prisma: PrismaClient, user: Viewer): Promise<Prisma.LockedFindingWhereInput> {
  if (heldToTeams(user)) return { engagement: teamScope(user) };
  const inside: Prisma.LockedFindingWhereInput = user.customers ? { engagement: wall(user) } : {};
  if (can(user, "engagements.view_all")) return inside;
  const or: Prisma.LockedFindingWhereInput[] = [{ engagement: teamScope(user) }];
  if (can(user, "systems.view_all")) or.push({ releasedAt: { not: null } });
  else {
    const groups = await prisma.groupMember.findMany({ where: { userId: user.id }, select: { groupId: true } });
    or.push({ releasedAt: { not: null }, OR: [{ system: lookedAfterBy(user.id) }, { fixerIds: { has: user.id } }, { groupIds: { hasSome: groups.map((g) => g.groupId) } }] });
  }
  return { ...inside, OR: or };
}

/** Prisma filter: systems this person can see. All for the security team; for others their own and those of the engagements they are on. */
export function systemScope(user: Viewer): Prisma.SystemWhereInput {
  const tested = { engagements: { some: { engagement: teamScope(user) } } };
  if (heldToTeams(user)) return tested;
  if (can(user, "systems.view_all") || can(user, "engagements.view_all")) return wall(user);
  return { ...wall(user), OR: [lookedAfterBy(user.id), tested] };
}

/**
 * Prisma filter: reports in the shared inbox. Everyone sees their own. Whoever
 * sorts it sees all of them, or, when they work for some customers only, those
 * that name a system of these.
 */
export function inboxScope(user: Viewer): Prisma.InboxItemWhereInput {
  const mine = { reporterId: user.id };
  if (!can(user, "inbox.triage")) return mine;
  return user.customers ? { OR: [mine, { system: wall(user) }] } : {};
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

export async function findingAccessFor(prisma: PrismaClient, user: Viewer, finding: Finding): Promise<FindingAccess | null> {
  const engagement = await prisma.engagement.findUnique({ where: { id: finding.engagementId } });
  if (!engagement || !letIn(user, engagement.customerId)) return null;
  const ea = await engagementAccessFor(prisma, user, engagement);
  // Not what the person behind it owns or fixes elsewhere.
  if (!ea && heldToTeams(user)) return null;
  const isReleased = !!finding.releasedAt;
  const owner = finding.systemId ? await ownerRoleOn(prisma, user.id, finding.systemId) : null;
  const all = managesAll(user);

  // Whoever an owner asked to fix it sees it too, and can move it along.
  const isFixer = isReleased && (await prisma.finding.count({ where: { AND: [{ id: finding.id }, givenTo(user.id)] } })) > 0;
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
export async function lockedFindingFor(prisma: PrismaClient, user: Viewer, id: string): Promise<Engagement | null> {
  const mark = await prisma.lockedFinding.findFirst({ where: { AND: [{ id }, await lockedFindingScope(prisma, user)] }, select: { engagement: true } });
  return mark?.engagement ?? null;
}
