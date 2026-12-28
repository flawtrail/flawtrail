// Public: how the organisation made Flawtrail look, which the sign-in page shows too.
export default defineEventHandler(async () => {
  const o = await db.OrgSettings.where({ id: "org" })
    .select("orgName", "appTitle", "accentColor", "tone", "menuStyle", "corners", "typeface", "colorMode", "logoId", "logoDarkId", "tabIconId", "signInImageId", "signInText")
    .first();
  return {
    name: o?.orgName ?? "",
    title: o?.appTitle ?? "",
    accent: o?.accentColor ?? "",
    tone: o?.tone ?? "",
    menu: o?.menuStyle ?? "",
    corners: o?.corners ?? "",
    typeface: o?.typeface ?? "",
    colorMode: o?.colorMode ?? "",
    logo: o?.logoId ?? null,
    logoDark: o?.logoDarkId ?? null,
    icon: o?.tabIconId ?? null,
    signInImage: o?.signInImageId ?? null,
    signInText: o?.signInText ?? "",
  };
});
