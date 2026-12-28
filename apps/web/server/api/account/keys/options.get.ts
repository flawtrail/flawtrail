// What I can choose for an API key of my own, and what confirms that it's me.
export default defineEventHandler(async (event) => {
  const me = await requireUser(event);
  const rules = await connectionRules();
  if (!mayHaveKeys(me, rules)) throw sayError(403, "token.youMayNot");
  const engagements = await prisma.engagement.findMany({ where: writeScope(me), orderBy: [{ startDate: { sort: "desc", nulls: "last" } }, { createdAt: "desc" }], take: 500, select: { id: true, code: true, title: true, aiExcluded: true, label: true, customer: { select: { name: true } } } });
  return {
    needs: await askedFor(event, me),
    rights: ownRights(me),
    engagements: engagements.map(({ aiExcluded, label, customer, ...e }) => ({ ...e, customer: customer?.name ?? null, keptFromAi: aiExcluded || rules.aiBlockedLabels.includes(label) })),
  };
});
