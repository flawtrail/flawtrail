import { z } from "zod";

const body = attackPathInput.and(z.object({ /** As the editor got it: refused when somebody saved it meanwhile. */ known: z.iso.datetime() }));

export default defineEventHandler(async (event) => {
  const id = param(event);
  const { path, user } = await requireAttackPath(event, id);
  const { steps, known, ...change } = await readValid(event, body);
  const rows = await stepRows(path.engagementId, steps);
  await prisma.$transaction(async (tx) => {
    const { count } = await tx.attackPath.updateMany({ where: { id, updatedAt: new Date(known) }, data: change });
    if (!count) throw createError({ statusCode: 409, statusMessage: "Somebody else changed this path meanwhile. Copy what you need, then reload the page." });
    await tx.attackStep.deleteMany({ where: { pathId: id } });
    await tx.attackStep.createMany({ data: rows.map((s) => ({ ...s, pathId: id })) });
  });
  await recordActivity(event, { actor: user, action: "changed_attack_paths", entityType: "engagement", entityId: path.engagementId, engagementId: path.engagementId, metadata: { edited: change.title, steps: rows.length } });
  return { ok: true };
});
