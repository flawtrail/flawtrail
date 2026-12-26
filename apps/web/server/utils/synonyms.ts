import { searchVariants } from "@flawtrail/core";

/** A search and its synonym variants, the search itself first. */
export async function searchTerms(q: string): Promise<string[]> {
  const groups = await prisma.synonymGroup.findMany({ select: { terms: true }, orderBy: { createdAt: "asc" } });
  return searchVariants(q, groups.map((g) => g.terms));
}

/** A term belongs to one group, or two groups would quietly mean the same. */
export async function assertTermsFree(terms: string[], exceptId?: string) {
  const clash = await prisma.synonymGroup.findFirst({ where: { terms: { hasSome: terms }, ...(exceptId ? { NOT: { id: exceptId } } : {}) }, select: { terms: true } });
  if (!clash) return;
  const term = terms.find((t) => clash.terms.includes(t));
  throw createError({ statusCode: 409, statusMessage: `"${term}" is already in the group with ${clash.terms.filter((t) => t !== term).join(", ")}.`.slice(0, 200) });
}
