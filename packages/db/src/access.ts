import { CUSTOMER_PERMISSIONS, EVERYWHERE_PERMISSIONS, OPEN_ENGAGEMENTS, hasPermission, type MemberRole, type Permission } from "@flawtrail/core";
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
//   threads. systems.view_all widens that to every system.
// - Consultants (no view_all) see only engagements they are members of.
// - Agents see the engagements they are members of, through the API. One that
//   somebody connected by signing in sees what they chose for it, and only while
//   they could still choose it. That can be everything they write in.
//
// Around all of that are the walls between customers. An engagement and a system
// belong to one customer, or to the organisation itself. Whoever isn't let in
// there (Viewer.customers) sees none of it, not even when they are on the team,
// own the system or were asked to fix the finding. And people who work at a
// customer are never part of a team: they see what was released to them.

/** Who asks: a person, or an agent with what its token allows. */
export interface Viewer {
  id: string;
  permissions: readonly string[];
  /** The only customers they are let in to; null: not limited. */
  customers: readonly string[] | null;
  /** They work at a customer, not here. */
  outside: boolean;
  /** A connected app: the person who connected it, as they are now, what they let it in to (everything, or the engagements they chose), and the classifications kept away from AI. */
  actsFor?: Viewer & { everywhere: boolean; engagementIds: string[]; aiBlockedLabels: readonly string[] };
}
const can = (user: Viewer, p: Permission) => hasPermission(user.permissions, p);

/** What `viewerOf` needs of a user. */
export const VIEWER = { id: true, customerId: true, someCustomers: true, worksFor: { select: { customerId: true } }, role: { select: { permissions: true } } } satisfies Prisma.UserSelect;

