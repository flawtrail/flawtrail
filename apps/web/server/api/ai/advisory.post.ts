import { randomBytes } from "node:crypto";
import { ADVISORY_MAX, NARRATIVE_FIELDS, advisoryPrompt, advisorySystemPrompt, docPlainText, parseAdvisory, type DocNode } from "@flawtrail/core";
import { there } from "@flawtrail/db";
import { languageInEnglish } from "@flawtrail/i18n";
import { z } from "zod";
import { askAssistant } from "../../utils/inventory/assistant";

const input = z.union([z.strictObject({ text: z.string().trim().min(1).max(ADVISORY_MAX) }), z.strictObject({ findingId: z.string().min(1).max(64) })]);

/** Which software and versions an advisory or a finding is about. Whoever asked sees it, can correct it, and searches the inventory with it. */
export default defineEventHandler(async (event) => {
  const user = await requirePermission(event, "ai.use");
  await requireInventory(event);
  const b = await readValid(event, input);
  const a = "findingId" in b ? await requireFinding(event, b.findingId) : null;
  if (a && !a.canEdit) throw sayError(403, "inventory.ask.notYours");
  const org = await requireAi();
  if (a) assertAiMayRead(org, a.engagement.engagement);
  await throttle(event, `ai-inventory:${user.id}`, { limit: 30, windowMs: 10 * 60_000, lockMs: 60_000 });

  let text = "text" in b ? b.text : "";
  if (a) {
    // What somebody is typing right now counts too.
    await collabRooms.flush(`finding:${a.finding.id}`);
    const f = there(await db.Finding.first({ id: a.finding.id }));
    // Only what it says about the vulnerability. Affected, the steps and the evidence have the customer's addresses in them.
    text = [f.title, ...NARRATIVE_FIELDS.filter((n) => n.key !== "steps").map((n) => docPlainText(f[n.key] as DocNode | null))].filter((t) => t.trim()).join("\n\n");
  }
  return askAssistant(event, {
    user, org,
    action: "read_advisory",
    about: a ? { entityType: "finding", entityId: a.finding.id, findingId: a.finding.id, engagementId: a.engagement.engagement.id } : { entityType: "inventory", entityId: null },
    system: advisorySystemPrompt(languageInEnglish(await languageOf(event))),
    prompt: advisoryPrompt(text, randomBytes(6).toString("hex")),
    read: (answer) => parseAdvisory(answer, text),
  });
});
