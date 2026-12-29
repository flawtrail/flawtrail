import { FROM_OUTSIDE } from "@flawtrail/core";

const MAX_ROWS = 50_000;

// The audit log as CSV, with the same filters as the page.
export default defineEventHandler(async (event) => {
  askedForByPerson(event);
  const user = await requirePermission(event, "audit.view");
  const q = queryValid(event, auditQuery);
  const rows = await db.ActivityEvent.where(auditWhere({ ...q, cursor: undefined }))
    .orderBy([(a) => a.createdAt.desc(), (a) => a.id.desc()])
    .limit(MAX_ROWS)
    .with(auditInclude)
    .all();
  const tokens = await tokensFor(rows);
  const csv = toCsv(
    ["Time (UTC)", "Actor", "Actor kind", "API key", "Action", "Entity type", "Entity id", "Engagement", "Finding", "System", "IP", "Device", "HTTP method", "Details"],
    rows.map((raw) => {
      const r = auditRow(raw, tokens);
      return [
        r.createdAt,
        r.actor?.name ?? (FROM_OUTSIDE.has(r.action) ? "Someone" : "System"),
        r.actor?.kind ?? "",
        r.token ? `${r.token.name} (${r.token.prefix}…)` : "",
        r.label,
        r.entityType,
        r.entityId ?? "",
        r.engagement?.code ?? "",
        r.finding?.ref ?? r.finding?.title ?? "",
        r.system?.key ?? "",
        r.ip ?? "",
        r.request?.device ?? "",
        r.request?.method ?? "",
        Object.keys(r.metadata).length ? JSON.stringify(r.metadata) : "",
      ];
    }),
  );
  await recordActivity(event, { actor: user, action: "exported_csv", entityType: "settings", metadata: { what: "audit log", rows: rows.length } });
  return sendCsv(event, `audit-log-${new Date().toISOString().slice(0, 10)}.csv`, csv);
});
