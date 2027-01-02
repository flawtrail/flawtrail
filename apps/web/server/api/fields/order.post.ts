import { and } from "@flawtrail/db";
import { z } from "zod";

const body = z.object({ ids: z.array(z.string()).max(200) });

export default defineEventHandler(async (event) => {
  const user = await requirePermission(event, "fields.manage");
  const { ids } = await readValid(event, body);
  await db.transaction(async (tx) => {
    for (const [i, id] of ids.entries()) await tx.FieldDefinition.where((f) => and(f.id.eq(id), f.entity.in([...FIELD_ENTITIES]))).updateAndCount({ order: i + 1 });
  });
  await recordActivity(event, { actor: user.id, action: "updated_field", entityType: "field", metadata: { reordered: ids.length } });
  return { ok: true };
});
