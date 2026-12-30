// What I can choose for an API key of my own, and what confirms that it's me.
export default defineEventHandler(async (event) => {
  const me = await requireUser(event);
  const rules = await connectionRules();
  if (!mayHaveKeys(me, rules)) throw sayError(403, "token.youMayNot");
  const engagements = await db.Engagement.where(writeScope(me)).orderBy([(e) => e.startDate.desc({ nulls: "last" }), (e) => e.createdAt.desc()]).limit(500).select("id", "code", "title", "aiExcluded", "label").include("customer", (c) => c.select("name")).all();
  return {
    needs: await askedFor(event, me),
    rights: ownRights(me),
    inventories: await inventoryChoices(me),
    engagements: engagements.map(({ aiExcluded, label, customer, ...e }) => ({ ...e, customer: customer?.name ?? null, keptFromAi: aiExcluded || rules.aiBlockedLabels.includes(label) })),
  };
});
