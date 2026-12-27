// Every theme with its publishing state. Anyone signed in can list them (the
// engagement settings show them); editing needs themes.manage.
export default defineEventHandler(async (event) => {
  const user = await requireUser(event);
  const archived = getQuery(event).archived === "1";
  const themes = await prisma.theme.findMany({ where: { AND: [themeScope(user), { archived }] }, orderBy: [{ isDefault: "desc" }, { name: "asc" }], select: { id: true } });
  const all = await knownThemes();
  return Promise.all(themes.map((t) => themeSummary(t.id, user, all)));
});
