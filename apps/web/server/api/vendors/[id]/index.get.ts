import { always, count } from "@flawtrail/db";

export default defineEventHandler(async (event) => {
  const user = await requireUser(event);
  if (!can(user, "users.manage") && !can(user, "engagements.manage")) throw createError({ statusCode: 403, statusMessage: "Your role doesn't allow this. Ask an administrator." });
  const seen = await engagementScope(user);
  const v = await db.Vendor.where({ id: param(event) })
    .include("users", (u) => u.orderBy((u) => u.name.asc()).select("id", "name", "email", "title", "isActive").include("role", (r) => always(r.select("key", "name"))))
    .include("engagements", (e) => e.where(seen).orderBy((e) => e.updatedAt.desc()).limit(50).select("id", "code", "title", "status", "startDate", "endDate"))
    .first();
  if (!v) notFound("That consultancy");
  const engagements = await count(db.Engagement.where({ vendorId: v.id }).where(seen));
  return {
    ...vendorRow({ ...v, users: v.users.length, engagements }),
    people: v.users,
    engagementList: v.engagements.map((e) => ({ ...e, startDate: e.startDate?.toISOString() ?? null, endDate: e.endDate?.toISOString() ?? null })),
  };
});
