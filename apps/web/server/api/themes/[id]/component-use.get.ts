import { z } from "zod";
import { COMPONENT_NAME_RE } from "@flawtrail/core";

// The reports that print a component of this theme, for whoever is about to rename or remove it.
export default defineEventHandler(async (event) => {
  const user = await requireThemes(event);
  const t = await getTheme(param(event));
  const { name } = queryValid(event, z.object({ name: z.string().regex(COMPONENT_NAME_RE) }));
  return (await themeComponentUsage(user, t, [name]))[name]!;
});
