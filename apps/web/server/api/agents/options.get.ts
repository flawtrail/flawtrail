import { and, everything } from "@flawtrail/db";

// What somebody can choose when they make an agent or an API key for one: the
// engagements whose team they may change, and who can own it. Those that an agent is
// on already come with the agent.
export default defineEventHandler(async (event) => {
  const me = await requirePermission(event, "agents.manage");
  const [org, engagements, people] = await Promise.all([
    orgSettings(),
    db.Engagement.where(planScope(me)).orderBy([(e) => e.startDate.desc({ nulls: "last" }), (e) => e.createdAt.desc()]).limit(500).select("id", "code", "title", "aiExcluded", "label").include("customer", (c) => c.select("name")).all(),
    db.User.where((u) => and(u.kind.eq("human"), u.isActive.eq(true), u.customerId.isNull(), (looksUp(me) ? everything() : u.id.eq(me.id)))).orderBy((u) => u.name.asc()).limit(500).with(ACCOUNT).all(),
  ]);
  return {
    engagements: engagements.map(({ aiExcluded, label, customer, ...e }) => ({ ...e, customer: customer?.name ?? null, keptFromAi: aiExcluded || org.aiBlockedLabels.includes(label) })),
    people: people.map((p) => ({ id: p.id, name: p.name, title: p.title, isActive: p.isActive, plans: mayLeadFor(p), reachesMore: reachesMore(p, me), mayFollow: mayFollow(p, me), consultant: !!p.vendorId })),
    /** Whoever can't make engagements can't make a key that does. */
    plans: can(me, "engagements.manage"),
    /** Nor can whoever can't manage report themes make one that edits them. */
    designs: mayGiveThemes(me),
    /** What they can let a key do in the asset inventory, and whose that can be. */
    inventories: await inventoryChoices(me),
  };
});
