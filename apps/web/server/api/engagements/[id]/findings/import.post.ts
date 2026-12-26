import { FILE_EVIDENCE_MAX, FINDING_FILES_MAX, SEVERITIES, findingRef } from "@flawtrail/core";
import { z } from "zod";

const MAX_BYTES = 30 * 1024 * 1024;

// Findings people wrote elsewhere, as drafts of whoever brings them in. The
// browser reads the files and shows what is in them first
// (EngImportFindingsDialog), so this gets findings, not files. All or nothing.
const body = z.object({
  findings: z
    .array(
      z.object({
        ...findingPatchSchema.pick({ title: true, severity: true, cvssVector: true, cwe: true, owasp: true, affected: true, references: true, tags: true, systemId: true }).required().shape,
        ...narrativeSchema.shape,
        severity: z.enum(SEVERITIES),
        evidence: z.array(evidenceSchema).max(FILE_EVIDENCE_MAX).default([]),
        /** The file it was in, or the project in another tool. */
        file: z.string().trim().max(300).default(""),
      }),
    )
    .min(1)
    .max(FINDING_FILES_MAX),
});

export default defineEventHandler(async (event) => {
  const id = param(event);
  const { user, engagement } = await requireEngagement(event, id, "write");
  await throttle(event, `import-findings:${user.id}`, { limit: 20, windowMs: 10 * 60_000, lockMs: 60_000 });
  if (Number(getHeader(event, "content-length") ?? 0) > MAX_BYTES) throw createError({ statusCode: 413, statusMessage: "That is too much text at once. Import fewer findings at a time." });
  const { findings } = await readValid(event, body);

  await requireSystems(user, findings.map((f) => f.systemId), engagement.customerId);
  await assertEvidence(user.id, findings.flatMap((f) => f.evidence));
  const ready = findings.map(({ file, description, impact, steps, recommendation, cvssVector, ...f }) => ({
    ...f,
    ...cvssUpdate(cvssVector),
    narrative: cleanNarrative({ description, impact, steps, recommendation }),
    sourceDetail: file,
  }));

  const files = [...new Set(findings.flatMap((f) => f.file || []))];
  const created = await prisma.$transaction(
    async (tx) => {
      const out: Awaited<ReturnType<typeof createFinding>>[] = [];
      for (const f of ready) out.push(await createFinding(tx, { ...f, engagementId: id, userId: user.id, source: "import" }));
      const [first, last] = [out[0]!.number!, out.at(-1)!.number!].map((n) => findingRef(n));
      const from = files.length ? ` from ${files.slice(0, 5).join(", ")}${files.length > 5 ? ` and ${files.length - 5} more` : ""}` : "";
      await tx.engagementNote.create({ data: { engagementId: id, authorId: user.id, kind: "import", body: `Imported ${out.length === 1 ? `${first}` : `${out.length} findings (${first} to ${last})`}${from} as ${out.length === 1 ? "a draft" : "drafts"}.` } });
      return out;
    },
    { timeout: 60_000, maxWait: 10_000 },
  );

  for (const [i, f] of created.entries()) {
    const evidence = ready[i]!.evidence.length;
    await recordActivity(event, { actor: user, action: "created_finding", entityType: "finding", entityId: f.id, engagementId: id, findingId: f.id, systemId: f.systemId, metadata: { number: f.number, title: f.title, severity: f.severity, import: true, ...(evidence ? { evidence } : {}) } });
  }
  await recordActivity(event, { actor: user, action: "imported_findings", entityType: "engagement", entityId: id, engagementId: id, metadata: { created: created.length, files: files.length } });
  return { created: created.map((f) => ({ id: f.id, number: f.number! })) };
});
