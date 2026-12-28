import { PROOF_MAX } from "@flawtrail/core";
import { z } from "zod";
import { addAll, there } from "@flawtrail/db";

/** The tester's verdict on a fix, with the proof for it. */
export const retestResultSchema = z
  .object({ result: z.enum(["passed", "failed"]), note: z.string().trim().max(4000).default(""), evidence: z.array(evidenceSchema).max(PROOF_MAX).default([]) })
  .refine((b) => b.result === "passed" || !!b.note, { message: "Describe what still fails, so the owner knows what to fix.", path: ["note"] });

/**
 * Save the verdict, its proof and what it means for the finding, all or
 * nothing. Answers the request `pendingId`, or stands on its own.
 */
export async function recordRetest(o: { finding: { id: string; engagementId: string }; pendingId: string | null; testerId: string } & z.infer<typeof retestResultSchema>): Promise<string> {
  await assertEvidence(o.testerId, o.evidence);
  const now = new Date();
  const findingId = o.finding.id;
  const verdict = { result: o.result, resultNote: o.note, testerId: o.testerId, performedAt: now };
  return db.transaction(async (tx) => {
    let id = o.pendingId;
    if (id) {
      // Only one verdict per request, also when two testers save at once.
      const count = await tx.Retest.where({ id, result: "pending" }).updateAndCount(verdict);
      if (!count) throw createError({ statusCode: 409, statusMessage: "This retest already has a result." });
    } else {
      id = (await tx.Retest.create({ findingId, engagementId: o.finding.engagementId, requestedById: o.testerId, ...verdict })).id;
    }
    if (o.evidence.length) {
      const { last } = await tx.Evidence.where({ findingId }).aggregate((all) => ({ last: all.max("order") }));
      const from = (last ?? 0) + 1;
      await addAll(tx, "Evidence", o.evidence.map((e, i) => ({ ...e, assetId: e.assetId ?? null, findingId, retestId: id, order: from + i, createdById: o.testerId })));
    }
    there(await tx.Finding.where({ id: findingId }).updateFirst(retestOutcome(o.result, now)));
    return id;
  });
}
