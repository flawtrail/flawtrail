import { parseThemeTokens } from "@flawtrail/core";

// The draft from before what agents did to it, to compare with.
export default defineEventHandler(async (event) => {
  await requireThemes(event);
  const t = await getTheme(param(event));
  const before = draftBeforeAgents(t);
  if (!before) throw sayError(404, "theme.nothingToUndo");
  return { before: parseThemeTokens(before) };
});
