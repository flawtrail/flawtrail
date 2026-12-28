import { KEEP_MONTHS_MAX, monthsAfter } from "@flawtrail/core";
import { forgetAnnounced } from "@flawtrail/db";
import { z } from "zod";

// Nothing of this engagement is deleted after its time before a date, and why.
const body = z.object({
  /** Null: its time counts again. */
  until: z.iso.datetime().nullable(),
  reason: z.string().trim().max(500).default(""),
});

export default defineEventHandler(async (event) => {
  const id = param(event);
  const user = await requireUser(event);
  // Administrators can also keep one that they can't open: they see its code in the settings.
  const known = can(user, "settings.manage") && (await prisma.engagement.findUnique({ where: { id }, select: { id: true, code: true } }));
  const a = known ? null : await requireEngagementEvenLocked(event, id);
  if (a && (a.view !== "full" || !mayKeep(a))) deny("Only the engagement lead, a security lead or an administrator can change this.");
  const { code } = known || a!.engagement;
  const b = await readValid(event, body);
  const until = b.until ? new Date(b.until) : null;
  if (until && until <= new Date()) throw createError({ statusCode: 400, statusMessage: "Choose today or a later date." });
  if (until && until > monthsAfter(new Date(Date.now() + 86_400_000), KEEP_MONTHS_MAX)) throw createError({ statusCode: 400, statusMessage: `Choose a date within ${KEEP_MONTHS_MAX / 12} years. You can extend it again later.` });
  if (until && !b.reason) throw createError({ statusCode: 400, statusMessage: "Enter a reason for keeping it longer." });
  await prisma.$transaction(async (tx) => {
    await tx.engagement.update({ where: { id }, data: { keepUntil: until, keepReason: until ? b.reason : "" } });
    await forgetAnnounced(tx, { id });
  });
  await recordActivity(event, { actor: user, action: "kept_longer", entityType: "engagement", entityId: id, engagementId: id, metadata: { code, until: b.until, reason: b.reason } });
  return { ok: true };
});
