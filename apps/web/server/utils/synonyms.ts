import { searchVariants } from "@flawtrail/core";
import { and, everything, hasSome } from "@flawtrail/db";

/** A search and its synonym variants, the search itself first. */
export async function searchTerms(q: string): Promise<string[]> {
  const groups = await db.SynonymGroup.orderBy((s) => s.createdAt.asc()).select("terms").all();
  return searchVariants(q, groups.map((g) => g.terms));
}

/** A term belongs to one group, or two groups would quietly mean the same. */
export async function assertTermsFree(terms: string[], exceptId?: string) {
  const clash = await db.SynonymGroup.where((s) => and(hasSome(s.terms, terms), exceptId ? s.id.neq(exceptId) : everything())).select("terms").first();
  if (!clash) return;
  const term = terms.find((t) => clash.terms.includes(t));
  throw createError({ statusCode: 409, statusMessage: `"${term}" is already in the group with ${clash.terms.filter((t) => t !== term).join(", ")}.`.slice(0, 200) });
}
