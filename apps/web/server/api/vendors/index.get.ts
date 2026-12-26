import { z } from "zod";

const query = z.object({ archived: z.enum(["0", "1", "all"]).default("0") });

export default defineEventHandler(async (event) => {
  const user = await requireUser(event);
  if (!can(user, "users.manage") && !can(user, "engagements.manage")) throw createError({ statusCode: 403, statusMessage: "Your role doesn't allow this. Ask an administrator." });
  const { archived } = queryValid(event, query);
  const rows = await prisma.vendor.findMany({
    where: archived === "all" ? {} : { archived: archived === "1" },
    orderBy: { name: "asc" },
    include: { _count: { select: { users: true, engagements: { where: await engagementScope(user) } } } },
  });
  return rows.map(vendorRow);
});
