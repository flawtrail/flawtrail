import { json } from "@flawtrail/db";
import { z } from "zod";

const body = z.object({
  owner: boardOwner, title: boardTitle, copy: z.string().max(64).optional(), scene: boardScene.optional(),
  preview: boardPreview.default(""),
});

export default defineEventHandler(async (event) => {
  const { user } = await boardUser(event);
  const b = await readValid(event, body);
  const access = await boardAccess(user, b.owner, true);
  const source = b.copy ? await db.PluginDocument.where(visibleBoards(user)).first({ id: b.copy }) : null;
  if (b.copy && !source) throw sayError(404, "boards.missing");
  if (source) {
    const from = await boardAccess(user, boardScope(source));
    if (from.customerId !== access.customerId || (from.engagementId && from.engagementId !== access.engagementId)) {
      throw sayError(403, "boards.scope");
    }
  }
  const created = await db.PluginDocument.create({
    pluginId: BOARD_PLUGIN, title: b.title, author: user.name,
    customerId: b.owner.kind === "customer" ? b.owner.id : null,
    engagementId: b.owner.kind === "engagement" ? b.owner.id : null,
    findingId: b.owner.kind === "finding" ? b.owner.id : null,
    content: source?.content ?? json(b.scene ?? { elements: [], files: {}, background: "#ffffff" }),
    preview: source?.preview ?? b.preview,
  });
  await boardActivity(event, user, access, created.id, source ? "duplicated" : "created");
  return { id: created.id };
});
