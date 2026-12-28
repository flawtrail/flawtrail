import { SEVERITIES, isSeverity, letterChoicesSchema, type LetterChoices, type LetterSource } from "@flawtrail/core";
import { and } from "@prisma/orm-postgres/orm-client";
import type { Db } from "./client";
import type { ThemeChoice } from "./finding-fields";
import { always } from "./query";
import { isoDate } from "./report";

export interface Letter {
  source: LetterSource;
  /** What the team chose the last time. */
  choices: LetterChoices;
  theme: ThemeChoice;
}

/**
 * What the customer letter is made from: what the report that was delivered last
 * says about the test, and how its findings stand today. Null before a delivery.
 */
export async function loadLetter(db: Db, engagementId: string, now = new Date()): Promise<Letter | null> {
  const [e, settings] = await Promise.all([
    db.Engagement.where({ id: engagementId })
      .select("code", "title", "type", "language", "startDate", "endDate", "themeId", "themeVersionId", "letter")
      .include("vendor", (v) => v.select("name"))
      .include("customer", (c) => c.select("name"))
      .include("members", (m) =>
        m
          .where({ role: "lead" })
          .orderBy((x) => x.addedAt.asc())
          .limit(1)
          .select("userId")
          .include("user", (u) => always(u.select("name"))),
      )
      .include("systems", (x) => x.orderBy((x) => x.system.name.asc()).select("systemId").include("system", (s) => always(s.select("name"))))
      .include("reports", (r) => r.orderBy((r) => r.number.desc()).limit(1).select("number", "versionLabel", "createdAt"))
      .include("findings", (x) => x.where((f) => and(f.releasedAt.isNotNull(), f.status.neq("false_positive"))).select("severity", "status"))
      .first(),
    db.OrgSettings.where({ id: "org" }).select("orgName").first(),
  ]);
  const report = e?.reports[0];
  if (!e || !report) return null;

  const counts = Object.fromEntries(SEVERITIES.map((s) => [s, { found: 0, fixed: 0, accepted: 0 }])) as LetterSource["counts"];
  for (const f of e.findings) {
    const c = counts[isSeverity(f.severity) ? f.severity : "info"];
    c.found++;
    if (f.status === "resolved") c.fixed++;
    if (f.status === "risk_accepted") c.accepted++;
  }
  const orgName = settings?.orgName ?? "";
  return {
    source: {
      code: e.code,
      title: e.title,
      type: e.type,
      language: e.language,
      from: e.vendor?.name || orgName,
      // A consultancy tests for the organisation itself when there is no customer.
      customer: e.customer?.name || (e.vendor ? orgName : ""),
      lead: e.members[0]?.user.name ?? "",
      systems: e.systems.map((s) => s.system.name),
      start: isoDate(e.startDate),
      end: isoDate(e.endDate),
      report: { version: report.versionLabel || String(report.number), date: isoDate(report.createdAt) },
      counts,
      today: isoDate(now),
    },
    choices: letterChoicesSchema.safeParse(e.letter ?? {}).data ?? letterChoicesSchema.parse({}),
    theme: { themeId: e.themeId, themeVersionId: e.themeVersionId },
  };
}
