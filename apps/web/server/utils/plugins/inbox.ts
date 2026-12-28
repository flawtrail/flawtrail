import { scoreCvss } from "@flawtrail/core";
import { issueFingerprint, issuesToImport } from "@flawtrail/core/imports";
import type { Finding, Prisma } from "@flawtrail/db";
import type { evidenceInput, inboxInput } from "@flawtrail/plugin-kit";
import { CallError, type RunBytes } from "@flawtrail/plugin-kit/bytes";
import type { z } from "zod";
import { cleanCwe, httpUrls, importedNarrative } from "../agent-tools";
import type { ActivePlugin } from "./active";

// What plugins report to the shared inbox. It goes through the same limits as
// what they put in triage. The item says which report of the plugin it is in
// words the plugin gets back later, so it can find its report again when that
// has become a finding.

type Report = z.infer<typeof inboxInput>[number];
type Proof = z.infer<typeof evidenceInput>;

/** The plugin's name for a report, as the item keeps it. The same one is taken once. */
export const markOf = (pluginId: string, r: { rule: string; group?: string }) => JSON.stringify([pluginId, r.rule, r.group ?? ""]);
const read = (mark: string) => JSON.parse(mark) as [pluginId: string, rule: string, group: string];

export function issueOf(mark: string): { rule: string; group: string } {
  const [, rule, group] = read(mark);
  return { rule, group };
}
/** The same report as triage knows it, so the plugin can't add the finding there again. */
export const findingMark = (mark: string) => issueFingerprint(...read(mark));

type Added = { id: string; title: string; severity: string };
/** A file that wasn't kept, and why. */
interface Refused {
  name: string;
  why: string;
}
type Row = Omit<Prisma.InboxEvidenceCreateManyItemInput, "order">;

/** Evidence in the order it was given, with its files stored. A file that can't be kept is told back to the plugin, and the rest goes on. */
async function rowsOf(plugin: ActivePlugin, evidence: Proof, held: RunBytes): Promise<{ rows: Row[]; refused: Refused[] }> {
  const rows: Row[] = [];
  const refused: Refused[] = [];
  for (const e of evidence) {
    if (!e.file) {
      rows.push(...written(e));
      continue;
    }
    const name = e.name!;
    try {
      const data = held.get(e.file);
      const asset = await storeAsset(Buffer.from(data.buffer, data.byteOffset, data.length), { kind: "evidence", originalName: name, userId: plugin.accountId, anything: true });
      rows.push({ kind: asset.mime.startsWith("image/") ? "image" : "file", caption: oneLine(e.caption), assetId: asset.id });
    } catch (e) {
      const { statusCode, statusMessage } = e as { statusCode?: number; statusMessage?: string };
      if (statusCode !== 413 && statusCode !== 415) throw e;
      refused.push({ name, why: statusMessage ?? "" });
    }
  }
  return { rows, refused };
}
const oneLine = (text: string) => text.replace(/\s+/g, " ").trim();
const written = ({ caption: said, request = "", response = "", text = "" }: Proof[number]): Row[] => {
  const caption = oneLine(said);
  return [...(request || response ? [{ kind: "http", caption, request: clip(request), response: clip(response) }] : []), ...(text ? [{ kind: "text", caption, body: clip(text) }] : [])];
};
const clip = (text: string) => text.slice(0, 65_536);
const inOrder = <R>(rows: R[], from: number) => rows.map((r, i) => ({ ...r, order: from + i }));

/** Puts new reports in the inbox, all of them or, when there is no room, none. Known ones stay as they are. */
export async function reportFromPlugin(plugin: ActivePlugin, reports: Report[], held: RunBytes): Promise<{ added: Added[]; known: number; room: boolean; refused: (Refused & { rule: string; group: string })[] }> {
  const reporterId = plugin.accountId;
  const byMark = new Map(reports.map((r) => [markOf(plugin.id, r), r]));
  const before = await prisma.inboxItem.findMany({ where: { reporterId, fingerprint: { in: [...byMark.keys()] } }, select: { fingerprint: true } });
  for (const { fingerprint } of before) byMark.delete(fingerprint!);
  const waiting = byMark.size ? await prisma.inboxItem.count({ where: { reporterId, state: "waiting" } }) : 0;
  if (waiting + byMark.size > INBOX_WAITING_MAX) return { added: [], known: 0, room: false, refused: [] };

  const added: Added[] = [];
  const refused: (Refused & { rule: string; group: string })[] = [];
  for (const [fingerprint, report] of byMark) {
    const evidence = await rowsOf(plugin, report.evidence, held);
    refused.push(...evidence.refused.map((f) => ({ ...f, ...issueOf(fingerprint) })));
    try {
      added.push(await prisma.inboxItem.create({ data: { ...itemOf(plugin.id, report), source: "plugin", fingerprint, reporterId, evidence: { createMany: { data: inOrder(evidence.rows, 0) } } }, select: { id: true, title: true, severity: true } }));
    } catch (e) {
      // Another run of the plugin was a moment faster.
      if ((e as { code?: string }).code !== "P2002") throw e;
      await clearEvidenceFiles(evidence.rows.map((f) => f.assetId ?? null));
    }
  }
  return { added, known: reports.length - added.length, room: true, refused };
}

