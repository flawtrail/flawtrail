import { imageType, readPackage } from "@flawtrail/plugin-kit/package";

// One picture from the README of an installed version.
export default defineEventHandler(async (event) => {
  await requirePermission(event, "plugins.manage");
  const v = await prisma.pluginVersion.findFirst({ where: { id: param(event, "version"), pluginId: param(event) }, select: { file: true, sha256: true } });
  const file = v && readPackage(v.file);
  const images = file?.hash === v?.sha256 ? file?.package.images : undefined;
  const path = getRouterParam(event, "path") ?? "";
  if (!images || !Object.hasOwn(images, path)) notFound("That picture");
  const data = Buffer.from(images[path]!, "base64");
  setResponseHeaders(event, {
    "Content-Type": imageType(data)!,
    "Content-Security-Policy": "default-src 'none'; sandbox",
    // A version's file never changes.
    "Cache-Control": "private, max-age=31536000, immutable",
  });
  return data;
});
