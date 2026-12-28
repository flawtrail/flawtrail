import { randomBytes } from "node:crypto";
import { FINDING_DRAFT_SYSTEM_PROMPT, draftParts, draftProgress, findingDraftPrompt, findingDraftRequestSchema, parseFindingDraft, type FindingDraft } from "@flawtrail/core";
import { aiErrorMessage, aiStream } from "../../../../utils/ai";
import { aiImage } from "../../../../utils/ai/image";
import { always } from "@flawtrail/db";

const MAX_MS = 4 * 60_000;

class NoDraft extends Error {}

// Draft a finding from proof and a few words on what was found. Nothing is
// saved: the tester reads the draft and creates the finding from it
// (index.post.ts). Credentials we recognise are shortened before anything
// leaves for the provider.
export default defineEventHandler(async (event) => {
  const user = await requirePermission(event, "ai.use");
  const { engagement } = await requireEngagement(event, param(event), "write");
  const org = await requireAi();
  assertAiMayRead(org, engagement);
  await throttle(event, `ai-finding:${user.id}`, { limit: 15, windowMs: 10 * 60_000, lockMs: 60_000 });
  const req = await readValid(event, findingDraftRequestSchema);
  const images = req.proof.filter((p) => p.kind === "image").map((p, i) => aiImage(p.image, `Screenshot ${i + 1}`));
  const system = req.systemId ? await db.EngagementSystem.where({ engagementId: engagement.id, systemId: req.systemId }).select("systemId").include("system", (s) => always(s.select("name"))).first() : null;
  const prompt = findingDraftPrompt(req, {
    mark: randomBytes(6).toString("hex"),
    language: engagement.language,
    // Around the tester's own material, only what the organisation allows.
    engagement: org.aiSendContext ? engagement.title : "",
    system: system?.system.name ?? null,
  });

  const started = Date.now();
  return sendEvents(
    event,
    async (send, signal) => {
      const limit = AbortSignal.any([signal, AbortSignal.timeout(MAX_MS)]);
      let draft: FindingDraft | null = null;
      let attempts = 0;
      // Now and then an answer isn't in the form we asked for; a second try nearly always is.
      while (!draft && attempts < 2) {
        attempts++;
        let answer = "";
        let status = draftProgress("");
        send("status", { text: status });
        for await (const delta of aiStream(org, { system: FINDING_DRAFT_SYSTEM_PROMPT, user: prompt, images, depth: "document", signal: limit })) {
          answer += delta;
          const now = draftProgress(answer);
          if (now !== status) send("status", { text: (status = now) });
        }
        draft = parseFindingDraft(answer, req.proof.length);
        if (!draft) console.warn(`[ai] no finding in a draft answer of ${answer.length} characters; parts: ${draftParts(answer).join(" ") || "none"}`);
      }
      // What was asked and how much, never the material itself.
      await recordActivity(event, {
        actor: user,
        action: "used_ai",
        entityType: "engagement",
        entityId: engagement.id,
        engagementId: engagement.id,
        metadata: { action: "draft_finding", provider: org.aiProvider, chars: prompt.length, images: images.length, attempts, ms: Date.now() - started },
      });
      if (!draft) throw new NoDraft("The assistant couldn't write a finding from this. Describe the problem in a sentence or two, and try again.");
      send("done", { draft });
    },
    (e) => (e instanceof NoDraft ? e.message : e instanceof Error && e.name === "TimeoutError" ? "The assistant took too long. Try again with less evidence." : aiErrorMessage(e)),
  );
});
