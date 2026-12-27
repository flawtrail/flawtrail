import { ASK_LIMITS } from "@flawtrail/core";
import { z } from "zod";

// A question from the security team, or the answer to it. Somebody who plans
// tests can also have asked for this one, so they say which of the two it is.
const body = z.object({ from: z.enum(["team", "asker"]), text: z.string().trim().min(1, "Write something first.").max(ASK_LIMITS.message) });

export default defineEventHandler(async (event) => {
  const { user, ask, sides } = await requireAsk(event, param(event));
  const { from, text } = await readValid(event, body);
  if (from === "team" ? !sides.team : !sides.mine) deny(from === "team" ? "Only people who plan tests can ask back." : "Only the person who asked can answer.");
  await throttleKey(`ask-message:${user.id}`, { limit: 60, windowMs: 60 * 60_000, lockMs: 10 * 60_000 });
  await changeAsk(ask.id, ({ state, messages }) => {
    if (from === "asker" && state !== "question") throw createError({ statusCode: 409, statusMessage: "This was answered already. Reload the page to see it." });
    if (messages.length >= ASK_LIMITS.messages) throw createError({ statusCode: 409, statusMessage: "There are too many messages here. Talk to each other, and change the request to say what you agreed on." });
    const message = { id: crypto.randomUUID(), from, userId: user.id, text, at: new Date().toISOString() };
    return { messages: [...messages, message] as object[], ...(from === "team" ? { state: "question" } : { state: "waiting", news: "answered", revision: { increment: 1 } }) };
  });
  await recordActivity(event, { actor: user, action: from === "team" ? "asked_back" : "answered_back", ...(await askAudit(ask)) });
  return { ok: true };
});
