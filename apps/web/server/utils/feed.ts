import { ACTIVITY, OWNER_VISIBLE_ACTIONS, QUIET_ACTIONS, findingRef, type ActivityAction } from "@flawtrail/core";
import { allOf, or, type Where } from "@flawtrail/db";
import { inventoryScope } from "./access";
import type { UsedToken } from "./audit-log";
import type { SessionUser } from "./auth";

// Activity for one engagement or finding, as the reader may see it: the team
// sees everything; owners only the remediation story of released findings
// and shared discussion.

/** Prisma filter: what happened to findings this person still sees. A finding can move to a system of somebody else. */
export const aboutSeen = async (user: SessionUser): Promise<Where<"ActivityEvent">> => {
  const seen = await findingScope(user);
  return (a) => or(a.findingId.isNull(), a.finding.some(seen));
};

// Who was asked to fix it, which the finding says too. Everything else that an event
// keeps can be about the testers' own work.
const forOwners = (e: { action: string; metadata: unknown }) => {
  if (e.action !== "assigned_finding") return {};
  const { to, added, removed } = (e.metadata ?? {}) as Record<string, unknown>;
  return { to, added, removed };
};

/** It is about a finding that was deleted since. */
export const findingGone = (e: { action: string; entityType: string; finding: unknown }) => e.entityType === "finding" && !e.finding && e.action !== "deleted_finding";

export async function feed(where: Where<"ActivityEvent">, { view, user }: { view: "full" | "released"; user: SessionUser }, take = 50) {
  const readable: Where<"ActivityEvent"> = view === "full" ? (a) => a.action.notIn([...QUIET_ACTIONS]) : allOf((a) => a.action.in([...OWNER_VISIBLE_ACTIONS]), await aboutSeen(user));
  const rows = await db.ActivityEvent.where(where)
    .where(readable)
    .orderBy((a) => a.createdAt.desc())
    .limit(view === "full" ? take : take * 2)
    .include("actor", (u) => u.select("id", "name", "kind"))
    .include("finding", (f) => f.select("id", "number", "title", "releasedAt"))
    .all();
  // Which tool a tester worked in is the team's business.
  const tokens = view === "full" ? await tokensFor(rows) : new Map<string, UsedToken>();
  const asset = view === "full" ? await assetNames(rows, inventoryScope(user)) : () => ({});
  return rows
    .filter((e) => view === "full" || ((!e.finding || e.finding.releasedAt) && (e.action !== "commented" || (e.metadata as { visibility?: string })?.visibility === "shared")))
    .slice(0, take)
    .map((e) => ({
      id: e.id,
      action: e.action,
      label: ACTIVITY[e.action as ActivityAction]?.label ?? e.action,
      icon: ACTIVITY[e.action as ActivityAction]?.icon ?? "activity",
      group: ACTIVITY[e.action as ActivityAction]?.group ?? "system",
      createdAt: e.createdAt.toISOString(),
      actor: e.actor,
      viaToken: !!e.tokenId,
      /** The connected app or API key a person did it with. An agent's own name says that already. */
      app: (e.actor?.kind === "human" && e.tokenId && tokens.get(e.tokenId)?.name) || null,
      finding: e.finding ? { id: e.finding.id, ref: e.finding.number ? findingRef(e.finding.number) : null, title: e.finding.title } : null,
      gone: findingGone(e),
      metadata: view === "full" ? { ...activityMetadata(e.metadata), ...asset(e.metadata) } : forOwners(e),
    }));
}
