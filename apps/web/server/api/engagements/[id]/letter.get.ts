import { letterTokens } from "@flawtrail/core";

// What the customer letter is made from, for its preview: the browser puts it
// together with the choices as somebody makes them.
export default defineEventHandler(async (event) => {
  const { letter } = await requireLetter(event, param(event));
  const { tokens } = await themeTokensFor(letter.themeId);
  return { source: letter.source, choices: letter.choices, tokens: letterTokens(tokens) };
});
