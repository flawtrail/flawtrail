import { MEMBER_ROLES } from "@flawtrail/core";
import { z } from "zod";
import { and, sql, there } from "@flawtrail/db";

// The whole team at once: leads, testers, QA reviewers, agents, observers.
const body = z.object({
  members: z.array(z.object({ userId: z.string().max(64), role: z.enum(MEMBER_ROLES) })).max(100),
  /** The team the editor started from, as "person:role": refused when somebody saved another meanwhile. */
  known: z.array(z.string().max(100)).max(100).optional(),
  /** The test window, for whoever plans both at once: either all of it is saved or nothing. */
  dates: z.object({ start: z.coerce.date().nullable(), end: z.coerce.date().nullable() }).optional(),
});

export default defineEventHandler(async (event) => {
  const id = param(event);
  const a = await requireEngagement(event, id, "manage");
  const { members, known, dates } = await readValid(event, body);
  if (dates?.start && dates.end && dates.end < dates.start) throw createError({ statusCode: 400, statusMessage: "The testing window ends before it starts." });
  const ids = [...new Set(members.map((m) => m.userId))];
  if (ids.length !== members.length) throw createError({ statusCode: 400, statusMessage: "Somebody is on the list twice." });
  if (!members.some((m) => m.role === "lead")) throw createError({ statusCode: 400, statusMessage: "An engagement needs a lead." });
  const users = await db.User.where((u) => and(u.id.in(ids), u.isActive.eq(true))).where(staffFor(a.engagement.customerId)).select("id", "name", "kind").all();
  const byId = new Map(users.map((u) => [u.id, u]));
  for (const m of members) {
    const u = byId.get(m.userId);
    if (!u) throw createError({ statusCode: 400, statusMessage: "Somebody on the list is no longer active or doesn't have access to this customer." });
    if (u.kind === "agent" && m.role !== "agent") throw createError({ statusCode: 400, statusMessage: `${u.name} is an agent: give it the agent role.` });
    if (u.kind !== "agent" && m.role === "agent") throw createError({ statusCode: 400, statusMessage: `${u.name} is a person, not an agent.` });
  }
  const before = await db.transaction(async (tx) => {
    await tx.run(sql`SELECT 1 FROM "Engagement" WHERE id = ${id} FOR UPDATE`);
    const now = await tx.EngagementMember.where({ engagementId: id }).select("userId", "role").all();
    if (known && !sameSet(known, now.map((m) => `${m.userId}:${m.role}`))) throw createError({ statusCode: 409, statusMessage: "Somebody else has changed the team. Reload the page to see the changes." });
    await tx.EngagementMember.where((e) => and(e.engagementId.eq(id), e.userId.notIn(ids))).deleteAndCount();
    for (const m of members) await tx.EngagementMember.upsert({ create: { engagementId: id, userId: m.userId, role: m.role }, update: { role: m.role }, conflictOn: ["engagementId", "userId"] });
    if (dates) there(await tx.Engagement.where({ id }).updateFirst({ startDate: dates.start, endDate: dates.end }));
    return now;
  });
  // Whoever lost a right here leaves the live editors at once.
  await collabRooms.recheck();
  const removed = before.filter((b) => !ids.includes(b.userId));
  const added = members.filter((m) => !before.some((b) => b.userId === m.userId)).map((m) => byId.get(m.userId)!.name);
  await recordActivity(event, { actor: a.user, action: "updated_team", entityType: "engagement", entityId: id, engagementId: id, metadata: { added, removed: removed.length, size: members.length } });
  if (dates) await recordActivity(event, { actor: a.user, action: "updated_engagement", entityType: "engagement", entityId: id, engagementId: id, metadata: { changed: ["startDate", "endDate"] } });
  return { ok: true };
});
