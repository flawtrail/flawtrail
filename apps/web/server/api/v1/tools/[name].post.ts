import { z } from "zod";
import { AgentInputError } from "../../../utils/agent-tools";
import { useTool } from "../../../utils/plugins/tools";

// Use a tool of a plugin. One that asks a person first answers 202, and
// nothing has happened yet. utils/plugins/tools.ts calls recordActivity().
export default defineEventHandler(async (event) => {
  const me = await requireApiToken(event, "read");
  const input = await readValid(event, z.record(z.string().max(40), z.json()));
  const used = await useTool(event, me, param(event, "name"), input).catch((e) => {
    throw e instanceof AgentInputError ? createError({ statusCode: 400, statusMessage: e.message }) : e;
  });
  if (!used) return notFound("That tool");
  if (used.level !== "ask") return { answer: used.answer };
  setResponseStatus(event, 202);
  return used.request;
});
