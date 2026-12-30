import { randomBytes } from "node:crypto";
import { QUESTION_MAX, inventoryQuestionPrompt, inventoryQuestionSystemPrompt, parseInventorySearch } from "@flawtrail/core";
import { languageInEnglish } from "@flawtrail/i18n";
import { z } from "zod";
import { askAssistant } from "../../utils/inventory/assistant";

const input = z.object({ question: z.string().trim().min(1).max(QUESTION_MAX) });

/** A search in our own words for a question in somebody else's. The page puts it in the search, where they see it. */
export default defineEventHandler(async (event) => {
  const user = await requirePermission(event, "ai.use");
  await requireInventory(event);
  const { question } = await readValid(event, input);
  const org = await requireAi();
  await throttle(event, `ai-inventory:${user.id}`, { limit: 30, windowMs: 10 * 60_000, lockMs: 60_000 });
  return askAssistant(event, {
    user, org,
    action: "write_inventory_search",
    about: { entityType: "inventory", entityId: null },
    system: inventoryQuestionSystemPrompt(languageInEnglish(await languageOf(event))),
    prompt: inventoryQuestionPrompt(question, randomBytes(6).toString("hex")),
    read: parseInventorySearch,
  });
});
