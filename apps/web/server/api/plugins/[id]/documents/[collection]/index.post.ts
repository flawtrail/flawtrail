import { json } from "@flawtrail/db";
import { z } from "zod";

const body = z.object({
  owner: documentOwner, title: documentTitle, copy: z.string().max(64).optional(), content: documentContent.optional(),
  preview: documentPreview.default(""),
});

export default defineEventHandler(async (event) => {
  const ctx = await documentUser(event, true);
  const { user, config } = ctx;
  const b = await readValid(event, body);
  const access = await documentAccess(ctx, b.owner, true);
  const source = b.copy ? await db.PluginDocument.where(visibleDocuments(ctx)).first({ id: b.copy }) : null;
  if (b.copy && !source) throw sayError(404, "documents.missing");
  if (source) {
    const from = await documentAccess(ctx, documentScope(source));
    if (from.customerId !== access.customerId || (from.engagementId && from.engagementId !== access.engagementId)) {
      throw sayError(403, "documents.scope");
    }
  }
  const created = await db.PluginDocument.create({
    pluginId: ctx.pluginId, collection: config.id, title: b.title, author: user.name,
    customerId: b.owner.kind === "customer" ? b.owner.id : null,
    engagementId: b.owner.kind === "engagement" ? b.owner.id : null,
    findingId: b.owner.kind === "finding" ? b.owner.id : null,
    content: json(checkDocument(ctx, source?.content ?? b.content)),
    preview: source?.preview ?? b.preview,
  });
  await documentActivity(event, ctx, access, created.id, source ? "duplicated" : "created");
  return { id: created.id };
});
