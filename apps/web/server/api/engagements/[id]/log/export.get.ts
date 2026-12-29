import { LOG_COLUMNS } from "@flawtrail/core";

// The activity log as CSV, with the same filters as the page. Written down who
// took it: it can hold what the team would rather not see elsewhere.
export default defineEventHandler(async (event) => {
  askedForByPerson(event);
  const id = param(event);
  const a = await requireEngagement(event, id, "full");
  const rows = await allOfLog(id, queryValid(event, logFilterQuery));
  const csv = toCsv(
    [...LOG_COLUMNS],
    rows.map((r) => [r.startedAt, r.endedAt, r.who, r.tool, r.command, r.source, r.target, r.account, r.description, r.output, r.outcome, r.tags.join("; "), r.finding?.ref ?? ""]),
  );
  await recordActivity(event, { actor: a.user, action: "exported_log", entityType: "engagement", entityId: id, engagementId: id, metadata: { entries: rows.length } });
  return sendCsv(event, `activity-log-${a.engagement.code}-${new Date().toISOString().slice(0, 10)}.csv`, csv);
});
