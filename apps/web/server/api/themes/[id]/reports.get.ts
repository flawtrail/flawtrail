import { OPEN_ENGAGEMENTS } from "@flawtrail/core";
import { allOf, count, type Where } from "@flawtrail/db";

// The reports being worked on that have this theme: those that change when a
// version of it is published, and those that stay on the version they have.
// `more` counts the ones this person can't open.
export default defineEventHandler(async (event) => {
  const user = await requireThemes(event);
  const t = await getTheme(param(event));
  const being: Where<"Engagement"> = allOf(wall(user), usesTheme(t), (e) => e.status.in(OPEN_ENGAGEMENTS));
  const [mine, all, kept] = await Promise.all([
    reportsOn(t, user),
    count(db.Engagement.where(being)),
    count(db.Engagement.where(being).where((e) => e.themeVersionId.isNotNull())),
  ]);
  const stay = mine.filter((e) => e.version);
  const change = mine.filter((e) => !e.version);
  return {
    change: { items: change, more: all - kept - change.length },
    stay: { items: stay, more: kept - stay.length },
  };
});
