import { synonymTermsSchema } from "@flawtrail/core";
import { z } from "zod";

export default defineEventHandler(async (event) => {
  const user = await requirePermission(event, "library.manage");
  const id = param(event);
  const { terms } = await readValid(event, z.object({ terms: synonymTermsSchema }));
  const old = await prisma.synonymGroup.findUnique({ where: { id } });
  if (!old) notFound("That group");
  await assertTermsFree(terms, id);
  const row = await prisma.synonymGroup.update({ where: { id }, data: { terms }, select: { id: true, terms: true } });
  await recordActivity(event, { actor: user, action: "updated_synonyms", entityType: "synonym", entityId: id, metadata: { from: old.terms, to: terms } });
  return row;
});
