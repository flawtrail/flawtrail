export default defineEventHandler(async (event) => {
  const { user, manifest, access: { customerId, engagementId } } = await openDocument(event);
  const [systems, findings, assets] = await Promise.all([
    manifest.permissions.includes("read:document-links") ? db.System.where(systemScope(user)).where((s) => engagementId ? s.engagements.some({ engagementId }) : s.customerId.eq(customerId!))
      .select("id", "name").orderBy((s) => s.name.asc()).all() : [],
    engagementId && manifest.permissions.includes("read:findings") && manifest.permissions.includes("read:drafts") ? db.Finding.where({ engagementId }).select("id", "title").orderBy((f) => f.title.asc()).all() : [],
    engagementId && manifest.permissions.includes("read:document-links") ? db.Asset.where({ engagementId, kind: "image" }).select("id", "originalName").all() : [],
  ]);
  return [
    ...systems.map((s) => ({ type: "System", name: s.name, path: "/systems/" + s.id })),
    ...findings.map((f) => ({ type: "Finding", name: f.title, path: "/findings/" + f.id })),
    ...assets.map((a) => ({ type: "Asset", name: a.originalName || "Image", path: "/api/assets/" + a.id })),
  ];
});
