// Upload an image, logo, font or finding evidence (multipart: file, kind,
// and engagement for images pasted into a finding or report section: those
// load only for people who can open that engagement).
export default defineEventHandler(async (event) => {
  const user = await requireUser(event);
  // Enough for the screenshots of a folder of findings.
  await throttle(event, `upload:${user.id}`, { limit: 300, windowMs: 60_000, lockMs: 60_000 });
  const parts = await readMultipartFormData(event);
  const file = parts?.find((p) => p.name === "file" && p.data?.length);
  const kind = (parts?.find((p) => p.name === "kind")?.data.toString() ?? "image") as "image" | "font" | "logo" | "evidence";
  if (!file) throw createError({ statusCode: 400, statusMessage: "Choose a file to upload." });
  if (!["image", "font", "logo", "evidence"].includes(kind)) throw createError({ statusCode: 400, statusMessage: "Unknown upload type." });
  if (kind === "evidence" && !mayReport(user) && !can(user, "retests.perform")) throw createError({ statusCode: 403, statusMessage: "Only testers can upload evidence." });
  if (kind === "font" && !can(user, "themes.manage")) throw createError({ statusCode: 403, statusMessage: "Only theme designers can upload fonts." });
  if (kind === "logo" && !can(user, "themes.manage") && !can(user, "settings.manage")) throw createError({ statusCode: 403, statusMessage: "Only theme designers and administrators can upload logos." });
  const engagementId = parts?.find((p) => p.name === "engagement")?.data.toString().trim() || null;
  if (engagementId) {
    if (kind !== "image") throw createError({ statusCode: 400, statusMessage: "Only images belong to an engagement." });
    await requireEngagement(event, engagementId, "write");
  }
  const asset = await storeAsset(file.data, { kind, originalName: file.filename, userId: user.id, engagementId });
  await recordActivity(event, { actor: user, action: "uploaded_asset", entityType: "asset", entityId: asset.id, engagementId, metadata: { kind, size: asset.size } });
  return { id: asset.id, url: `/api/assets/${asset.id}`, mime: asset.mime, width: asset.width, height: asset.height, name: asset.originalName };
});
