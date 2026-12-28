import { COMMON_SYNONYMS } from "@flawtrail/core";
import { addAll } from "@flawtrail/db";

// Add the usual security abbreviations, leaving out any group that shares a
// term with one that is already there.
export default defineEventHandler(async (event) => {
  const user = await requirePermission(event, "library.manage");
  const taken = new Set((await db.SynonymGroup.select("terms").all()).flatMap((g) => g.terms));
  const missing = COMMON_SYNONYMS.filter((g) => !g.some((t) => taken.has(t)));
  if (missing.length) {
    await addAll(db, "SynonymGroup", missing.map((terms) => ({ terms })));
    await recordActivity(event, { actor: user, action: "updated_synonyms", entityType: "synonym", metadata: { addedGroups: missing.length } });
  }
  return { added: missing.length };
});
