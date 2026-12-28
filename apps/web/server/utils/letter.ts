import { loadLetter, type Engagement, type Letter } from "@flawtrail/db";
import type { H3Event } from "h3";
import type { SessionUser } from "./auth";

/** The customer letter of an engagement, for whoever may send it. There is none while the organisation has them off. */
export async function requireLetter(event: H3Event, id: string): Promise<{ user: SessionUser; engagement: Engagement; letter: Letter }> {
  const a = await requireEngagement(event, id, "full");
  if (!(await orgSettings()).customerLetter) throw createError({ statusCode: 404, statusMessage: "Customer letters are turned off in Settings." });
  if (a.engagement.lock) deny(lockWords(a.engagement.lock)!);
  if (!a.canSendLetter) deny("Only the engagement lead, or a reviewer who can deliver reports, can create the customer letter.");
  const letter = await loadLetter(prisma, id);
  if (!letter) throw createError({ statusCode: 409, statusMessage: "Deliver the report first. The letter includes the delivery date." });
  return { user: a.user, engagement: a.engagement, letter };
}
