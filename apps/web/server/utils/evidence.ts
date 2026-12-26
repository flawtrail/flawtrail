import { EVIDENCE_KINDS, findingRef } from "@flawtrail/core";
import type { Evidence } from "@flawtrail/db";
import type { H3Event } from "h3";
import { z } from "zod";
import type { FindingAccess } from "./access";
import type { SessionUser } from "./auth";

/** A piece of evidence as the browser sends it. Files are uploaded to /api/assets first. */
export const evidenceSchema = z.object({
  kind: z.enum(EVIDENCE_KINDS),
  caption: z.string().trim().max(500).default(""),
  request: z.string().max(65_536).default(""),
  response: z.string().max(65_536).default(""),
  body: z.string().max(65_536).default(""),
  assetId: z.string().max(64).nullable().optional(),
  internal: z.boolean().default(false),
});

export type EvidenceInput = z.infer<typeof evidenceSchema>;

/**
 * Refuse evidence without content, or whose file isn't what it says or isn't
 * their own upload: attaching a file gives access to it.
 */
export async function assertEvidence(userId: string, items: EvidenceInput[]): Promise<void> {
  const ids = [...new Set(items.flatMap((e) => (e.assetId ? [e.assetId] : [])))];
  const assets = new Map(ids.length ? (await prisma.asset.findMany({ where: { id: { in: ids } }, select: { id: true, kind: true, mime: true, createdById: true } })).map((a) => [a.id, a]) : []);
  for (const e of items) {
    if ((e.kind === "image" || e.kind === "file") && !e.assetId) throw createError({ statusCode: 400, statusMessage: "Upload the file first." });
    if (e.assetId) {
      const asset = assets.get(e.assetId);
      if (asset?.kind !== "evidence" || asset.createdById !== userId) throw createError({ statusCode: 400, statusMessage: "Upload the file as evidence first." });
      if (e.kind === "image" && !asset.mime.startsWith("image/")) throw createError({ statusCode: 400, statusMessage: "That upload isn't an image." });
    }
    if (e.kind === "http" && !e.request && !e.response) throw createError({ statusCode: 400, statusMessage: "Paste the request, the response or both." });
    if (e.kind === "text" && !e.body) throw createError({ statusCode: 400, statusMessage: "Paste the output." });
    if (e.kind === "note" && !e.body.trim()) throw createError({ statusCode: 400, statusMessage: "Write the text first." });
  }
}

// ---------------------------------------------------------------------------
// Replacing a picture by one with parts blacked out

/** The delivered reports with this file in them, as evidence. An id that somebody typed into a text doesn't count: this decides who may read it. */
export async function deliveredWith(assetId: string): Promise<{ engagementId: string; number: number; versionLabel: string }[]> {
  const holds = JSON.stringify({ findings: [{ evidence: [{ assetId }] }] });
  return prisma.$queryRaw`SELECT "engagementId", "number", "versionLabel" FROM "ReportVersion" WHERE "data" @> ${holds}::jsonb ORDER BY "createdAt"`;
}

/** A picture on a finding, for whoever may change it there. */
export async function requirePicture(event: H3Event): Promise<{ evidence: Evidence & { assetId: string }; access: FindingAccess & { user: SessionUser } }> {
  const evidence = await prisma.evidence.findUnique({ where: { id: param(event) } });
  if (!evidence) notFound("That evidence");
  const access = await requireFinding(event, evidence.findingId, "That evidence");
  if (evidence.retestId ? !access.canRetest : !access.canEdit) deny("Only the engagement's testers can change evidence.");
  const { assetId } = evidence;
  if (evidence.kind !== "image" || !assetId) throw createError({ statusCode: 400, statusMessage: "That evidence isn't a picture." });
  return { evidence: { ...evidence, assetId }, access };
}

/**
 * Everywhere a picture is attached. The same upload can be on several findings,
 * and in the inbox report a finding came from. `elsewhere` says that it is also
 * where this person can't change it, and nothing about where.
 */
export async function pictureUses(user: SessionUser, assetId: string) {
  const [rows, reports] = await Promise.all([
    prisma.evidence.findMany({ where: { assetId }, select: { id: true, retestId: true, finding: true } }),
    prisma.inboxEvidence.findMany({ where: { assetId }, select: { id: true, itemId: true, item: { select: { finding: true } } } }),
  ]);
  const mine = new Set((await prisma.inboxItem.findMany({ where: { AND: [{ id: { in: reports.map((r) => r.itemId) } }, inboxScope(user)] }, select: { id: true } })).map((i) => i.id));
  const evidence: typeof rows = [];
  for (const r of rows) {
    const a = await findingAccessFor(user, r.finding);
    if (r.retestId ? a?.canRetest : a?.canEdit) evidence.push(r);
  }
  const inbox: typeof reports = [];
  for (const r of reports) {
    if (mine.has(r.itemId) || (r.item.finding && (await findingAccessFor(user, r.item.finding))?.canEdit)) inbox.push(r);
  }
  return { evidence, inbox, elsewhere: evidence.length < rows.length || inbox.length < reports.length };
}

/** How a finding is called where people read about it. */
export async function findingNames(findings: { number: number | null; title: string; engagementId: string }[]): Promise<string[]> {
  const codes = new Map((await prisma.engagement.findMany({ where: { id: { in: findings.map((f) => f.engagementId) } }, select: { id: true, code: true } })).map((e) => [e.id, e.code]));
  return [...new Set(findings.map((f) => (f.number ? findingRef(f.number, codes.get(f.engagementId)) : `“${f.title}”`)))];
}
