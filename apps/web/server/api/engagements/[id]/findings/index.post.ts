import { PROOF_MAX, SEVERITIES } from "@flawtrail/core";
import { z } from "zod";

const narrativePart = z.looseObject({ type: z.literal("doc") }).nullable().default(null);

/** A write-up from the assistant (draft.post.ts), after the tester read it. */
const draft = z.object({
  ...findingPatchSchema.pick({ cvssVector: true, cwe: true, owasp: true, references: true }).required().shape,
  description: narrativePart,
  impact: narrativePart,
  steps: narrativePart,
  recommendation: narrativePart,
  /** Kept as an internal comment. */
  checks: z.array(z.string().trim().min(1).max(400)).max(5).default([]),
});

// A new finding: blank, from a library template, from the text of an earlier
// finding or from an AI draft. People write findings directly as drafts (they get
// their number at once); agent and scanner results come in through triage instead.
const body = z.object({
  title: z.string().trim().min(1).max(300).optional(),
  severity: z.enum(SEVERITIES).optional(),
  templateId: z.string().max(64).nullable().optional(),
  /** An earlier finding about the same thing, to start from its text. */
  earlierId: z.string().max(64).optional(),
  systemId: z.string().max(64).nullable().optional(),
  affected: z.array(z.string().trim().min(1).max(500)).max(500).optional(),
  /** What a person wrote about it. */
  description: narrativePart,
  draft: draft.optional(),
  evidence: z.array(evidenceSchema).max(PROOF_MAX).default([]),
});

export default defineEventHandler(async (event) => {
  const id = param(event);
  const a = await requireEngagement(event, id, "write");
  const b = await readValid(event, body);
  const t = b.templateId ? await prisma.findingTemplate.findFirst({ where: { id: b.templateId, archived: false } }) : null;
  if (b.templateId && !t) throw createError({ statusCode: 400, statusMessage: "That template doesn't exist." });
  const title = b.title ?? t?.title;
  if (!title) throw createError({ statusCode: 400, statusMessage: "Give the finding a title." });
  const [system] = await requireSystems(a.user, [b.systemId], a.engagement.customerId);
  await assertEvidence(a.user.id, b.evidence);
  const earlier = b.earlierId ? await earlierText(a.user, id, b.earlierId) : null;
  // The tester's own draft, what the library has, or what somebody wrote before.
  const from = b.draft ?? t ?? (earlier && { ...earlier, ...earlier.narrative, cvssVector: "" });
  const narrative = cleanNarrative({ ...from, ...(b.description ? { description: b.description } : {}) });
  const cvss = cvssUpdate(from?.cvssVector || "");

  const f = await prisma.$transaction(async (tx) => {
    const created = await createFinding(tx, {
      engagementId: id,
      userId: a.user.id,
      title,
      severity: b.severity ?? t?.severity ?? "medium",
      ...cvss,
      cwe: from?.cwe ?? "",
      owasp: from?.owasp ?? "",
      references: from?.references ?? [],
      tags: t?.tags ?? earlier?.tags ?? [],
      affected: b.affected ?? [],
      systemId: system?.id ?? null,
      narrative,
      source: b.draft ? "ai" : t ? "template" : "manual",
      sourceDetail: t ? t.title : "",
      templateId: t?.id ?? null,
      evidence: b.evidence,
    });
    if (b.draft?.checks.length) {
      const body = ["The assistant asks you to check:", ...b.draft.checks.map((c) => `- ${c}`)].join("\n");
      await tx.commentThread.create({ data: { engagementId: id, findingId: created.id, visibility: "internal", createdById: a.user.id, comments: { create: { authorId: a.user.id, body } } } });
    }
    return created;
  });
  await recordActivity(event, { actor: a.user, action: "created_finding", entityType: "finding", entityId: f.id, engagementId: id, findingId: f.id, systemId: f.systemId, metadata: { number: f.number, title: f.title, severity: f.severity, template: t?.title, ...(b.draft ? { ai: true } : {}), ...(b.evidence.length ? { evidence: b.evidence.length } : {}) } });
  return { id: f.id, number: f.number };
});
