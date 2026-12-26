// Public: how the organisation made Flawtrail look, which the sign-in page shows too.
export default defineEventHandler(async () => {
  const o = await prisma.orgSettings.findUnique({
    where: { id: "org" },
    select: { orgName: true, appTitle: true, accentColor: true, tone: true, menuStyle: true, corners: true, typeface: true, colorMode: true, logoId: true, logoDarkId: true, tabIconId: true, signInImageId: true, signInText: true },
  });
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
