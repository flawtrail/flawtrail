import { ENGAGEMENT_TYPES, OPEN_ASKS } from "@flawtrail/core";
import { z } from "zod";
import { and, count } from "@flawtrail/db";

// Plan what somebody asked for: this makes the engagement. The dates in the
// request are wishes, these are the days of the test.
const day = z.iso.date("Choose the dates of the test.").transform((d) => new Date(`${d}T00:00:00Z`));
const body = z.object({
  /** What the planner read: refused when whoever asked changed it meanwhile. */
  revision: z.number().int(),
  type: z.enum(ENGAGEMENT_TYPES),
  startDate: day,
  endDate: day,
  leadId: z.string().max(64),
  testerIds: z.array(z.string().max(64)).max(50).default([]),
  /** The systems for what wasn't in Flawtrail when somebody asked. */
  systemIds: z.array(z.string().max(64)).max(20).default([]),
  /** What comes along from the test before. */
  bring: z.object({ scope: z.boolean(), checklists: z.boolean(), findings: z.boolean(), theme: z.boolean() }).partial().default({}),
});

export default defineEventHandler(async (event) => {
  const { user, ask, sides } = await requireAsk(event, param(event));
  if (!sides.team) deny("Only people who plan tests can do this.");
  const b = await readValid(event, body);
  const already = () => createError({ statusCode: 409, statusMessage: "This request has been planned, declined or changed. Reload the page." });
  if (!OPEN_ASKS.some((s) => s === ask.state) || ask.revision !== b.revision) throw already();

  const asked = await askAudit(ask);
  const systems = await visibleSystems(user, ask.systemIds, ask.customerId);
  if (systems.length < (await count(db.System.where((s) => and(s.id.in(ask.systemIds), s.customerId.eq(ask.customerId)))))) deny("You don't have access to all of these systems. Ask somebody who does to plan the test.");
  const testerIds = [...new Set(b.testerIds)].filter((id) => id !== b.leadId);
  const testers = await count(db.User.where((u) => and(u.id.in(testerIds), u.isActive.eq(true), u.kind.eq("human"))).where(staffFor(ask.customerId)));
  if (testers !== testerIds.length) throw createError({ statusCode: 400, statusMessage: "One of the testers is no longer active or doesn't have access to this customer." });

  const before = Object.values(b.bring).some(Boolean) ? await testedBefore(user, ask) : null;
  const { id, code, audit } = await createEngagement(
    user,
    {
      title: asked.metadata.name.slice(0, 200) || "Pentest",
      type: b.type,
      summary: "",
      startDate: b.startDate,
      endDate: b.endDate,
      customerId: ask.customerId,
      leadId: b.leadId,
      systemIds: [...new Set([...systems.map((s) => s.id), ...b.systemIds])],
      themeId: (b.bring.theme && before?.theme?.id) || undefined,
      checklistTemplateIds: [],
    },
    {
      ask: {
        testerIds,
        scope: b.bring.scope ? (before?.scope ?? []) : [],
        checklists: b.bring.checklists ? (before?.checklists ?? []) : [],
        earlierId: b.bring.findings ? (before?.id ?? null) : null,
        // Only one of two who press it at the same time gets here first, and the other makes nothing.
        claim: async (tx, engagementId) => {
          const count = await tx.TestRequest.where((t) => and(t.id.eq(ask.id), t.state.in(OPEN_ASKS), t.revision.eq(b.revision))).updateAndCount({ state: "planned", engagementId, decidedById: user.id, decidedAt: new Date() });
          if (!count) throw already();
        },
      },
    },
  );
  await recordActivity(event, { actor: user, ...audit });
  await recordActivity(event, { actor: user, action: "planned_test_request", engagementId: id, ...asked, metadata: { ...asked.metadata, code } });
  return { id, code };
});
