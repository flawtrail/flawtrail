import { scoreCvss } from "@flawtrail/core";
import { issueFingerprint, issuesToImport } from "@flawtrail/core/imports";
import type { Prisma } from "@flawtrail/db";
import type { inboxInput } from "@flawtrail/plugin-kit";
import type { z } from "zod";
import { cleanCwe, httpUrls, importedNarrative } from "../agent-tools";
import type { ActivePlugin } from "./active";

// What plugins report to the shared inbox. It goes through the same limits as
// what they put in triage. The item says which report of the plugin it is in
// words the plugin gets back later, so it can find its report again when that
// has become a finding.

type Report = z.infer<typeof inboxInput>[number];

/** The plugin's name for a report, as the item keeps it. The same one is taken once. */
const markOf = (pluginId: string, r: { rule: string; group?: string }) => JSON.stringify([pluginId, r.rule, r.group ?? ""]);
const read = (mark: string) => JSON.parse(mark) as [pluginId: string, rule: string, group: string];

export function issueOf(mark: string): { rule: string; group: string } {
  const [, rule, group] = read(mark);
  return { rule, group };
}
/** The same report as triage knows it, so the plugin can't add the finding there again. */
export const findingMark = (mark: string) => issueFingerprint(...read(mark));

type Added = { id: string; title: string; severity: string };

/** Puts new reports in the inbox, all of them or, when there is no room, none. Known ones stay as they are. */
export async function reportFromPlugin(plugin: ActivePlugin, reports: Report[]): Promise<{ added: Added[]; known: number; room: boolean }> {
  const reporterId = plugin.accountId;
  const byMark = new Map(reports.map((r) => [markOf(plugin.id, r), r]));
  const before = await prisma.inboxItem.findMany({ where: { reporterId, fingerprint: { in: [...byMark.keys()] } }, select: { fingerprint: true } });
  for (const { fingerprint } of before) byMark.delete(fingerprint!);
  const waiting = byMark.size ? await prisma.inboxItem.count({ where: { reporterId, state: "waiting" } }) : 0;
  if (waiting + byMark.size > INBOX_WAITING_MAX) return { added: [], known: 0, room: false };

  const added: Added[] = [];
  for (const [fingerprint, report] of byMark) {
    const { data, evidence } = itemOf(plugin.id, report);
    try {
      added.push(await prisma.inboxItem.create({ data: { ...data, source: "plugin", fingerprint, reporterId, evidence: { createMany: { data: evidence } } }, select: { id: true, title: true, severity: true } }));
    } catch (e) {
      // Another run of the plugin was a moment faster.
      if ((e as { code?: string }).code !== "P2002") throw e;
    }
  }
  return { added, known: reports.length - added.length, room: true };
}

function itemOf(pluginId: string, report: Report) {
  const issue = issuesToImport(pluginId, [report]).issues[0]!;
  const doc = (v: typeof issue.description) => (importedNarrative(v) ?? undefined) as Prisma.InputJsonValue | undefined;
  const cvss = issue.cvssVector ? scoreCvss(issue.cvssVector) : null;
  return {
    data: {
      title: issue.title,
      severity: issue.severity,
      ...(cvss && { cvssVector: cvss.vector, cvssScore: cvss.score }),
      cwe: cleanCwe(issue.cwe),
      affected: issue.affected,
      references: httpUrls(issue.references),
      description: doc(issue.description),
      impact: doc(issue.impact),
      recommendation: doc(issue.recommendation),
      hint: report.hint?.trim() ?? "",
    },
    evidence: issue.evidence.map((e, order) => ({ ...e, order })),
  };
}
