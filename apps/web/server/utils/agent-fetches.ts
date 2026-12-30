import { and, everything, holds } from "@flawtrail/db";
import type { H3Event } from "h3";
import type { AgentAudit } from "./agent";
import type { SessionUser } from "./auth";

/** The same thing again within this time is one line: a long text is read in parts, and a report before each change to it. */
const AGAIN_MS = 60 * 60_000;

/** An agent or a tool got something out with its key: which key, from which address, and what. */
export async function recordFetch(event: H3Event, agent: SessionUser, audit: AgentAudit): Promise<void> {
  const ip = keptIp(event);
  const evidence = audit.metadata?.evidence;
  const before = await db.ActivityEvent.where((a) =>
    and(
      a.actorId.eq(agent.id),
      a.createdAt.gt(new Date(Date.now() - AGAIN_MS)),
      a.action.eq(audit.action),
      a.engagementId.eq(audit.engagementId!),
      agent.tokenId ? a.tokenId.eq(agent.tokenId) : a.tokenId.isNull(),
      // The same key from somewhere else is news.
      ip ? a.ip.eq(ip) : a.ip.isNull(),
      evidence ? holds(a.metadata, { evidence: String(evidence) }) : everything(),
    ),
  ).select("id").first();
  if (!before) await recordActivity(event, { actor: agent, ...audit });
}
