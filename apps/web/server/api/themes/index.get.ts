import { yesFirst } from "@flawtrail/db";

// Every theme with its publishing state. Anyone signed in can list them (the
// engagement settings show them); editing needs themes.manage.
export default defineEventHandler(async (event) => {
  const user = await requireUser(event);
  const archived = getQuery(event).archived === "1";
  const themes = await db.Theme.where(themeScope(user)).where({ archived }).orderBy([yesFirst((t) => t.isDefault), (t) => t.name.asc()]).select("id").all();
  const all = await knownThemes();
  return Promise.all(themes.map((t) => themeSummary(t.id, user, all)));
});
