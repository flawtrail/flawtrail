import { randomBytes } from "node:crypto";
import { scoreCvss } from "@flawtrail/core";
import { IMPORT_LIMITS, IMPORT_TOOLS, IMPORT_TOOL_META, ImportError, detectImportTool, parseScan, type ImportTool, type ImportedIssue } from "@flawtrail/core/imports";
import { todoWordsNow, type Prisma } from "@flawtrail/db";
import { decodeText } from "@flawtrail/plugin-kit";
import type { ActivityInput } from "./activity";
import type { SessionUser } from "./auth";
import { cleanCwe, httpUrls, importedNarrative, mergeAffectedLists } from "./agent-tools";

// Scanner imports: parse the export, then match each proposed finding to what
// the engagement already has by fingerprint.
//
//   still being worked on (not released, not dismissed) → add the new affected
//     assets to it ("updated"), or nothing when it already lists them all;
//   only released or dismissed matches → a new triage item for the affected
//     assets they don't cover, so a dismissed false positive stays dismissed
//     and a released finding isn't changed behind the owners' backs;
//   no match → a new triage item.
//
// The caller records the activity (the returned `audit`).

export interface ImportInput {
  engagementId: string;
  user: SessionUser;
  fileName: string;
  text: string;
  tool?: ImportTool;
  includeInformational?: boolean;
}

export interface ImportOutcome {
  /** Null: nothing in it was new, so it left no record. */
  batchId: string | null;
  tool: string;
  toolLabel: string;
  created: number;
  updated: number;
  unchanged: number;
  skipped: number;
  warnings: string[];
  /** Null: there is nothing to record. */
  audit: Omit<ActivityInput, "actor"> | null;
}

/** Upload bytes as text, whatever the program that made them writes. */
export const decodeScanText = (buf: Uint8Array): string => decodeText(buf);

export function isImportTool(v: unknown): v is ImportTool {
  return typeof v === "string" && (IMPORT_TOOLS as readonly string[]).includes(v);
}

/** cuid-like ids, so findings can be created in bulk with their evidence. */
const newId = () => `c${randomBytes(12).toString("hex")}`;

function sourceDetail(issue: ImportedIssue, label: string): string {
  const bits = [issue.ruleId && `rule ${issue.ruleId}`, issue.confidence && issue.confidence !== "certain" ? `${issue.confidence} confidence` : ""].filter(Boolean);
  return `${label}${bits.length ? ` (${bits.join(", ")})` : ""}`.slice(0, 200);
}

function findingData(issue: ImportedIssue, id: string, engagementId: string, affected: string[], userId: string, label: string, tag: string, words: string[]): Prisma.FindingCreateManyInput {
  const cvss = issue.cvssVector ? scoreCvss(issue.cvssVector) : null;
  const narrative = {
    description: importedNarrative(issue.description),
    impact: importedNarrative(issue.impact),
    recommendation: importedNarrative(issue.recommendation),
  };
  return {
    id,
    engagementId,
    number: null,
    title: issue.title.slice(0, 300) || "Untitled scanner finding",
    severity: issue.severity,
    ...(cvss ? { cvssVector: cvss.vector, cvssScore: cvss.score } : {}),
    cwe: cleanCwe(issue.cwe),
    affected,
    references: httpUrls(issue.references, IMPORT_LIMITS.maxReferences),
    description: (narrative.description ?? undefined) as Prisma.InputJsonValue | undefined,
    impact: (narrative.impact ?? undefined) as Prisma.InputJsonValue | undefined,
    recommendation: (narrative.recommendation ?? undefined) as Prisma.InputJsonValue | undefined,
    ...narrativeFacts(narrative, words),
    tags: [tag],
    state: "triage",
    source: "import",
    sourceDetail: sourceDetail(issue, label),
    fingerprint: issue.fingerprint,
    createdById: userId,
    lastEditedById: userId,
  };
}

export async function runImport(o: ImportInput): Promise<ImportOutcome> {
  const tool = o.tool ?? detectImportTool(o.fileName, o.text);
  if (!tool) throw new ImportError(`Couldn't tell which scanner made ${o.fileName || "this file"}. Choose the scanner and try again.`);
  const parsed = parseScan(tool, o.text, { maxIssues: IMPORT_LIMITS.maxIssues, includeInformational: !!o.includeInformational });
  return saveImport({ ...parsed, toolLabel: IMPORT_TOOL_META[tool].label, engagementId: o.engagementId, userId: o.user.id, fileName: o.fileName });
}

export interface ParsedImport {
  tool: string;
  toolLabel: string;
  /** The tag its findings get; without one, the tool. */
  tag?: string;
  issues: ImportedIssue[];
  skipped: number;
  warnings: string[];
  engagementId: string;
  userId: string;
  /** "" when the issues didn't come from a file. */
  fileName: string;
}

/** Puts parsed issues in triage, from a scanner's file or a plugin. */
export function saveImport(parsed: ParsedImport): Promise<ImportOutcome> {
  return prisma.$transaction(
    async (tx) => {
      // One at a time for each engagement: two that start together would both find nothing there, and add the same finding twice.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`import ${parsed.engagementId}`}))`;
      return save(tx, parsed);
    },
    { timeout: 60_000, maxWait: 10_000 },
  );
}

type ImportStats = { total: number; created: number; updated: number; unchanged: number; skipped: number; attackPaths?: number; warnings: string[] };