/** Of one report, everything that came with it and later. */
const EVIDENCE_MAX = 200;
type InFinding = Pick<Finding, "id" | "engagementId" | "systemId" | "number" | "title">;
/**
 * More evidence for a report. On the finding it became, when `mayChange` that,
 * it is for the team only: nobody has looked at it yet, and it can be about
 * something that doesn't belong in a report. Null when there is no such report.
 */
export async function attachFromPlugin(plugin: ActivePlugin, which: { rule: string; group?: string }, evidence: Proof, held: RunBytes, mayChange: (findingId: string) => Promise<boolean>): Promise<{ finding: InFinding | null; kinds: string[]; refused: Refused[] } | null> {
  const mine = { reporterId_fingerprint: { reporterId: plugin.accountId, fingerprint: markOf(plugin.id, which) } };
  const before = await prisma.inboxItem.findUnique({ where: mine, select: { id: true, _count: { select: { evidence: true } }, finding: { select: { _count: { select: { evidence: { where: { createdById: plugin.accountId } } } } } } } });
  if (!before) return null;
  if (before._count.evidence + (before.finding?._count.evidence ?? 0) + evidence.length > EVIDENCE_MAX) throw new CallError("limit", `A report can have ${EVIDENCE_MAX} pieces of evidence.`);
  const { rows, refused } = await rowsOf(plugin, evidence, held);
  const kinds = rows.map((r) => r.kind);
  const store = prisma.$transaction(async (tx) => {
    // Whoever accepts it at this moment goes first, and it lands on the finding.
    const item = await tx.inboxItem.update({ where: { id: before.id }, data: { updatedAt: new Date() }, select: { findingId: true, _count: { select: { evidence: true } } } });
    if (item.findingId && (await mayChange(item.findingId))) {
      const { id, engagementId, systemId, number, title, _count: has } = await tx.finding.update({ where: { id: item.findingId }, data: { lastEditedAt: new Date(), lastEditedById: plugin.accountId }, select: { id: true, engagementId: true, systemId: true, number: true, title: true, _count: { select: { evidence: true } } } });
      await tx.evidence.createMany({ data: inOrder(rows, has.evidence + 1).map((r) => ({ ...r, findingId: id, internal: true, createdById: plugin.accountId })) });
      return { id, engagementId, systemId, number, title };
    }
    await tx.inboxEvidence.createMany({ data: inOrder(rows, item._count.evidence).map((r) => ({ ...r, itemId: before.id })) });
    return null;
  });
  try {
    return { finding: await store, kinds, refused };
  } catch (e) {
    await clearEvidenceFiles(rows.map((r) => r.assetId ?? null));
    throw e;
  }
}

/** Null when there is no such report. */
export async function dismissFromPlugin(plugin: ActivePlugin, which: { rule: string; group?: string }, decidedById: string, reason: string): Promise<{ id: string; title: string; dismissed: boolean } | null> {
  const item = await prisma.inboxItem.findUnique({ where: { reporterId_fingerprint: { reporterId: plugin.accountId, fingerprint: markOf(plugin.id, which) } }, select: { id: true, title: true } });
  if (!item) return null;
  const { count } = await prisma.inboxItem.updateMany({ where: { id: item.id, state: "waiting" }, data: { state: "dismissed", decidedById, decidedAt: new Date(), reason } });
  return { ...item, dismissed: count > 0 };
}

function itemOf(pluginId: string, report: Report) {
  const issue = issuesToImport(pluginId, [{ ...report, evidence: [] }]).issues[0]!;
  const doc = (v: typeof issue.description) => (importedNarrative(v) ?? undefined) as Prisma.InputJsonValue | undefined;
  const cvss = issue.cvssVector ? scoreCvss(issue.cvssVector) : null;
  return {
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
  };
}
