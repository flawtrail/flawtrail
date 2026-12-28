import { isPermission } from "@flawtrail/core";
import { SOURCE, text } from "@flawtrail/i18n";
import type { SessionUser } from "./auth";

export const PASSWORD_MIN = 10;

export async function orgSettings() {
  return prisma.orgSettings.upsert({ where: { id: "org" }, update: {}, create: { id: "org" } });
}

/**
 * Refuse to hand out, or to change, more than somebody has themselves:
 * otherwise whoever may manage people could make themselves anything. Those who
 * also manage the settings, sign-in among them, run the place and may do it all.
 */
export function assertWithinReach(actor: SessionUser, permissions: readonly string[], refusal: string) {
  if (can(actor, "settings.manage")) return;
  if (permissions.some((p) => isPermission(p) && !can(actor, p))) throw createError({ statusCode: 403, statusMessage: refusal });
}

/**
 * How many engagements an account is on that somebody doesn't see all of. Counted
 * twice, here and below: whoever sees everything has an empty filter, and Prisma
 * leaves out a NOT around one.
 */
async function engagementsBeyond(user: SessionUser, userId: string): Promise<number> {
  const [on, open] = await Promise.all([prisma.engagementMember.count({ where: { userId } }), prisma.engagementMember.count({ where: { userId, engagement: fullScope(user) } })]);
  return on - open;
}

/** Whether an account gets at something that this person can't see: by its teams, its systems or what it was asked to fix. */
async function seesMore(user: SessionUser, userId: string): Promise<boolean> {
  const fixes = { AND: [givenTo(userId), { releasedAt: { not: null } }] };
  const [beyond, systems, seenSystems, toFix, seenToFix] = await Promise.all([
    engagementsBeyond(user, userId),
    prisma.system.count({ where: lookedAfterBy(userId) }),
    prisma.system.count({ where: { AND: [lookedAfterBy(userId), systemScope(user)] } }),
    prisma.finding.count({ where: fixes }),
    prisma.finding.count({ where: { AND: [fixes, await findingScope(user)] } }),
  ]);
  return beyond > 0 || seenSystems < systems || seenToFix < toFix;
}

/** The same for an account: whoever can change how somebody signs in can become them. */
export async function assertPersonWithinReach(actor: SessionUser, userId: string) {
  if (userId === actor.id || can(actor, "settings.manage")) return;
  const target = await prisma.user.findUnique({ where: { id: userId }, select: { role: { select: { permissions: true } } } });
  if (!target) return;
  assertWithinReach(actor, target.role.permissions, "They have more permissions than you, so only an administrator can change this.");
  if (await seesMore(actor, userId)) deny("They work on something you don't have access to, so only an administrator can change this.");
}

/** Refuse a change that would leave nobody able to manage users. */
export async function assertAdminRemains(change: { userId?: string; active?: boolean; roleId?: string; rolePermissions?: { roleId: string; permissions: string[] } }) {
  const roles = await prisma.role.findMany({ select: { id: true, permissions: true } });
  const perms = new Map(roles.map((r) => [r.id, change.rolePermissions?.roleId === r.id ? change.rolePermissions.permissions : r.permissions]));
  const users = await prisma.user.findMany({ where: { isActive: true, customerId: null, someCustomers: false }, select: { id: true, roleId: true } });
  const admins = users.filter((u) => {
    if (u.id === change.userId && change.active === false) return false;
    const roleId = u.id === change.userId && change.roleId ? change.roleId : u.roleId;
    return perms.get(roleId)?.includes("users.manage");
  });
  if (!admins.length) throw createError({ statusCode: 409, statusMessage: "At least one person must be able to manage people. Give somebody else that permission first." });
}

export function sessionRow(s: { id: string; method: string; ip: string | null; userAgent: string | null; authenticatedAt: Date; lastSeenAt: Date }, currentId: string | null, language: string) {
  return { id: s.id, method: s.method, ip: s.ip ?? "", device: describeAgent(s.userAgent, language), signedInAt: s.authenticatedAt.toISOString(), lastSeenAt: s.lastSeenAt.toISOString(), current: s.id === currentId };
}

/** "Chrome on Windows". What is kept, such as the audit log, has it in English. */
export function describeAgent(ua: string | null, language: string = SOURCE): string {
  if (!ua) return text(language, "account.sessions.unknownDevice");
  const browser = /Edg\//.test(ua) ? "Edge" : /Firefox\//.test(ua) ? "Firefox" : /Chrome\//.test(ua) ? "Chrome" : /Safari\//.test(ua) ? "Safari" : text(language, "account.sessions.browser");
  const os = /Windows/.test(ua) ? "Windows" : /Mac OS X/.test(ua) ? (/(iPhone|iPad)/.test(ua) ? "iOS" : "macOS") : /Android/.test(ua) ? "Android" : /Linux/.test(ua) ? "Linux" : "";
  return os ? text(language, "account.sessions.on", { browser, system: os }) : browser;
}
