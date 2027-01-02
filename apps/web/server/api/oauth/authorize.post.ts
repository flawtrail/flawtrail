import { z } from "zod";

// Somebody pressed Allow or Don't allow. Everything the page was shown for is
// read and checked again, and the answer says where the browser goes next.
const body = z.discriminatedUnion("answer", [
  z.object({ answer: z.literal("refuse"), request: z.string().max(8000) }),
  z.object({
    answer: z.literal("allow"),
    request: z.string().max(8000),
    /** Everything they can write in, also what comes later. Said in so many words: nothing chosen is never everything. */
    everywhere: z.boolean().default(false),
    engagementIds: z.array(z.string().max(64)).max(500).default([]),
    scope: z.enum(["read", "write"]),
    /** Write in my name. */
    direct: z.boolean().default(false),
    /** Edit the report. */
    report: z.boolean().default(false),
    /** Make and edit report themes. They belong to no engagement, so an app can have only these. */
    themes: z.boolean().default(false),
    /** Read the asset inventory or add to it, and whose. That belongs to no engagement either. */
    inventory: z.enum(INVENTORY_ACCESS).default(""),
    inventoryOf: z.array(z.string().max(64)).max(200).default([]),
    days: z.union([z.literal(30), z.literal(90), z.literal(365)]).nullable(),
    /** When they signed in a while ago: an app stays connected for longer than a session, so an open one isn't enough. */
    password: z.string().max(500).default(""),
  }),
]);

export default defineEventHandler(async (event) => {
  const me = await requireUser(event);
  const origin = requireOrigin();
  // The check for every request (middleware/01.security.ts) lets one without an
  // Origin through. A browser always sends it with a POST, and here only our own page counts.
  if (getHeader(event, "origin") !== origin) throw createError({ statusCode: 403, statusMessage: `Open Flawtrail at ${origin} and try again.` });
  await throttleKey(`oauth-answer:${me.id}`, { limit: 30, windowMs: 10 * 60_000, lockMs: 60_000 });
  const b = await readValid(event, body);
  const read = readAuthorizeRequest(b.request, origin);
  if (!read.ok) throw createError({ statusCode: 400, statusMessage: read.problem });
  const { request } = read;

  if (b.answer === "refuse") {
    await recordActivity(event, { actor: me, action: "refused_app", entityType: "connection", metadata: { name: request.client.name } });
    return { to: request.answer({ error: "access_denied" }) };
  }
  const scope = request.readOnly ? "read" : b.scope;
  if (!b.everywhere && !b.engagementIds.length && !(b.themes && scope === "write") && !b.inventory) throw createError({ statusCode: 400, statusMessage: "Choose at least one engagement." });
  if (!(await mayConnect(me))) throw createError({ statusCode: 403, statusMessage: "You don't have permission to connect apps. Ask an administrator." });
  await confirmUnlessRecent(event, me, b.password);
  const code = await allowConnection(event, me, request, { everywhere: b.everywhere, engagementIds: b.engagementIds, scope, direct: b.direct, report: b.report, themes: b.themes, inventory: b.inventory, inventoryOf: b.inventoryOf, days: b.days });
  return { to: request.answer({ code }) };
});
