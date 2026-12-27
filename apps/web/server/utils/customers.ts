import { CUSTOMER_PERMISSIONS, ENGAGEMENT_TYPE_META, isPermission } from "@flawtrail/core";
import type { Customer, Prisma } from "@flawtrail/db";
import type { H3Event } from "h3";
import { z } from "zod";
import type { SessionUser } from "./auth";
import { cleanUpBody } from "./clean-up-schema";

// Customers: those the organisation tests for. A system and an engagement
// belong to one of them or to the organisation itself (null), and so do people.
// Who is let in where is decided in packages/db/src/access.ts. What this file
// keeps true is that whatever hangs together belongs to the same one: an
// engagement, its systems, its team, their owners and who fixes the findings.

/** The value of a customer filter that means the organisation's own. */
export const OWN = "own";
export const customerFilter = z.string().max(64).optional();
export const ofCustomer = (filter: string): { customerId: string | null } => ({ customerId: filter === OWN ? null : filter });

export const customerSelect = { select: { id: true, key: true, name: true } } satisfies Prisma.Engagement$customerArgs;
export type CustomerName = Prisma.CustomerGetPayload<typeof customerSelect>;
/** For a row in a list. People at a customer only ever see their own, so they needn't be told. */
export const customerOf = (user: SessionUser, c: CustomerName | null): CustomerName | null => (user.outside ? null : c);

const TYPE_PREFIXES = new Set(Object.values(ENGAGEMENT_TYPE_META).map((t) => t.codePrefix));
const shape = {
  name: z.string().trim().min(1).max(120),
  key: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z][A-Z0-9]{1,9}$/, "Use 2–10 capital letters or digits, starting with a letter, like NORD")
    .refine((k) => !TYPE_PREFIXES.has(k), "The codes of your own engagements begin with that one. Choose another."),
  contactName: z.string().trim().max(120),
  contactEmail: z.union([z.literal(""), z.string().trim().toLowerCase().email().max(200)]),
  notes: z.string().trim().max(4000),
  themeId: z.string().max(64).nullable(),
};
export const customerSchema = z.object({ ...shape, contactName: shape.contactName.default(""), contactEmail: shape.contactEmail.default(""), notes: shape.notes.default(""), themeId: shape.themeId.default(null) });
/** No defaults: PATCH changes only what it is sent. */
export const customerPatchSchema = z.object(shape).partial().extend({ archived: z.boolean().optional(), ...cleanUpBody(true) });

/** Adding customers and deciding what belongs to them, for those who plan everything there is. */
export const mayManageCustomers = (user: SessionUser): boolean => managesAll(user) && !user.customers;

export async function requireCustomerManager(event: H3Event): Promise<SessionUser> {
  const user = await requireUser(event);
  if (!mayManageCustomers(user)) deny("Only people who manage all engagements can change customers.");
  return user;
}

/** The customer something new is for, or null for the organisation itself. */
export async function requireCustomer(user: SessionUser, id: string | null): Promise<Customer | null> {
  if (!id) {
    if (!letIn(user, null)) throw createError({ statusCode: 400, statusMessage: "Choose the customer it is for." });
    return null;
  }
  const c = await prisma.customer.findFirst({ where: { AND: [{ id, archived: false }, customerScope(user)] } });
  if (!c) throw createError({ statusCode: 400, statusMessage: "That customer doesn't exist." });
  return c;
}

export async function assertCustomerFree(c: { name?: string; key?: string }, selfId: string | null) {
  const or: Prisma.CustomerWhereInput[] = [...(c.name ? [{ name: { equals: c.name, mode: "insensitive" as const } }] : []), ...(c.key ? [{ key: c.key }] : [])];
  const clash = or.length ? await prisma.customer.findFirst({ where: { OR: or, ...(selfId ? { id: { not: selfId } } : {}) }, select: { name: true, key: true } }) : null;
  if (clash) throw createError({ statusCode: 409, statusMessage: clash.key === c.key ? `${clash.name} already has the key ${clash.key}.` : `A customer called "${clash.name}" already exists.` });
}

export async function assertThemeThere(user: SessionUser, themeId: string | null | undefined) {
  if (themeId && !(await prisma.theme.count({ where: { AND: [{ id: themeId, archived: false }, themeScope(user)] } }))) throw createError({ statusCode: 400, statusMessage: "That theme doesn't exist." });
}

// ---------------------------------------------------------------------------
// People

/** Where somebody belongs: at a customer, or here, and then with everyone or only with some customers. */
export const belongsShape = {
  customerId: z.string().min(1).max(64).nullable().optional(),
  someCustomers: z.boolean().optional(),
  worksFor: z.array(z.string().max(64)).max(500).optional(),
};
export interface Belongs {
  customerId: string | null;
  someCustomers: boolean;
  worksFor: string[];
}

const names = (list: string[]) => (list.length > 3 ? `${list.slice(0, 3).join(", ")} and ${list.length - 3} more` : list.join(", "));

