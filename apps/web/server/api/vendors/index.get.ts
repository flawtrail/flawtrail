import { z } from "zod";
import { everything } from "@flawtrail/db";

const query = z.object({ archived: z.enum(["0", "1", "all"]).default("0") });

export default defineEventHandler(async (event) => {
  const user = await requireUser(event);
  if (!can(user, "users.manage") && !can(user, "engagements.manage")) throw createError({ statusCode: 403, statusMessage: "Your role doesn't allow this. Ask an administrator." });
  const { archived } = queryValid(event, query);
  const seen = await engagementScope(user);
  const rows = await db.Vendor.where(archived === "all" ? everything : (v) => v.archived.eq(archived === "1"))
    .orderBy((v) => v.name.asc())
    .include("users", (u) => u.count())
    .include("engagements", (e) => e.where(seen).count())
    .all();
  return rows.map(vendorRow);
});
