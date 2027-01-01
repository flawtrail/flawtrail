import { z } from "zod";
import { json } from "@flawtrail/db";

const edit = z.object({
  revision: z.int().positive(), title: boardTitle, scene: boardScene,
  preview: boardPreview, checkpoint: z.boolean().default(false),
});

export default defineEventHandler(async (event) => {
  const { user, row, access } = await openBoard(event, true);
  const b = await readValid(event, edit);
  if (row.revision !== b.revision) throw boardConflict();
  const revision = b.revision + 1;
  const saved = await db.transaction(async (tx) => {
    const prior = await tx.PluginDocumentRevision.where({ documentId: row.id }).orderBy((v) => v.revision.desc()).select("createdAt").first();
    const checkpoint = b.checkpoint || !prior || Date.now() - prior.createdAt.getTime() >= 5 * 60000;
    const before = checkpoint && await tx.PluginDocument.select("content").first({ id: row.id });
    const n = await tx.PluginDocument.where({ id: row.id, revision: b.revision }).updateAndCount({
      revision, content: json(b.scene), title: b.title, preview: b.preview, author: user.name,
    });
    if (!n) throw boardConflict();
    if (before) {
      await tx.PluginDocumentRevision.create({ documentId: row.id, revision: row.revision, title: row.title, content: before.content, author: row.author });
      // Bound automatic history independently of how often the client saves.
      const oldest = await tx.PluginDocumentRevision.where({ documentId: row.id }).orderBy((v) => v.revision.desc()).offset(29).select("revision").first();
      if (oldest) await tx.PluginDocumentRevision.where({ documentId: row.id }).where((v) => v.revision.lt(oldest.revision)).deleteAndCount();
    }
    return !!before;
  });
  if (saved || row.title !== b.title) await boardActivity(event, user, access, row.id, "edited");
  return { revision, author: user.name };
});
