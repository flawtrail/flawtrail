import { synonymTermsSchema } from "@flawtrail/core";
import { z } from "zod";

const MAX_GROUPS = 500;

export default defineEventHandler(async (event) => {
  const user = await requirePermission(event, "library.manage");
  const { terms } = await readValid(event, z.object({ terms: synonymTermsSchema }));
  if ((await prisma.synonymGroup.count()) >= MAX_GROUPS) throw createError({ statusCode: 409, statusMessage: `You can have up to ${MAX_GROUPS} groups. Remove one first.` });
  await assertTermsFree(terms);
  const row = await prisma.synonymGroup.create({ data: { terms }, select: { id: true, terms: true } });
  await recordActivity(event, { actor: user, action: "updated_synonyms", entityType: "synonym", entityId: row.id, metadata: { added: terms } });
  return row;
});
