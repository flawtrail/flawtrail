import { randomBytes } from "node:crypto";
import { NARRATIVE_FIELDS, cvssVersionOf, docPlainText, findingFactsPrompt, findingFactsSystemPrompt, parseFindingFacts, type DocNode, type SuggestedFacts } from "@flawtrail/core";
import { z } from "zod";
import { aiErrorMessage, aiStream } from "../../utils/ai";
import { and, there } from "@flawtrail/db";

const MAX_MS = 2 * 60_000;
const input = z.object({ findingId: z.string().min(1).max(64) });

class NoFacts extends Error {}

// Suggest the facts of a finding from what it says. Nothing is saved: the
// tester picks, and what they pick goes the same way as facts they set
// themselves (findings/[id]/index.patch.ts).
export default defineEventHandler(async (event) => {
  const user = await requirePermission(event, "ai.use");
  const { findingId } = await readValid(event, input);
  const a = await requireFinding(event, findingId);
  if (!a.canEdit) deny("Only the engagement's testers can use the assistant here.");
  const engagement = a.engagement.engagement;
  const org = await requireAi();
  assertAiMayRead(org, engagement);
  await throttle(event, `ai-facts:${user.id}`, { limit: 30, windowMs: 10 * 60_000, lockMs: 60_000 });

  // What somebody is typing right now counts too.
  await collabRooms.flush(`finding:${findingId}`);
  const f = there(await db.Finding.where({ id: findingId })
    // Internal evidence stays with the team, and a retest shows how it is after the fix.
    .include("evidence", (e) => e.where({ internal: false, retestId: null }).orderBy([(ev) => ev.order.asc(), (ev) => ev.createdAt.asc()]).select("caption", "request", "response", "body"))
    .first());
  // Around the finding itself, only what the organisation allows.
  const others = org.aiSendContext ? await db.Finding.where((f) => and(f.engagementId.eq(engagement.id), f.id.neq(findingId))).select("tags").all() : [];
  // Without a score, the version the calculator starts with.
  const cvss = cvssVersionOf(f.cvssVector) ?? "4.0";
  const prompt = findingFactsPrompt(
    {
      title: f.title,
      texts: NARRATIVE_FIELDS.map((n) => ({ label: n.label, text: docPlainText(f[n.key] as DocNode | null) })),
      evidence: f.evidence,
      affected: f.affected,
      tags: f.tags,
      usedTags: [...new Set(others.flatMap((o) => o.tags))],
    },
    randomBytes(6).toString("hex"),
  );

  const started = Date.now();
  return sendEvents(
    event,
    async (send, signal) => {
      const limit = AbortSignal.any([signal, AbortSignal.timeout(MAX_MS)]);
      let facts: SuggestedFacts | null = null;
      let attempts = 0;
      // Now and then an answer isn't in the form we asked for; a second try nearly always is.
      while (!facts && attempts < 2) {
        attempts++;
        let answer = "";
        for await (const delta of aiStream(org, { system: findingFactsSystemPrompt(cvss), user: prompt, depth: "document", signal: limit })) answer += delta;
        facts = parseFindingFacts(answer, { cvss, prompt });
      }
      await recordActivity(event, {
        actor: user,
        action: "used_ai",
        entityType: "finding",
        entityId: findingId,
        engagementId: engagement.id,
        findingId,
        // What was asked and how much, never the text itself.
        metadata: { action: "suggest_facts", provider: org.aiProvider, chars: prompt.length, attempts, ms: Date.now() - started },
      });
      if (!facts) throw new NoFacts("The assistant's answer couldn't be used. Try again.");
      send("done", { facts });
    },
    (e) => (e instanceof NoFacts ? e.message : e instanceof Error && e.name === "TimeoutError" ? "The assistant took too long. Try again." : aiErrorMessage(e)),
  );
});
