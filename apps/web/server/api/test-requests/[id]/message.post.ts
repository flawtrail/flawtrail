import { ASK_LIMITS } from "@flawtrail/core";
import { json } from "@flawtrail/db";
import { z } from "zod";

// A question from the security team, or the answer to it. Somebody who plans
// tests can also have asked for this one, so they say which of the two it is.
const body = z.object({ from: z.enum(["team", "asker"]), text: z.string().trim().min(1, "Enter a message first.").max(ASK_LIMITS.message) });

export default defineEventHandler(async (event) => {
  const { user, ask, sides } = await requireAsk(event, param(event));
  const { from, text } = await readValid(event, body);
  if (from === "team" ? !sides.team : !sides.mine) deny(from === "team" ? "Only people who plan tests can ask questions." : "Only the person who sent the request can answer.");
  await throttleKey(`ask-message:${user.id}`, { limit: 60, windowMs: 60 * 60_000, lockMs: 10 * 60_000 });
  await changeAsk(ask.id, ({ state, messages, revision }) => {
    if (from === "asker" && state !== "question") throw createError({ statusCode: 409, statusMessage: "This question is already answered. Reload the page." });
    if (messages.length >= ASK_LIMITS.messages) throw createError({ statusCode: 409, statusMessage: "This request has reached the message limit. Contact each other directly, and update the request with what you agree on." });
    const message = { id: crypto.randomUUID(), from, userId: user.id, text, at: new Date().toISOString() };
    return { messages: json([...messages, message]), ...(from === "team" ? { state: "question" } : { state: "waiting", news: "answered", revision: revision + 1 }) };
  });
  await recordActivity(event, { actor: user, action: from === "team" ? "asked_back" : "answered_back", ...(await askAudit(ask)) });
  return { ok: true };
});
