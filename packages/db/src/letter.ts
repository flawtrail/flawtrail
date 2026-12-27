import { SEVERITIES, isSeverity, letterChoicesSchema, type LetterChoices, type LetterSource } from "@flawtrail/core";
import type { Prisma, PrismaClient } from "./generated/client";
import type { ThemeChoice } from "./finding-fields";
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
export async function loadLetter(prisma: PrismaClient | Prisma.TransactionClient, engagementId: string, now = new Date()): Promise<Letter | null> {
  const [e, settings] = await Promise.all([
    prisma.engagement.findUnique({
      where: { id: engagementId },
      select: {
        code: true,
        title: true,
        type: true,
        language: true,
        startDate: true,
        endDate: true,
        themeId: true,
        themeVersionId: true,
        letter: true,
        vendor: { select: { name: true } },
        customer: { select: { name: true } },
        members: { where: { role: "lead" }, orderBy: { addedAt: "asc" }, take: 1, select: { user: { select: { name: true } } } },
        systems: { orderBy: { system: { name: "asc" } }, select: { system: { select: { name: true } } } },
        reports: { orderBy: { number: "desc" }, take: 1, select: { number: true, versionLabel: true, createdAt: true } },
        findings: { where: { releasedAt: { not: null }, NOT: { status: "false_positive" } }, select: { severity: true, status: true } },
      },
    }),
    prisma.orgSettings.findUnique({ where: { id: "org" }, select: { orgName: true } }),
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
      language: e.language === "nb" ? "nb" : "en",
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
