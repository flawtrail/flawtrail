import { OPEN_ASKS, OPEN_ENGAGEMENTS, hasPermission, monthsBetween, nextTest, type NextTest, type Permission } from "@flawtrail/core";
import { contactsAt, letIn, systemScope, viewerOf, wall, type Viewer } from "./access";
import { MANAGERS, canGetEmail, personSelect } from "./email";
import type { OrgSettings, Prisma, PrismaClient } from "./generated/client";
import { emailProblem } from "./smtp";

// Tests that people ask for (TestRequest): who may ask, who sees what was asked
// for, and which systems should be tested again. The web app asks for every
// request, and the worker once more before an email is sent.
//
// - Whoever plans engagements decides about them: all of the customers they are
//   let in to, and never a draft. An agent never does, whatever its role says.
// - Whoever asked follows their own. The one who answers the technical questions
//   sees it once it is planned.
// - System owners and people at a customer can ask when an administrator lets
//   them, and only for systems they own, or that company's.

export type AskSettings = Pick<OrgSettings, "askOwners" | "askCustomers">;
const can = (user: Viewer, p: Permission) => hasPermission(user.permissions, p);
const NONE = { id: { in: [] as string[] } };

/** Whether they see what others asked for, and plan or decline it. */
export const decidesAsks = (user: Viewer): boolean => !user.actsFor && !user.outside && can(user, "engagements.manage");

/** Whether they may ask for a test at all. Somebody who only reads can't, and whoever plans tests always can. */
export function mayAsk(user: Viewer, org: AskSettings): boolean {
  if (user.actsFor) return false;
  return decidesAsks(user) || (can(user, "remediation.manage") && (user.outside ? org.askCustomers : org.askOwners));
}

/** Somebody who is an owner there, by name or in a group. Not only technical. */
export const ownedBy = (userId: string): Prisma.SystemWhereInput => ({
  OR: [{ owners: { some: { userId, role: "owner" } } }, { ownerGroups: { some: { role: "owner", group: { members: { some: { userId } } } } } }],
});

/** Prisma filter: the systems they can ask a test of. */
export function askScope(user: Viewer, org: AskSettings): Prisma.SystemWhereInput {
  if (!mayAsk(user, org)) return NONE;
  return { AND: [{ archived: false }, wall(user), decidesAsks(user) || user.outside ? systemScope(user) : ownedBy(user.id)] };
}

/** Prisma filter: what others asked for and they decide about. */
export const asksToDecide = (user: Viewer): Prisma.TestRequestWhereInput => (decidesAsks(user) ? { ...wall(user), state: { not: "draft" } } : NONE);

/** Prisma filter: what they asked for themselves, and what they answer the technical questions about. */
export const asksFollowed = (user: Viewer): Prisma.TestRequestWhereInput =>
  user.actsFor ? NONE : { ...wall(user), OR: [{ askedById: user.id }, { contactId: user.id, state: "planned" }] };

/** The names of what each of these is about: its systems, as long as they are of the same customer, and those that aren't in Flawtrail yet. */
export async function askedSystems(prisma: PrismaClient, asks: { id: string; customerId: string | null; systemIds: string[] }[]): Promise<Map<string, { id: string; key: string; name: string }[]>> {
  const rows = await prisma.system.findMany({ where: { id: { in: [...new Set(asks.flatMap((a) => a.systemIds))] } }, select: { id: true, key: true, name: true, customerId: true } });
  const by = new Map(rows.map((s) => [s.id, s]));
  return new Map(
    asks.map((a) => [
      a.id,
      a.systemIds.flatMap((id) => {
        const s = by.get(id);
        return s && s.customerId === a.customerId ? [{ id: s.id, key: s.key, name: s.name }] : [];
      }),
    ]),
  );
}

// ---------------------------------------------------------------------------
// Again and again

export interface Rhythm {
  /** 0: nobody is reminded. */
  months: number;
  last: { id: string; code: string; deliveredAt: Date } | null;
  next: NextTest | null;
  /** It is being tested or planned, or somebody asked for it, so nobody has to do anything. */
  busy: boolean;
}

