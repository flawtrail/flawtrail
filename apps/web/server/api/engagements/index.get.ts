import { ENGAGEMENT_LIST_ORDER, ENGAGEMENT_STATUSES, OPEN_ENGAGEMENTS } from "@flawtrail/core";
import { allOf, type CollectionRowOf, contains, or, type Where } from "@flawtrail/db";
import { z } from "zod";

// Engagements this person can open. The team sees everything it is part of;
// owners see delivered engagements that touched their systems.
const query = z.object({
  status: z.string().max(200).optional(),
  q: z.string().trim().max(200).optional(),
  mine: z.enum(["1", "0"]).optional(),
  type: z.string().max(40).optional(),
  system: z.string().max(64).optional(),
  customer: customerFilter,
  /** Only open ones this person can write findings in, or put reports from the inbox in. */
  for: z.enum(["writing", "sorting"]).optional(),
  /** In the order of a list with a heading for each status, instead of the last changed first. */
  by: z.enum(["status"]).optional(),
  take: z.coerce.number().int().min(1).max(1000).default(500),
});

export default defineEventHandler(async (event) => {
  const user = await requireUser(event);
  const q = queryValid(event, query);
  const statuses = q.status === "open" ? OPEN_ENGAGEMENTS : q.status ? q.status.split(",").filter((s) => (ENGAGEMENT_STATUSES as readonly string[]).includes(s)) : null;
  const rules: Where<"Engagement">[] = [await engagementScope(user)];
  if (statuses?.length) rules.push((e) => e.status.in(statuses));
  if (q.for) rules.push(q.for === "writing" ? writeScope(user) : await sortScope(user));
  if (q.type) rules.push((e) => e.type.eq(q.type!));
  if (q.mine === "1") rules.push((e) => e.members.some({ userId: user.id }));
  if (q.customer) rules.push((e) => e.customerId.eq(ofCustomer(q.customer!).customerId));
  if (q.system) rules.push((e) => e.systems.some({ systemId: q.system! }));
  if (q.q) rules.push((e) => or(contains(e.title, q.q!), contains(e.code, q.q!), contains(e.summary, q.q!)));

  const asked = db.Engagement.where(allOf(...rules));
  const byStatus = Object.fromEntries((await asked.groupBy("status").aggregate((all) => ({ n: all.count() }))).map((g) => [g.status, g.n]));
  const total = Object.values(byStatus).reduce((a, b) => a + b, 0);
  const list = asked
    .orderBy((e) => e.updatedAt.desc())
    .with(engagementListFacts)
    .include("members", (m) => m.orderBy((x) => x.addedAt.asc()).select("role", "userId"));
  const rows: CollectionRowOf<typeof list>[] = [];
  for (const status of q.by ? ENGAGEMENT_LIST_ORDER : [null]) {
    const take = q.take - rows.length;
    if (take && (!status || byStatus[status])) rows.push(...(await (status ? list.where({ status }) : list).limit(take).all()));
  }

  // Full counts where this person is on the team (or sees everything); only
  // released findings on their own systems otherwise.
  const viewAll = can(user, "engagements.view_all");
  const owned = viewAll || can(user, "systems.view_all") ? null : await ownedSystemIds(user);
  const full = rows.filter((e) => viewAll || (!user.outside && e.members.some((m) => m.userId === user.id))).map((e) => e.id);
  const released = rows.filter((e) => !full.includes(e.id)).map((e) => e.id);
  const [fullT, relT, people] = await Promise.all([
    findingTallies(full),
    findingTallies(released, { releasedOnly: true, systemIds: owned }),
    // Each of them once: the same people are on many of the teams.
    db.User.where((u) => u.id.in([...new Set(rows.flatMap((e) => e.members.map((m) => m.userId)))])).select("id", "name", "kind").all(),
  ]);
  const person = new Map(people.map((u) => [u.id, u]));

  const items = rows.map((e) => {
    const all = full.includes(e.id);
    // Somebody who was deleted just now is on no team any more.
    const members = e.members.flatMap(({ role, userId }) => (person.has(userId) ? [{ role, user: person.get(userId)! }] : []));
    const item = engagementListItem({ ...e, members }, fullT.get(e.id) ?? relT.get(e.id) ?? emptyTally(), user);
    return { ...item, systems: all || !owned ? item.systems : item.systems.filter((s) => owned.includes(s.id)), view: all ? "full" : "released" };
  });
  return { items, total, byStatus, canCreate: can(user, "engagements.manage") };
});
