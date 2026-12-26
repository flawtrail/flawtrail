import { joinAway } from "@flawtrail/core";

// Who somebody is and how to reach them, for the card behind their name. An
// agent can't be reached: whoever answers for it can.
export default defineEventHandler(async (event) => {
  const user = await requireUser(event);
  const p = await prisma.user.findFirst({
    where: { AND: [{ id: param(event) }, await contactScope(user)] },
    select: {
      id: true, name: true, kind: true, title: true, email: true, phone: true, description: true, isActive: true,
      vendor: { select: { name: true } },
      customer: { select: { name: true } },
      owner: { select: { id: true, name: true, email: true, phone: true, isActive: true } },
      groups: { where: { group: await groupScope(user) }, orderBy: { group: { name: "asc" } }, select: { group: { select: { id: true, name: true } } } },
    },
  });
  if (!p) notFound("That person");
  const systems = await prisma.system.findMany({ where: { AND: [{ archived: false }, systemScope(user), lookedAfterBy(p.id)] }, orderBy: { name: "asc" }, select: { id: true, key: true, name: true } });
  const reach = (x: { email: string; phone: string; isActive: boolean }) => (x.isActive ? { email: x.email, phone: x.phone } : null);
  const today = new Date().toISOString().slice(0, 10);
  // When people are away is for whoever plans (utils/away.ts).
  const away = p.isActive ? joinAway(await awayOf({ AND: [{ id: p.id, customerId: null }, peopleScope(user)] })).find((a) => a.start <= today && a.end >= today) : undefined;
  return {
    id: p.id,
    name: p.name,
    kind: p.kind,
    title: p.title,
    active: p.isActive,
    /** The consultancy or the customer they work for; null for a colleague. */
    worksAt: p.vendor?.name ?? p.customer?.name ?? null,
    about: p.kind === "agent" ? p.description : "",
    reach: p.kind === "human" ? reach(p) : null,
    answersFor: p.kind === "agent" && p.owner ? { id: p.owner.id, name: p.owner.name, reach: reach(p.owner) } : null,
    awayUntil: away?.end ?? null,
    systems,
    groups: p.groups.map((m) => m.group),
  };
});
