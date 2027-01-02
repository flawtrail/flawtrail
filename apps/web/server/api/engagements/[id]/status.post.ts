import { ENGAGEMENT_STATUS_META, type EngagementStatus } from "@flawtrail/core";
import { doubtEngagement } from "@flawtrail/db/inventory";
import { z } from "zod";

// Moving an engagement along. Delivery has its own route (it releases
// findings and freezes a report version); here are the other steps.
const MOVES: Record<string, string[]> = {
  planned: ["active", "cancelled"],
  active: ["planned", "reporting", "cancelled"],
  reporting: ["active", "cancelled"],
  delivered: ["reporting", "closed"],
  closed: ["delivered"],
  cancelled: ["planned"],
};

const body = z.object({ status: z.enum(["planned", "active", "reporting", "delivered", "closed", "cancelled"]) });

export default defineEventHandler(async (event) => {
  const id = param(event);
  const user = await requireUser(event);
  const { status } = await readValid(event, body);
  const e = await db.Engagement.first({ id });
  const access = e ? await engagementAccessFor(user, e) : null;
  if (!e || !access || access.view !== "full") notFound("That engagement");
  if (e.lock) deny(lockWords(e.lock)!);
  // Closed engagements can only be reopened by security leads.
  if (!(access.canManage || (managesAll(user) && (e.status === "closed" || e.status === "cancelled")))) deny("Only the engagement lead or a security lead can change this.");
  if (!MOVES[e.status]?.includes(status)) {
    throw createError({ statusCode: 409, statusMessage: `A ${ENGAGEMENT_STATUS_META[e.status as EngagementStatus]?.label.toLowerCase() ?? e.status} engagement can't move to ${ENGAGEMENT_STATUS_META[status].label.toLowerCase()}.` });
  }
  if (status === "delivered" && !e.deliveredAt) throw createError({ statusCode: 409, statusMessage: "Deliver the report to mark the engagement as delivered." });
  const count = await db.Engagement.where({ id, status: e.status, lock: "" }).updateAndCount({ status, closedAt: status === "closed" ? new Date() : status === "delivered" ? null : e.closedAt });
  if (!count) throw createError({ statusCode: 409, statusMessage: "Somebody else just changed the status. Reload the page." });
  // Nobody goes on writing in one that is closed.
  await collabRooms.recheck();
  await recordActivity(event, { actor: user, action: "changed_engagement_status", entityType: "engagement", entityId: id, engagementId: id, metadata: { from: e.status, to: status } });
  if (status === "cancelled") await doubtEngagement(db, id);
  return { status };
});
