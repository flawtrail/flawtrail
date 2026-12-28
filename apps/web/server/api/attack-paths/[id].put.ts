import { z } from "zod";
import { addAll } from "@flawtrail/db";

const body = attackPathInput.and(z.object({ /** As the editor got it: refused when somebody saved it meanwhile. */ known: z.iso.datetime() }));

export default defineEventHandler(async (event) => {
  const id = param(event);
  const { path, user } = await requireAttackPath(event, id);
  const { steps, known, ...change } = await readValid(event, body);
  const rows = await stepRows(path.engagementId, steps);
  await db.transaction(async (tx) => {
    const count = await tx.AttackPath.where({ id, updatedAt: new Date(known) }).updateAndCount(change);
    if (!count) throw createError({ statusCode: 409, statusMessage: "Somebody else has changed this path. Copy your changes, then reload the page." });
    await tx.AttackStep.where({ pathId: id }).deleteAndCount();
    await addAll(tx, "AttackStep", rows.map((s) => ({ ...s, pathId: id })));
  });
  await recordActivity(event, { actor: user, action: "changed_attack_paths", entityType: "engagement", entityId: path.engagementId, engagementId: path.engagementId, metadata: { edited: change.title, steps: rows.length } });
  return { ok: true };
});
