// What somebody can choose when they make an agent or an API key for one: the
// engagements whose team they may change, and who can own it. Those that an agent is
// on already come with the agent.
export default defineEventHandler(async (event) => {
  const me = await requirePermission(event, "agents.manage");
  const [org, engagements, people] = await Promise.all([
    orgSettings(),
    prisma.engagement.findMany({ where: planScope(me), orderBy: [{ startDate: { sort: "desc", nulls: "last" } }, { createdAt: "desc" }], take: 500, select: { id: true, code: true, title: true, aiExcluded: true, label: true, customer: { select: { name: true } } } }),
    prisma.user.findMany({ where: { kind: "human", isActive: true, customerId: null, ...(looksUp(me) ? {} : { id: me.id }) }, orderBy: { name: "asc" }, take: 500, select: ACCOUNT }),
  ]);
  return {
    engagements: engagements.map(({ aiExcluded, label, customer, ...e }) => ({ ...e, customer: customer?.name ?? null, keptFromAi: aiExcluded || org.aiBlockedLabels.includes(label) })),
    people: people.map((p) => ({ id: p.id, name: p.name, title: p.title, isActive: p.isActive, plans: mayLeadFor(p), reachesMore: reachesMore(p, me), mayFollow: mayFollow(p, me) })),
    /** Whoever can't make engagements can't make a key that does. */
    plans: can(me, "engagements.manage"),
  };
});
