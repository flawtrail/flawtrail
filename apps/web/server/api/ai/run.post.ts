import { AI_ACTIONS, aiRequestSchema, aiSystemPrompt, aiUserPrompt, docPlainText, tidyAiOutput, type DocNode } from "@flawtrail/core";
import { aiErrorMessage, aiStream } from "../../utils/ai";

// Run one writing action and stream the proposal back as server-sent events.
// The model only proposes: the editor shows the result as a diff and the
// tester accepts or discards it. Privacy rules are checked here, not in the
// browser: engagements kept away from AI, blocked classifications, and
// whether surrounding text may be sent at all.

export default defineEventHandler(async (event) => {
  const user = await requirePermission(event, "ai.use");
  const req = await readValid(event, aiRequestSchema);
  const org = await requireAi();

  const action = AI_ACTIONS[req.action];
  let engagement: { id: string; label: string; aiExcluded: boolean };
  let findingId: string | null = null;
  let text = req.text;
  if (req.target.kind === "finding") {
    const a = await requireFinding(event, req.target.id);
    if (!a.canEdit) deny("Only the engagement's testers can use the assistant here.");
    engagement = a.engagement.engagement;
    findingId = a.finding.id;
    if (action.scope === "finding") {
      await collabRooms.flush(`finding:${a.finding.id}`);
      const f = await prisma.finding.findUniqueOrThrow({ where: { id: a.finding.id } });
      text = [`Title: ${f.title}`, `Severity: ${f.severity}${f.cvssScore != null ? ` (CVSS ${f.cvssScore})` : ""}`, f.cwe ? `CWE-${f.cwe}` : "", f.affected.length ? `Affected: ${f.affected.slice(0, 20).join(", ")}` : "", "", docPlainText(f.description as DocNode | null), "", docPlainText(f.steps as DocNode | null)]
        .filter((x, i, all) => x || all[i - 1])
        .join("\n")
        .slice(0, 40_000);
    }
  } else {
    const a = await requireEngagement(event, req.target.id, "write");
    engagement = a.engagement;
    if (action.scope === "report") {
      // Summaries work from the findings as they stand, not from what the browser sends.
      const r = await liveReport(a.engagement.id, { drafts: true });
      text = [
        `Engagement: ${r.data.engagement.title} (${r.data.engagement.type})`,
        `Systems: ${r.data.systems.map((s) => s.name).join(", ")}`,
        "",
        ...r.data.findings.map((f) => `- ${f.ref} [${f.severity}] ${f.title}${f.system ? ` (${f.system})` : ""}: ${docPlainText(f.description).slice(0, 600)}`),
      ]
        .join("\n")
        .slice(0, 40_000);
      if (!r.data.findings.length) throw createError({ statusCode: 409, statusMessage: "There are no findings to summarise yet." });
    }
  }
  if ((action.scope === "finding" && req.target.kind !== "finding") || (action.scope === "report" && req.target.kind !== "report")) throw createError({ statusCode: 400, statusMessage: "That action doesn't apply here." });
  assertAiMayRead(org, engagement);
  await throttle(event, `ai:${user.id}`, { limit: 30, windowMs: 60_000, lockMs: 60_000 });
  if (!text.trim()) throw createError({ statusCode: 400, statusMessage: action.scope === "selection" ? "Select some text first." : "Write a description first." });
  const prompt = { ...req, text, context: org.aiSendContext ? req.context : "" };

  const started = Date.now();
  return sendEvents(
    event,
    async (send, signal) => {
      let out = "";
      for await (const delta of aiStream(org, { system: aiSystemPrompt(org.orgName), user: aiUserPrompt(prompt), depth: action.scope === "selection" ? "passage" : "document", signal })) {
        out += delta;
        send("delta", { text: delta });
      }
      send("done", { text: tidyAiOutput(out) });
      await recordActivity(event, {
        actor: user,
        action: "used_ai",
        entityType: findingId ? "finding" : "engagement",
        entityId: findingId ?? engagement.id,
        engagementId: engagement.id,
        findingId,
        // What was asked and how much, never the text itself.
        metadata: { action: req.action, provider: org.aiProvider, chars: text.length, ms: Date.now() - started },
      });
    },
    aiErrorMessage,
  );
});
