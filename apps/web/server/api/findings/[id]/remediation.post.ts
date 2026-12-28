import { z } from "zod";

// The owner side of a released finding: who fix it, the ticket, and its
// status between open and in progress. Retests, risk acceptance and false
// positives have their own routes (they carry more than a status).
const body = z.object({
  status: z.enum(["open", "in_progress"]).optional(),
  /** People and groups. Only what changes, so that two owners don't undo each other's. */
  fixers: z.object({ add: z.array(partySchema).max(30).default([]), remove: z.array(partySchema).max(30).default([]) }).optional(),
  ticket: z.string().trim().max(300).optional(),
  note: z.string().trim().max(4000).optional(),
});

export default defineEventHandler(async (event) => {
  const a = await requireFinding(event, param(event));
  if (!a.canRemediate) deny("Only owners and assignees can change this.");
  const { fixers, ...b } = await readValid(event, body);
  const { customerId } = a.engagement.engagement;
  const add = fixers ? await requireParties(a.user, fixers.add, customerId, customerId ? "Choose active people or groups at this customer, or in your organisation with access to it." : "Choose active people or groups in your organisation.") : [];
  const audits = await changeRemediation(a.finding, { ...b, fixers: fixers && { add, remove: fixers.remove } }, a.user.id);
  for (const audit of audits) await recordActivity(event, { actor: a.user, ...audit });
  return { ok: true };
});
