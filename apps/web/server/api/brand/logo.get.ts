// Public: the organisation's logo, tab icon and sign-in picture, and nothing else
// that was uploaded. `v` is its id, so a new one gets a new address.
export default defineEventHandler(async (event) => {
  const { v } = getQuery(event);
  const o = await prisma.orgSettings.findUnique({ where: { id: "org" }, select: { logoId: true, logoDarkId: true, tabIconId: true, signInImageId: true } });
  if (typeof v !== "string" || !v || !o || !Object.values(o).includes(v)) notFound("That logo");
  const asset = await prisma.asset.findUnique({ where: { id: v } });
  if (!asset) notFound("That logo");
  const buf = await readAsset(asset.path).catch(() => notFound("That logo"));
  setResponseHeaders(event, {
    "Content-Type": asset.mime,
    "Content-Length": String(buf.length),
    "Cache-Control": "public, max-age=31536000, immutable",
    // An SVG opened directly must not run script.
    "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:; sandbox",
  });
  return buf;
});
