import { z } from "zod";
import { json, there, and } from "@flawtrail/db";
import { givingOf } from "@flawtrail/db/inventory";

// Deliver the report: findings that passed QA are released to their system
// owners (remediation and the SLA clock start), the report is frozen as a
// version with the theme version it was rendered with, and a PDF is made.
// Delivering again later (after retests, say) adds a new version; findings
// released before keep their dates.
const body = z.object({
  versionLabel: z.string().trim().max(20).optional(),
  note: z.string().trim().max(2000).default(""),
  force: z.boolean().default(false),
  /** What an agent changed and nobody has read, that they were told: the number of the version, by section. */
  unread: z.record(z.string().max(64), z.number().int()).default({}),
});

export default defineEventHandler(async (event) => {
  const id = param(event);
  const a = await requireEngagement(event, id, "deliver");
  const b = await readValid(event, body);
  const e = a.engagement;
  if (!["active", "reporting", "delivered"].includes(e.status)) throw createError({ statusCode: 409, statusMessage: "Only an engagement in testing or reporting can be delivered." });
  assertRequiredFields(await ownFieldsOf("engagement"), e, "delivering the report");

  const pending = await db.Finding.where((f) => and(f.engagementId.eq(id), f.state.in(["triage", "draft", "in_review", "changes_requested"]))).groupBy("state").aggregate((all) => ({ n: all.count() }));
  const waiting = pending.reduce((n, r) => n + r.n, 0);
  if (waiting && !b.force) {
    throw createError({
      statusCode: 409,
      statusMessage: `${waiting} ${waiting === 1 ? "finding hasn't" : "findings haven't"} passed QA and won't be in the report.`,
      data: { code: "unapproved", byState: Object.fromEntries(pending.map((r) => [r.state, r.n])) },
    });
  }

  const findings = await db.Finding.where({ engagementId: id }).select("id").all();
  await Promise.all([collabRooms.flush(`report:${id}`), ...findings.map((f) => collabRooms.flush(`finding:${f.id}`))]);
  const now = new Date();
  // All of it or nothing: findings that are released without a report would
  // stay so, and trying again would tell nobody about them.
  const { released, r, version, job } = await db.transaction(async (tx) => {
    // First, so that a second delivery at the same time waits for this one.
    there(await tx.Engagement.where({ id }).updateFirst({ status: "delivered", deliveredAt: now, closedAt: null, ...(b.versionLabel ? { versionLabel: b.versionLabel } : {}) }));
    await assertSectionsKnown(tx, id, b.unread);
    const ready = await tx.Finding.where({ engagementId: id, state: "ready", releasedAt: null }).select("id").all();
    const released = await releaseFindings(tx, ready.map((f) => f.id), a.user.id, now);
    const r = await liveReport(id, { final: true, db: tx });
    const last = await tx.ReportVersion.where({ engagementId: id }).orderBy((r) => r.number.desc()).select("number").first();
    const version = await tx.ReportVersion.create({
      engagementId: id,
      number: (last?.number ?? 0) + 1,
      kind: "delivery",
      versionLabel: b.versionLabel ?? e.versionLabel,
      note: b.note,
      content: json(r.content),
      data: json(r.data),
      meta: json(r.meta),
      components: json(await componentsOf(r)),
      themeVersionId: r.themeVersionId,
      createdById: a.user.id,
    });
    return { released, r, version, job: await enqueueJob("pdf", { engagementId: id, version: version.number, attach: true }, a.user.id, tx) };
  }, { timeout: 60_000 });

  await recordActivity(event, { actor: a.user, action: "delivered_report", entityType: "engagement", entityId: id, engagementId: id, metadata: { code: e.code, version: version.number, versionLabel: version.versionLabel, findings: r.data.findings.length, released: released.length } });
  for (const f of released) {
    await recordActivity(event, { actor: a.user, action: "released_finding", entityType: "finding", entityId: f.id, engagementId: id, findingId: f.id, systemId: f.systemId, metadata: { number: f.number, title: f.title, severity: f.severity } });
  }
  await tellInventory(e, released.map((f) => f.id), a.user.id);
  if ((await givingOf(db, "engagement", e)).mode !== "off") await db.Job.create({ type: "inventory-engagement", payload: json({ engagementId: e.id }), createdById: a.user.id });
  return { version: version.number, released: released.length, jobId: job.id };
});
