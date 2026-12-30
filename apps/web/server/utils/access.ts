import { isAway, type LockState } from "@flawtrail/core";
import type { H3Event } from "h3";
import { access as rules, type Row } from "@flawtrail/db";
import type { SessionUser } from "./auth";

// Who sees what, for a request. The rules themselves are in
// packages/db/src/access.ts, shared with the worker; here they get this app's
// database and turn into a 404 or a 403.

export type EngagementAccess = rules.EngagementAccess;
export type FindingAccess = rules.FindingAccess;

export const managesAll = (user: SessionUser) => rules.managesAll(user);
export const managesEngagement = (user: SessionUser, status: string, role: string | null | undefined) => rules.managesEngagement(user, status, role);
export const planScope = (user: SessionUser) => rules.planScope(user);
export const peopleScope = (user: SessionUser) => rules.peopleScope(user);
export const peopleNear = (user: SessionUser) => rules.peopleNear(user);
export const contactScope = (user: SessionUser) => rules.contactScope(user);
export const looksUp = (user: SessionUser) => rules.looksUp(user);
export const ownedSystemIds = (user: SessionUser) => rules.ownedSystemIds(db, user);
export const engagementAccessFor = (user: SessionUser, engagement: Row<"Engagement">) => rules.engagementAccessFor(db, user, engagement);
export const findingAccessFor = (user: SessionUser, finding: Row<"Finding">) => rules.findingAccessFor(db, user, finding);
export const teamScope = (user: SessionUser) => rules.teamScope(user);
export const fullScope = (user: SessionUser) => rules.fullScope(user);
export const engagementScope = (user: SessionUser) => rules.engagementScope(user);
export const writeScope = (user: SessionUser) => rules.writeScope(user);
export const editScope = (user: SessionUser) => rules.editScope(user);
export const remediateScope = (user: SessionUser) => rules.remediateScope(user);
export const findingScope = (user: SessionUser) => rules.findingScope(user);
export const lockedFindingScope = (user: SessionUser) => rules.lockedFindingScope(db, user);
export const lockedFindingFor = (user: SessionUser, id: string) => rules.lockedFindingFor(db, user, id);
export const fixScope = (user: SessionUser) => rules.fixScope(user);
export const customerScope = (user: SessionUser) => rules.customerScope(user);
export const themeScope = (user: SessionUser) => rules.themeScope(user);
export const themesToChoose = (user: SessionUser) => rules.themesToChoose(user);
export const groupScope = (user: SessionUser) => rules.groupScope(user);
export const ownerRoleOn = (user: SessionUser, systemId: string) => rules.ownerRoleOn(db, user.id, systemId);
export const { aiMayRead, needsNoTeam, isClosedEngagement, letIn, wall, staffFor, peopleFor, groupsFor, groupsWith, membersFor, isContact, contactsAt, lookedAfterBy, givenTo } = rules;
export const systemScope = (user: SessionUser) => rules.systemScope(user);
export const inventoryScope = (user: SessionUser) => rules.inventoryScope(user);
export const seesAllAssets = (user: SessionUser) => rules.seesAllAssets(user);
export const inventoryCustomers = (user: SessionUser) => rules.inventoryCustomers(user);
export const inInventory = (user: SessionUser, customerId: string | null) => rules.inInventory(user, customerId);
export const inboxScope = (user: SessionUser) => rules.inboxScope(user);

/** Why nobody can change it now, or null when that has nothing to do with locking it away. */
export function lockWords(lock: string): string | null {
  const words: Record<LockState, string | null> = {
    "": null,
    locking: "This engagement is being locked, so it can't be changed.",
    locked: "This engagement is locked. Anyone on the team with the passphrase can unlock it.",
    unlocking: "This engagement is being unlocked. Try again in a moment.",
    reading: "This engagement is unlocked as read-only, so it can't be changed.",
  };
  return words[lock as LockState] ?? null;
}

/** 423, with where it is: a page can say so instead of that something is broken. */
export function lockedAway(e: Pick<Row<"Engagement">, "id" | "code" | "lock">): never {
  throw createError({ statusCode: 423, statusMessage: lockWords(e.lock)!, data: { code: "locked_away", engagement: { id: e.id, code: e.code } } });
}

/** The engagement whether or not it is locked away, for what still works then. Otherwise use requireEngagement. */
export async function requireEngagementEvenLocked(event: H3Event, id: string, what = "That engagement"): Promise<EngagementAccess & { user: SessionUser }> {
  const user = await requireUser(event);
  const e = await db.Engagement.first({ id });
  const access = e ? await engagementAccessFor(user, e) : null;
  if (!access) notFound(what);
  return { ...access, user };
}

/**
 * The engagement, or 404 when it doesn't exist or this person can't see it, and 423 when it is locked away.
 * `what` is what they asked for, when that is something in it: the answer is then the same as when that doesn't exist.
 */
export async function requireEngagement(event: H3Event, id: string, need?: "full" | "write" | "manage" | "review" | "deliver", what = "That engagement"): Promise<EngagementAccess & { user: SessionUser }> {
  const access = await requireEngagementEvenLocked(event, id, what);
  if (need && access.view !== "full") notFound(what);
  const { lock } = access.engagement;
  if (isAway(lock)) lockedAway(access.engagement);
  if (need && need !== "full" && lock) deny(lockWords(lock)!);
  if (need === "write" && !access.canWrite) deny(rules.isClosedEngagement(access.engagement.status) ? "This engagement is closed. Reopen it to make changes." : "Only the engagement's testers can change this.");
  if (need === "manage" && !access.canManage) deny("Only the engagement lead or a security lead can change this.");
  if (need === "review" && !access.canReview) deny("Only the engagement's QA reviewers can do this.");
  if (need === "deliver" && !access.canDeliver) deny("Only the engagement lead, or a reviewer who can deliver reports, can deliver the report.");
  return access;
}

export async function requireFinding(event: H3Event, id: string, what = "That finding"): Promise<FindingAccess & { user: SessionUser }> {
  const user = await requireUser(event);
  const f = await db.Finding.first({ id });
  const access = f ? await findingAccessFor(user, f) : null;
  if (!access) {
    const away = f ? null : await lockedFindingFor(user, id);
    if (away) lockedAway(away);
    notFound(what);
  }
  return { ...access, user };
}

export function deny(message: string): never {
  throw createError({ statusCode: 403, statusMessage: message });
}
