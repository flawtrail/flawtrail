import { and, contains, count, everything, has, only, or, sql, type Where } from "@flawtrail/db";
import { z } from "zod";
import type { SessionUser } from "../../utils/auth";

const query = z.object({
  q: z.string().trim().max(200).optional(),
  mine: z.enum(["1"]).optional(),
  customer: customerFilter,
  archived: z.enum(["1"]).optional(),
  take: z.coerce.number().int().min(1).max(1000).optional(),
});

/** In how many engagements each of these systems is, and the one that was delivered last. Only what they can open: not that somebody else is testing it, or tested it. */
async function testsOf(user: SessionUser, systemIds: string[]) {
  const rows = await db.rows(
    sql`
      SELECT DISTINCT ON ("systemId") "systemId", id, code, "deliveredAt", count(*) OVER (PARTITION BY "systemId")::int AS n
      FROM "EngagementSystem" JOIN ${only("Engagement", await engagementScope(user))} ON id = "engagementId"
      WHERE "systemId" = ANY(${systemIds}::text[])
      ORDER BY "systemId", "deliveredAt" DESC NULLS LAST`,
    { systemId: "text", id: "text", code: "text", deliveredAt: "date?", n: "int" },
  );
  return new Map(rows.map((r) => [r.systemId, r]));
}

export default defineEventHandler(async (event) => {
  const user = await requireUser(event);
  const q = queryValid(event, query);
  const where: Where<"System"> = (s) =>
    and(
      systemScope(user)(s),
      s.archived.eq(q.archived === "1"),
      q.customer ? s.customerId.eq(ofCustomer(q.customer).customerId) : everything(),
      q.mine ? lookedAfterBy(user.id)(s) : everything(),
      q.q ? or(contains(s.name, q.q), contains(s.key, q.q), has(s.tags, q.q)) : everything(),
    );
  const all = db.System.with(ownersSelect)
    .where(where)
    .orderBy((s) => s.name.asc())
    .select("id", "key", "name", "kind", "criticality", "environment", "dataLabel", "tags", "archived", "retestMonths")
    .include("customer", (c) => c.with(customerSelect));
  const rows = await (q.take ? all.limit(q.take) : all).all();
  const ids = rows.map((s) => s.id);
  const [myGroups, tests, risk, rhythm] = await Promise.all([db.GroupMember.where({ userId: user.id }).select("groupId").all(), testsOf(user, ids), systemRisk(user, ids), rhythmFor(user, rows)]);
  return {
    canManage: can(user, "systems.manage"),
    total: q.take && rows.length === q.take ? await count(db.System.where(where)) : rows.length,
    items: rows.map((s) => {
      const last = tests.get(s.id);
      return {
        id: s.id,
        key: s.key,
        name: s.name,
        kind: s.kind,
        criticality: s.criticality,
        environment: s.environment,
        dataLabel: s.dataLabel,
        tags: s.tags,
        archived: s.archived,
        customer: customerOf(user, s.customer),
        owners: ownerList(s),
        /** Theirs to look after, themselves or in a group. */
        mine: s.owners.some((o) => o.user.id === user.id) || s.ownerGroups.some((o) => myGroups.some((g) => g.groupId === o.group.id)),
        engagements: last?.n ?? 0,
        lastTested: last?.deliveredAt?.toISOString() ?? null,
        lastEngagement: last?.deliveredAt ? { id: last.id, code: last.code } : null,
        /** It should be tested again: soon, or the day has passed. */
        testAgain: s.archived ? null : rhythm.get(s.id)!.again,
        risk: risk.get(s.id)!,
      };
    }),
  };
});