/** That something came in: the import, its line in the journal, and what goes in the activity. */
export async function recordImport(db: Prisma.TransactionClient, o: Pick<ParsedImport, "engagementId" | "userId" | "tool" | "toolLabel" | "fileName">, stats: ImportStats) {
  const { engagementId, userId, tool } = o;
  const fileName = o.fileName.slice(0, 200);
  const toolLabel = o.toolLabel.slice(0, 80);
  const summary =
    `Imported ${fileName || "issues"} from ${toolLabel}: ${stats.created} new in triage, ${stats.updated} updated, ${stats.unchanged} already known` +
    (stats.skipped ? `, ${stats.skipped} skipped` : "") +
    "." +
    (stats.warnings.length ? `\n${stats.warnings.map((w) => `- ${w}`).join("\n")}` : "");
  const { id: batchId } = await db.importBatch.create({ data: { engagementId, tool, toolLabel, fileName, stats, createdById: userId } });
  await db.engagementNote.create({ data: { engagementId, authorId: userId, kind: "import", importId: batchId, body: summary } });
  return { batchId, audit: { action: "imported_scan", entityType: "engagement", entityId: engagementId, engagementId, metadata: { batchId, tool, fileName, ...stats, warnings: stats.warnings.length } } satisfies ImportOutcome["audit"] };
}

/** An import that added and changed nothing: it leaves no record, and one that has a record from before can be removed. Without numbers nobody knows. */
export const broughtNothing = (stats: unknown): boolean => {
  const s = (stats ?? {}) as Partial<Record<"created" | "updated" | "attackPaths", number>>;
  return s.created === 0 && s.updated === 0 && !s.attackPaths;
};

async function save(tx: Prisma.TransactionClient, parsed: ParsedImport): Promise<ImportOutcome> {
  const { engagementId, userId, tool } = parsed;
  const label = parsed.toolLabel.slice(0, 80);

  const fps = [...new Set(parsed.issues.map((i) => i.fingerprint))];
  const existing = fps.length
    ? await tx.finding.findMany({
        where: { engagementId, fingerprint: { in: fps } },
        orderBy: { createdAt: "asc" },
        select: { id: true, fingerprint: true, affected: true, state: true, releasedAt: true },
      })
    : [];
  const byFp = new Map<string, typeof existing>();
  for (const f of existing) byFp.set(f.fingerprint!, [...(byFp.get(f.fingerprint!) ?? []), f]);

  const creates: Prisma.FindingCreateManyInput[] = [];
  const evidence: Prisma.EvidenceCreateManyInput[] = [];
  const updates = new Map<string, string[]>();
  const words = await todoWordsNow(tx);
  let unchanged = 0;

  for (const issue of parsed.issues) {
    const matches = byFp.get(issue.fingerprint) ?? [];
    // One that passed QA stays as it was approved: what is new comes into triage by itself.
    const open = matches.find((m) => !m.releasedAt && UNCHECKED_STATES.includes(m.state));
    if (open) {
      const merged = mergeAffectedLists(updates.get(open.id) ?? open.affected, issue.affected, IMPORT_LIMITS.maxAffected);
      if (merged.added) updates.set(open.id, merged.list);
      else if (!updates.has(open.id)) unchanged++;
      continue;
    }
    const covered = matches.flatMap((m) => m.affected);
    const fresh = matches.length ? mergeAffectedLists(covered, issue.affected, Number.MAX_SAFE_INTEGER).list.slice(covered.length) : mergeAffectedLists([], issue.affected).list;
    if (matches.length && !fresh.length) {
      unchanged++;
      continue;
    }
    const id = newId();
    creates.push(findingData(issue, id, engagementId, fresh.slice(0, IMPORT_LIMITS.maxAffected), userId, label, parsed.tag ?? issue.tool, words));
    // A later issue in the same file with this fingerprint merges into this one.
    byFp.set(issue.fingerprint, [{ id, fingerprint: issue.fingerprint, affected: fresh, state: "triage", releasedAt: null }, ...matches]);
    // One more than the most: the last can be the note about what was left out.
    issue.evidence.slice(0, IMPORT_LIMITS.maxEvidence + 1).forEach((ev, k) =>
      evidence.push({
        findingId: id,
        kind: ev.kind,
        caption: ev.caption.slice(0, 300),
        request: ev.request.slice(0, IMPORT_LIMITS.maxField),
        response: ev.response.slice(0, IMPORT_LIMITS.maxField),
        body: ev.body.slice(0, IMPORT_LIMITS.maxField),
        order: k,
        createdById: userId,
      }),
    );
  }
  // Updates to findings created in this same import fold into their create.
  for (const c of creates) {
    const u = updates.get(c.id!);
    if (u) {
      c.affected = u;
      updates.delete(c.id!);
    }
  }

  const stats = { total: parsed.issues.length, created: creates.length, updated: updates.size, unchanged, skipped: parsed.skipped, warnings: parsed.warnings.slice(0, 20) };
  if (creates.length) await tx.finding.createMany({ data: creates });
  if (evidence.length) await tx.evidence.createMany({ data: evidence });
  for (const [id, affected] of updates) await tx.finding.updateMany({ where: { id, ...UNCHECKED }, data: { affected } });

  return {
    ...(broughtNothing(stats) ? { batchId: null, audit: null } : await recordImport(tx, parsed, stats)),
    tool,
    toolLabel: label,
    created: stats.created,
    updated: stats.updated,
    unchanged: stats.unchanged,
    skipped: stats.skipped,
    warnings: stats.warnings,
  };
}

/** An import failure as an HTTP error (the file's problem → 400). */
export function importHttpError(e: unknown): never {
  if (e instanceof ImportError) throw createError({ statusCode: 400, statusMessage: e.message.slice(0, 300) });
  throw e;
}
