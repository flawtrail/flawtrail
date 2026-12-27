import { ACTIVITY, OWNER_VISIBLE_ACTIONS, QUIET_ACTIONS, findingRef, type ActivityAction } from "@flawtrail/core";
import type { Prisma } from "@flawtrail/db";
import type { UsedToken } from "./audit-log";
import type { SessionUser } from "./auth";

// Activity for one engagement or finding, as the reader may see it: the team
// sees everything; owners only the remediation story of released findings
// and shared discussion.

/** Prisma filter: what happened to findings this person still sees. A finding can move to a system of somebody else. */
export const aboutSeen = async (user: SessionUser): Promise<Prisma.ActivityEventWhereInput> => ({ OR: [{ findingId: null }, { finding: { is: await findingScope(user) } }] });

// Who was asked to fix it, which the finding says too. Everything else that an event
// keeps can be about the testers' own work.
const forOwners = (e: { action: string; metadata: unknown }) => {
  if (e.action !== "assigned_finding") return {};
  const { to, added, removed } = (e.metadata ?? {}) as Record<string, unknown>;
  return { to, added, removed };
};

export async function feed(where: Prisma.ActivityEventWhereInput, { view, user }: { view: "full" | "released"; user: SessionUser }, take = 50) {
  const rows = await prisma.activityEvent.findMany({
    where: view === "full" ? { AND: [where, { action: { notIn: [...QUIET_ACTIONS] } }] } : { AND: [where, { action: { in: [...OWNER_VISIBLE_ACTIONS] } }, await aboutSeen(user)] },
    orderBy: { createdAt: "desc" },
    take: view === "full" ? take : take * 2,
    include: { actor: { select: { id: true, name: true, kind: true } }, finding: { select: { id: true, number: true, title: true, releasedAt: true } } },
  });
  // Which tool a tester worked in is the team's business.
  const tokens = view === "full" ? await tokensFor(rows) : new Map<string, UsedToken>();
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
      /** The connected app a person did it with. An agent's own name says that already. */
      app: e.actor?.kind === "human" && e.tokenId && tokens.get(e.tokenId)?.app ? tokens.get(e.tokenId)!.name : null,
      finding: e.finding ? { id: e.finding.id, ref: e.finding.number ? findingRef(e.finding.number) : null, title: e.finding.title } : null,
      metadata: view === "full" ? activityMetadata(e.metadata) : forOwners(e),
    }));
}
