import { synonymTermsSchema } from "@flawtrail/core";
import { z } from "zod";
import { there } from "@flawtrail/db";

export default defineEventHandler(async (event) => {
  const user = await requirePermission(event, "library.manage");
  const id = param(event);
  const { terms } = await readValid(event, z.object({ terms: synonymTermsSchema }));
  const old = await db.SynonymGroup.first({ id });
  if (!old) notFound("That group");
  await assertTermsFree(terms, id);
  const row = there(await db.SynonymGroup.where({ id }).select("id", "terms").updateFirst({ terms }));
  await recordActivity(event, { actor: user, action: "updated_synonyms", entityType: "synonym", entityId: id, metadata: { from: old.terms, to: terms } });
  return row;
});
