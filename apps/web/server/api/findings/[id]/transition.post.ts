import { FINDING_STATES, STATE_TRANSITIONS, type ActivityAction, type FindingState } from "@flawtrail/core";
import { findingFieldsFor } from "@flawtrail/db";
import { z } from "zod";

// QA: triage → draft → in review → ready (or changes requested / dismissed).
// A finding gets its number when it leaves triage; numbers are never reused.
// `seen` is the last change by an agent that was on the screen (changedByAgent.version).
const body = z.object({ to: z.enum(FINDING_STATES), note: z.string().trim().max(4000).optional(), seen: seenVersion });

const ACTION: Partial<Record<FindingState, ActivityAction>> = {
  in_review: "submitted_finding",
  ready: "approved_finding",
  changes_requested: "requested_finding_changes",
  dismissed: "dismissed_finding",
};

export default defineEventHandler(async (event) => {
  const id = param(event);
  const a = await requireFinding(event, id);
  const { to, note, seen } = await readValid(event, body);
  const f = a.finding;
  if (f.releasedAt) throw createError({ statusCode: 409, statusMessage: "This finding was released to the system owner. You can edit it directly." });
  const from = f.state as FindingState;
  const t = (STATE_TRANSITIONS[from] ?? []).find((x) => x.to === to);
  if (!t) throw createError({ statusCode: 409, statusMessage: `A finding can't move from ${from.replace("_", " ")} to ${to.replace("_", " ")}.` });
  if (t.needs === "review" ? !a.canReview : !a.canEdit) deny(t.needs === "review" ? "Only the engagement's QA reviewers can do this." : "Only the engagement's testers can do this.");
  if ((to === "changes_requested" || to === "dismissed") && !note && from !== "triage") throw createError({ statusCode: 400, statusMessage: to === "dismissed" ? "Enter a reason for dismissing it." : "Describe what needs to change." });

  if (to === "in_review" || to === "ready") {
    const { fields } = await findingFieldsFor(db, a.engagement.engagement);
    assertRequiredFields(fields, f, to === "ready" ? "approving it" : "submitting it for review");
  }

  await collabRooms.flush(`finding:${id}`);
  const updated = await db.transaction(async (tx) => {
    const number = f.number ?? (to !== "dismissed" ? await allocateFindingNumber(tx, f.engagementId) : null);
    const count = await tx.Finding.where({ id, state: from, releasedAt: null }).updateAndCount({ state: to, number, ...(from === "triage" && to === "draft" && !f.assigneeId ? { assigneeId: a.user.id } : {}) });
    if (!count) throw createError({ statusCode: 409, statusMessage: "Somebody just changed the status of this finding. Reload to see it." });
    await assertSeen(tx, id, seen);
    // The reason travels with the finding as an internal comment.
    const reason = note
      ? await tx.CommentThread.select("id")
        .include("comments", (c) => c.select("id"))
        .create({ engagementId: f.engagementId, findingId: id, visibility: "internal", createdById: a.user.id, comments: (c) => c.create({ authorId: a.user.id, body: note }) })
      : null;
    if (to === "ready") await createFindingVersion(id, "review", a.user.id, tx);
    return { state: to, number, comment: reason?.comments[0]!.id };
  });
  const action: ActivityAction = from === "triage" && to === "draft" ? "accepted_triage" : (ACTION[to] ?? "reopened_finding");
  await recordActivity(event, { actor: a.user, action, entityType: "finding", entityId: id, engagementId: f.engagementId, findingId: id, systemId: f.systemId, metadata: { number: updated.number, title: f.title, from, to, comment: updated.comment } });
  if (to === "ready" || to === "dismissed") await tellInventory(a.engagement.engagement, [id], a.user.id);
  return { state: updated.state, number: updated.number };
});
