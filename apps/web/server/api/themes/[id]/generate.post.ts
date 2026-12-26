import { BUILTIN_COMPONENT_NAMES } from "@flawtrail/core";
import { designRequestSchema, streamDesign } from "../../../utils/ai/designer";
import { generateTheme } from "../../../utils/ai/theme-code";

// Propose a change to a theme from a description. It works on the saved draft
// and changes nothing: the designer shows the proposal and saves it when kept.
export default defineEventHandler(async (event) => {
  const user = await requireThemes(event);
  const theme = await getTheme(param(event));
  if (theme.archived) throw createError({ statusCode: 409, statusMessage: "Restore the theme before editing it." });
  const { request, attachments } = await readValid(event, designRequestSchema);
  const custom = await prisma.componentDefinition.findMany({ select: { name: true } });
  return streamDesign(event, user, { entityType: "theme", entityId: theme.id }, attachments, (ask, onStatus) =>
    generateTheme({ ask, onStatus, request, attachments, tokens: validTokens(theme.draft), componentNames: [...BUILTIN_COMPONENT_NAMES, ...custom.map((c) => c.name)] }),
  );
});