/** A user as the rules know them. The only place that says who is behind which wall. */
export function viewerOf(u: Prisma.UserGetPayload<{ select: typeof VIEWER }>): Omit<Viewer, "actsFor"> {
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
  /** Make the customer letter, also after the engagement was closed. */
  canSendLetter: boolean;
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

/** Prisma filter: engagements this person can write findings in, as long as those are open. */
function writerIn(user: Viewer): Prisma.EngagementWhereInput {
  if (!can(user, "findings.write") || user.outside) return NONE;
  return { ...wall(user), ...(managesAll(user) ? {} : { members: { some: { userId: user.id, role: { in: WRITERS } } } }) };
}

/** Prisma filter: engagements that aren't kept away from AI, by a lead or by their classification. */
export const aiMayRead = (blockedLabels: readonly string[]): Prisma.EngagementWhereInput => ({ aiExcluded: false, label: { notIn: [...blockedLabels] } });

/**
 * Prisma filter: engagements this account is on the team of. For a connected
 * app they must also be among those chosen for it, unless it was let in
 * everywhere. Either way the person who connected it must still be able to write
 * there, and nobody keeps them away from AI. So it loses an engagement the
 * moment one of these changes, without anybody having to think of the app.
 */
export function teamScope(user: Viewer): Prisma.EngagementWhereInput {
  if (user.outside) return NONE;
  const member = { ...wall(user), members: { some: { userId: user.id } } };
  const person = user.actsFor;
  if (!person) return member;
  return { AND: [...(person.everywhere ? [wall(user)] : [member, { id: { in: person.engagementIds } }]), aiMayRead(person.aiBlockedLabels), writerIn(person)] };
}

/** Prisma filter: engagements this person sees all of. The other ones they can open show what was delivered. */
export const fullScope = (user: Viewer): Prisma.EngagementWhereInput => (!user.actsFor && can(user, "engagements.view_all") ? wall(user) : teamScope(user));

/** Prisma filter: open engagements whose team and dates this person can change. */
export function planScope(user: Viewer): Prisma.EngagementWhereInput {
  if (user.outside) return NONE;
  return { status: { in: OPEN_ENGAGEMENTS }, ...wall(user), ...(managesAll(user) ? {} : { members: { some: { userId: user.id, role: "lead" } } }) };
}

/**
 * Somebody at a customer who sees all that was delivered there. They work on
 * those fixes like an owner does, so a customer needs no owner per system.
 */
export const isContact = (user: Viewer): boolean => user.outside && can(user, "systems.view_all") && can(user, "remediation.manage");
/** The same as a Prisma filter: whoever follows the fixes at a customer. */
export const contactsAt = (customerId: string): Prisma.UserWhereInput => ({ isActive: true, customerId, role: { permissions: { hasEvery: ["systems.view_all", "remediation.manage"] } } });

/** Prisma filter: released findings whose fix is this person's to follow. */
export function fixScope(user: Viewer): Prisma.FindingWhereInput {
  const inside = user.customers ? { engagement: wall(user) } : {};
  return { releasedAt: { not: null }, ...inside, ...(isContact(user) ? {} : { OR: [{ system: { owners: { some: { userId: user.id } } } }, { fixAssigneeId: user.id }] }) };
}

/** Prisma filter: colleagues, and the people of customers this person is let in to. Somebody at a customer: only who works there too. */
export const peopleNear = (user: Viewer): Prisma.UserWhereInput => (user.outside ? wall(user) : user.customers ? { OR: [{ customerId: null }, wall(user)] } : {});

/** Prisma filter: the people this person can look up. The security team sees everyone, others only themselves. */
export const peopleScope = (user: Viewer): Prisma.UserWhereInput => ({ isActive: true, kind: "human", ...(can(user, "engagements.view_all") || can(user, "engagements.manage") ? peopleNear(user) : { id: user.id }) });

/** Whether they may look colleagues up by name, to give them something to do. */
export const looksUp = (user: Viewer): boolean => (["remediation.manage", "engagements.manage", "systems.manage", "users.manage"] as const).some((p) => can(user, p));

/**
 * Prisma filter: the people and agents whose card this person can open, with how
 * to reach them. That is whoever they share work with: the team of the engagements
 * they see, who led what was delivered to them, who owns the systems they see and
 * who works on those fixes. And whoever they can look up anyway.
 */
export async function contactScope(user: Viewer): Promise<Prisma.UserWhereInput> {
  if (user.actsFor) return NONE;
  const near: Prisma.UserWhereInput[] = user.outside
    ? [wall(user)]
    : [
        ...(looksUp(user) ? [{ customerId: null, kind: "human" }] : []),
        ...(can(user, "engagements.manage") || can(user, "users.manage") ? [{ AND: [{ customerId: { not: null } }, wall(user)] }] : []),
      ];
  return {
    kind: { in: ["human", "agent"] },
    OR: [
      { id: user.id },
      ...near,
      { memberships: { some: { engagement: fullScope(user) } } },
      { memberships: { some: { role: "lead", engagement: await engagementScope(user) } } },
      { ownedSystems: { some: { system: systemScope(user) } } },
      { fixesAssigned: { some: await findingScope(user) } },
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

/** Prisma filter: the customers this person can know of. Testers without a view of everything: those they test for. */
export function customerScope(user: Viewer): Prisma.CustomerWhereInput {
  const among = user.customers ? { id: { in: [...user.customers] } } : {};
  const wide = user.outside || ["engagements.view_all", "engagements.manage", "systems.view_all", "systems.manage"].some((p) => can(user, p as Permission));
  return wide ? among : { ...among, engagements: { some: teamScope(user) } };
}

/** Prisma filter: report themes. One that is made for a customer can carry their name. */
export const themeScope = (user: Viewer): Prisma.ThemeWhereInput => (user.outside ? { id: { in: [] } } : user.customers ? { OR: [{ customers: { none: {} } }, { customers: { some: { id: { in: [...user.customers] } } } }] } : {});

export async function ownedSystemIds(prisma: PrismaClient, user: Viewer): Promise<string[]> {
  const rows = await prisma.systemOwner.findMany({ where: { userId: user.id, system: wall(user) }, select: { systemId: true } });
  return rows.map((r) => r.systemId);
}

export async function engagementAccessFor(prisma: PrismaClient, user: Viewer, engagement: Engagement): Promise<EngagementAccess | null> {
  if (!letIn(user, engagement.customerId)) return null;
  if (user.actsFor && !(await prisma.engagement.count({ where: { AND: [{ id: engagement.id }, teamScope(user)] } }))) return null;
  const member = user.outside ? null : await prisma.engagementMember.findUnique({ where: { engagementId_userId: { engagementId: engagement.id, userId: user.id } } });
  // An app that was let in everywhere works there before it is on the team.
  const role = (member?.role ?? (user.actsFor?.everywhere ? "agent" : null)) as MemberRole | null;
  const all = managesAll(user);
  const open = !isClosedEngagement(engagement.status);
  const delivers = can(user, "reports.deliver") && (role === "lead" || role === "reviewer" || all);

  if (role || all || can(user, "engagements.view_all")) {
    const writer = !!role && WRITERS.includes(role);
    return {
      engagement,
      role,
      view: "full",
      canWrite: open && can(user, "findings.write") && (writer || all),
      canReview: open && can(user, "findings.review") && (role === "lead" || role === "reviewer" || all),
      canManage: managesEngagement(user, engagement.status, role),
      canDeliver: open && delivers,
      canSendLetter: delivers,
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
  return { engagement, role: null, view: "released", canWrite: false, canReview: false, canManage: false, canDeliver: false, canSendLetter: false, systemIds };
}

/**
 * Prisma filter: engagements this person can open. It is empty for somebody who
 * sees all of them, and Prisma leaves an empty filter out of an OR, so in an OR
 * write `engagement: { is: scope }`. The same goes for the other scopes.
 */
export async function engagementScope(user: Viewer): Promise<Prisma.EngagementWhereInput> {
  if (user.actsFor) return teamScope(user);
  if (can(user, "engagements.view_all")) return wall(user);
  const or: Prisma.EngagementWhereInput[] = [teamScope(user)];
  if (can(user, "systems.view_all")) or.push({ status: { in: [...RELEASED_STATES] } });
  else or.push({ status: { in: [...RELEASED_STATES] }, systems: { some: { system: { owners: { some: { userId: user.id } } } } } });
  return { ...wall(user), OR: or };
}

/** Prisma filter: engagements this person can still change something in. Delivered ones too, until they are closed. */
export const editScope = (user: Viewer): Prisma.EngagementWhereInput => ({ status: { notIn: [...CLOSED] }, ...writerIn(user) });

/** Prisma filter: released findings this person can move along (canRemediate below). */
export function remediateScope(user: Viewer): Prisma.FindingWhereInput {
  if (managesAll(user)) return { releasedAt: { not: null }, engagement: wall(user) };
  return can(user, "remediation.manage") ? fixScope(user) : NONE;
}

/** Prisma filter: open engagements this person can write findings in. */
export function writeScope(user: Viewer): Prisma.EngagementWhereInput {
  return { status: { in: OPEN_ENGAGEMENTS }, ...writerIn(user) };
}

/**
 * Prisma filter: findings this person can see across engagements. The team
 * sees findings of engagements it can open in full; owners see released
 * findings on their systems.
 */
export async function findingScope(user: Viewer): Promise<Prisma.FindingWhereInput> {
  if (user.actsFor) return { engagement: teamScope(user) };
  const inside: Prisma.FindingWhereInput = user.customers ? { engagement: wall(user) } : {};
  if (can(user, "engagements.view_all")) return inside;
  const or: Prisma.FindingWhereInput[] = [{ engagement: teamScope(user) }];
  if (can(user, "systems.view_all")) or.push({ releasedAt: { not: null } });
  else or.push(fixScope(user));
  return { ...inside, OR: or };
}

/** Prisma filter: systems this person can see. All for the security team; for others their own and those of the engagements they are on. */
export function systemScope(user: Viewer): Prisma.SystemWhereInput {
  const tested = { engagements: { some: { engagement: teamScope(user) } } };
  if (user.actsFor) return tested;
  if (can(user, "systems.view_all") || can(user, "engagements.view_all")) return wall(user);
  return { ...wall(user), OR: [{ owners: { some: { userId: user.id } } }, tested] };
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
  /** Owner side: status, fixer, ticket, request retest. */
  canRemediate: boolean;
  canAcceptRisk: boolean;
  /** Tester side: record a retest result, mark false positive. */
  canRetest: boolean;
  /** Internal threads (team only) and shared threads (with the owners). */
  canSeeInternal: boolean;
  canComment: boolean;
}

export async function findingAccessFor(prisma: PrismaClient, user: Viewer, finding: Finding): Promise<FindingAccess | null> {
  const engagement = await prisma.engagement.findUnique({ where: { id: finding.engagementId } });
  if (!engagement || !letIn(user, engagement.customerId)) return null;
  const ea = await engagementAccessFor(prisma, user, engagement);
  const isReleased = !!finding.releasedAt;
  const owner = finding.systemId ? await prisma.systemOwner.findUnique({ where: { systemId_userId: { systemId: finding.systemId, userId: user.id } } }) : null;
  const all = managesAll(user);

  // The person an owner asked to fix it sees it too, and can move it along.
  const fixer = isReleased && finding.fixAssigneeId === user.id;
  let view: View | null = null;
  if (ea?.view === "full") view = "full";
  else if (isReleased && (owner || fixer || can(user, "systems.view_all"))) view = "released";
  if (!view) return null;

  const tester = view === "full" && can(user, "retests.perform") && (ea?.role === "lead" || ea?.role === "tester" || ea?.role === "reviewer" || can(user, "engagements.view_all"));
  return {
    finding,
    engagement: ea ?? released(engagement, null),
    view,
    canEdit: view === "full" && !!ea?.canWrite,
    canReview: view === "full" && !!ea?.canReview,
    canRemediate: isReleased && (((!!owner || fixer) && can(user, "remediation.manage")) || isContact(user) || all),
    canAcceptRisk: isReleased && (((owner?.role === "owner" || isContact(user)) && can(user, "risk.accept")) || all),
    canRetest: isReleased && tester,
    canSeeInternal: view === "full",
    canComment: can(user, "comments.write") && (view === "full" || isReleased),
  };
}