/** Refuse a role that is for the organisation's own people. A colleague who works for some customers can have any; what reaches over all of them doesn't count then. */
export async function assertBelongs(b: Belongs, role: { name: string; permissions: readonly string[] }, vendorId: string | null) {
  if (b.customerId) {
    if (!(await prisma.customer.count({ where: { id: b.customerId, archived: false } }))) throw createError({ statusCode: 400, statusMessage: "Choose a customer that exists." });
    if (vendorId) throw createError({ statusCode: 400, statusMessage: "Somebody works at a customer or at a consultancy, not both." });
    if (role.permissions.some((p) => isPermission(p) && !CUSTOMER_PERMISSIONS.includes(p))) {
      throw createError({ statusCode: 400, statusMessage: `The role ${role.name} is for your own people. Somebody at a customer sees what was delivered and works on the fixes: give them Customer contact, System owner, Developer or Viewer.` });
    }
  } else if (b.someCustomers) {
    const there = await prisma.customer.count({ where: { id: { in: b.worksFor } } });
    if (there !== new Set(b.worksFor).size) throw createError({ statusCode: 400, statusMessage: "One of the customers doesn't exist." });
  }
}

/** Refuse when that would leave them on a team, or in charge of a system or a fix, that they can't see any more. */
export async function assertNothingLeftBehind(userId: string, b: Belongs) {
  if (!b.customerId && !b.someCustomers) return;
  const beyond = { OR: [{ customerId: null }, { customerId: { notIn: b.customerId ? [b.customerId] : b.worksFor } }] };
  const open = { status: { in: ["open", "in_progress", "ready_for_retest"] } };
  const [teams, owned, fixes] = await Promise.all([
    prisma.engagement.findMany({ where: { AND: [{ members: { some: { userId } }, status: { notIn: ["closed", "cancelled"] } }, b.customerId ? {} : beyond] }, select: { code: true }, orderBy: { code: "asc" } }),
    prisma.system.findMany({ where: { AND: [{ owners: { some: { userId } } }, beyond] }, select: { name: true }, orderBy: { name: "asc" } }),
    prisma.finding.count({ where: { fixers: { some: { userId } }, ...open, engagement: beyond } }),
  ]);
  const left = [
    ...(teams.length ? [`are on the team of ${names(teams.map((t) => t.code))}`] : []),
    ...(owned.length ? [`own ${names(owned.map((s) => s.name))}`] : []),
    ...(fixes ? [`have ${fixes === 1 ? "a finding" : `${fixes} findings`} to fix`] : []),
  ];
  if (left.length) throw createError({ statusCode: 409, statusMessage: `They ${left.join(", and ")}, and would lose sight of it. Hand that over first.` });
}

// ---------------------------------------------------------------------------
// Moving things to a customer

export interface Move {
  systems: { id: string; key: string; name: string }[];
  engagements: { id: string; code: string; title: string; status: string }[];
  /** People who are part of it and aren't let in to where it goes, and groups of another customer. */
  shutOut: string[];
}

/**
 * What has to move together: a system takes the engagements it was tested in
 * along, those their other systems, and so on.
 */
export async function whatMoves(db: Prisma.TransactionClient, start: { systemIds: string[]; engagementIds: string[] }, to: string | null): Promise<Move> {
  const systems = new Set(start.systemIds);
  const engagements = new Set(start.engagementIds);
  for (let before = -1; before !== systems.size + engagements.size; ) {
    before = systems.size + engagements.size;
    const [links, findings] = await Promise.all([
      db.engagementSystem.findMany({ where: { OR: [{ systemId: { in: [...systems] } }, { engagementId: { in: [...engagements] } }] }, select: { systemId: true, engagementId: true } }),
      db.finding.findMany({ where: { systemId: { not: null }, OR: [{ systemId: { in: [...systems] } }, { engagementId: { in: [...engagements] } }] }, distinct: ["systemId", "engagementId"], select: { systemId: true, engagementId: true } }),
    ]);
    for (const l of [...links, ...findings]) {
      systems.add(l.systemId!);
      engagements.add(l.engagementId);
    }
  }
  const inSystems = { id: { in: [...systems] } };
  const inEngagements = { id: { in: [...engagements] } };
  const [s, e, shutOut, groups] = await Promise.all([
    db.system.findMany({ where: inSystems, orderBy: { name: "asc" }, select: { id: true, key: true, name: true } }),
    db.engagement.findMany({ where: inEngagements, orderBy: { code: "asc" }, select: { id: true, code: true, title: true, status: true, lock: true } }),
    db.user.findMany({
      where: {
        isActive: true,
        OR: [
          { AND: [{ memberships: { some: { engagement: inEngagements } } }, { NOT: staffFor(to) }] },
          { AND: [{ OR: [{ ownedSystems: { some: { system: inSystems } } }, { fixes: { some: { finding: { engagement: inEngagements } } } }] }, { NOT: peopleFor(to) }] },
        ],
      },
      orderBy: { name: "asc" },
      select: { name: true },
    }),
    db.group.findMany({
      where: { AND: [{ OR: [{ systems: { some: { system: inSystems } } }, { fixes: { some: { finding: { engagement: inEngagements } } } }] }, { NOT: groupsFor(to) }] },
      orderBy: { name: "asc" },
      select: { name: true },
    }),
  ]);
  // Who works on the fixes in there can't be seen, so nobody can say whether they may know of it.
  const away = e.filter((x) => x.lock);
  if (away.length) throw createError({ statusCode: 409, statusMessage: `${away.slice(0, 3).map((x) => x.code).join(", ")}${away.length > 3 ? ` and ${away.length - 3} more` : ""} ${away.length === 1 ? "is" : "are"} locked away and would move too. Unlock ${away.length === 1 ? "it" : "them"} first.` });
  return { systems: s, engagements: e, shutOut: [...shutOut, ...groups].map((p) => p.name) };
}