/** When these systems were tested last and should be again. `seen`: only engagements that whoever looks can open. */
export async function rhythmOf(
  prisma: PrismaClient,
  systems: { id: string; retestMonths: number | null }[],
  org: Pick<OrgSettings, "retestMonths" | "retestRemindWeeks">,
  { seen = {}, now = new Date() }: { seen?: Prisma.EngagementWhereInput; now?: Date } = {},
): Promise<Map<string, Rhythm>> {
  const systemId = { in: systems.map((s) => s.id) };
  const [delivered, open, asked] = await Promise.all([
    prisma.engagementSystem.findMany({
      where: { systemId, engagement: { AND: [seen, { status: { in: ["delivered", "closed"] }, deliveredAt: { not: null } }] } },
      select: { systemId: true, engagement: { select: { id: true, code: true, deliveredAt: true } } },
      orderBy: { engagement: { deliveredAt: "desc" } },
    }),
    prisma.engagementSystem.findMany({ where: { systemId, engagement: { status: { in: OPEN_ENGAGEMENTS } } }, select: { systemId: true } }),
    prisma.testRequest.findMany({ where: { state: { in: OPEN_ASKS }, systemIds: { hasSome: systemId.in } }, select: { systemIds: true } }),
  ]);
  const busy = new Set([...open.map((e) => e.systemId), ...asked.flatMap((a) => a.systemIds)]);
  return new Map(
    systems.map((s) => {
      const e = delivered.find((d) => d.systemId === s.id)?.engagement;
      const last = e ? { id: e.id, code: e.code, deliveredAt: e.deliveredAt! } : null;
      const months = monthsBetween(s.retestMonths, org.retestMonths);
      return [s.id, { months, last, next: nextTest(last?.deliveredAt, months, org.retestRemindWeeks, now), busy: busy.has(s.id) }];
    }),
  );
}

/** Whether somebody should ask for the next test now. */
export const isTimeAgain = (r: Rhythm | undefined): boolean => !!r?.next && r.next.state !== "later" && !r.busy;

/** Told about once, until the system has been tested again. */
const reminderKey = (systemId: string, engagementId: string) => `again:${systemId}:${engagementId}:`;

/**
 * One reminder for the owners of each system that should be tested again soon,
 * and for whoever led the last test. When that person has left or can't plan
 * tests, those who plan all of them hear it instead.
 */
export async function queueTestReminders(prisma: PrismaClient, now = new Date()): Promise<number> {
  const org = await prisma.orgSettings.findUnique({ where: { id: "org" } });
  if (!org?.emailEnabled || emailProblem(org)) return 0;
  const systems = await prisma.system.findMany({
    where: { archived: false, OR: [{ retestMonths: { gt: 0 } }, ...(org.retestMonths ? [{ retestMonths: null }] : [])], engagements: { some: { engagement: { deliveredAt: { not: null } } } } },
    select: { id: true, retestMonths: true, customerId: true },
  });
  const rhythms = await rhythmOf(prisma, systems, org, { now });
  const due = systems.filter((s) => isTimeAgain(rhythms.get(s.id)));
  if (!due.length) return 0;
  const told = await prisma.email.findMany({ where: { kind: "test_due", key: { not: null }, engagementId: { in: due.map((s) => rhythms.get(s.id)!.last!.id) } }, select: { key: true } });

  let count = 0;
  for (const s of due) {
    const { last } = rhythms.get(s.id)!;
    const key = reminderKey(s.id, last!.id);
    if (told.some((e) => e.key!.startsWith(key))) continue;
    const able = async (who: Prisma.UserWhereInput) => (await prisma.user.findMany({ where: { AND: [who, { isActive: true, kind: "human" }] }, select: personSelect })).filter((p) => canGetEmail(p, "test_due") && letIn(viewerOf(p), s.customerId));
    const planners = async (who: Prisma.UserWhereInput) => (await able(who)).filter((p) => decidesAsks(viewerOf(p)));
    let owners = await able({ OR: [{ ownedSystems: { some: { systemId: s.id, role: "owner" } } }, { groups: { some: { group: { systems: { some: { systemId: s.id, role: "owner" } } } } } }] });
    if (!owners.length && s.customerId) owners = await able(contactsAt(s.customerId));
    let leads = await planners({ memberships: { some: { engagementId: last!.id, role: "lead" } } });
    if (!leads.length) leads = await planners(MANAGERS);
    const people = new Map([...owners, ...leads].filter((p) => !p.emailOff.includes("test_due")).map((p) => [p.id, p]));
    const rows = [...people.keys()].map((userId) => ({ userId, kind: "test_due", engagementId: last!.id, data: { system: s.id }, key: key + userId }));
    if (rows.length) count += (await prisma.email.createMany({ data: rows, skipDuplicates: true })).count;
  }
  return count;
}
