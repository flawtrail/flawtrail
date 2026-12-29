import { z } from "zod";

// The places in a report that use a component it doesn't have: as it is now, or with
// `theme` ("default" for the default theme). For the settings and for whoever delivers it.
const query = z.object({ theme: z.string().max(64).optional(), ready: z.enum(["1", "0"]).optional() });

export default defineEventHandler(async (event) => {
  const id = param(event);
  const { user } = await requireEngagement(event, id, "full");
  const { theme, ready } = queryValid(event, query);
  const themeId = theme === "default" ? null : theme;
  if (themeId && !(await db.Theme.where({ id: themeId }).where(themesToChoose(user)).select("id").first())) throw sayError(404, "missing.theme");
  return { items: await missingInReport(id, { theme: themeId === undefined ? undefined : { themeId }, ready: ready === "1" }) };
});
