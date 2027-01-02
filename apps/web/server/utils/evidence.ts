import { EVIDENCE_KINDS, fileShape, findingRef, mayBeCalled } from "@flawtrail/core";
import { always, count, holds, type Row, there, type Where } from "@flawtrail/db";
import type { H3Event } from "h3";
import { z } from "zod";
import type { FindingAccess } from "./access";
import type { ActivityInput } from "./activity";
import type { SessionUser } from "./auth";

/** The start of a text file, for looking at. The rest comes with the download. */
export const TEXT_SHOWN = 65_536;
/** Of a stored file, for its name and size next to the evidence. */
export const FILE_FACTS = ["width", "height", "originalName", "size", "mime"] as const;
type FileFacts = { originalName: string; size: number; mime: string };
export const fileOf = (asset: FileFacts | null) => asset && { name: asset.originalName, size: asset.size, shape: fileShape(asset.mime) };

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
  const assets = new Map(ids.length ? (await db.Asset.where((a) => a.id.in(ids)).select("id", "kind", "mime", "createdById").all()).map((a) => [a.id, a]) : []);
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

const aboutFinding = (f: Pick<Row<"Finding">, "id" | "engagementId" | "systemId">) => ({ entityType: "finding" as const, entityId: f.id, engagementId: f.engagementId, findingId: f.id, systemId: f.systemId });
type InActivity = Pick<Row<"Finding">, "id" | "engagementId" | "systemId" | "number" | "title">;
/** What the activity says when evidence was changed. */
export const evidenceChanged = (f: InActivity, fields: string[]): Omit<ActivityInput, "actor"> => ({ ...aboutFinding(f), action: "edited_finding", metadata: { number: f.number, title: f.title, evidence: fields } });
const calledWhat = (e: { caption: string; asset: { originalName: string } | null }) => (e.caption || e.asset?.originalName || "").slice(0, 200);
/** And when it was removed: what it was, by its caption or its file. */
export const evidenceRemoved = (f: InActivity, e: { kind: string; caption: string; asset: { originalName: string } | null }): Omit<ActivityInput, "actor"> => ({ ...aboutFinding(f), action: "removed_evidence", metadata: { number: f.number, title: f.title, kind: e.kind, what: calledWhat(e) } });
/** And when a tool fetched what is in it. */
export const evidenceFetched = (f: InActivity, e: { id: string; caption: string; asset: { originalName: string } | null }): Omit<ActivityInput, "actor"> => ({ ...aboutFinding(f), action: "fetched_evidence", metadata: { number: f.number, title: f.title, evidence: e.id, what: calledWhat(e) } });

// ---------------------------------------------------------------------------
// Who may read a file

/** The file of a piece of evidence, for whoever can see one that has it. `printing`: the engagement that the PDF renderer prints. */
export async function mayReadEvidence(asset: { id: string; createdById: string | null }, user: SessionUser | null, printing: string | null): Promise<boolean> {
  const uses = await db.Evidence.where({ assetId: asset.id }).select("internal").include("finding").all();
  const delivered = async () => [...new Set((await deliveredWith(asset.id)).map((v) => v.engagementId))];
  if (!user) {
    return uses.some((u) => !u.internal && u.finding.engagementId === printing) || (await delivered()).some((id) => id === printing);
  }
  const inbox: Where<"InboxItem"> = (i) => i.evidence.some({ assetId: asset.id });
  const reports = await count(db.InboxItem.where(inbox));
  if (reports && (await count(db.InboxItem.where(inbox).where(inboxScope(user))))) return true;
  for (const u of uses) {
    const a = await findingAccessFor(user, u.finding);
    if (a && (a.view === "full" || !u.internal)) return true;
  }
  // A delivered report is read whole and stays as it was: whoever may open it
  // sees the evidence printed in it, also on findings for other systems in the
  // engagement, and also when the picture on the finding was replaced since. Not
  // when the testers made it internal afterwards.
  const inReports = await delivered();
  for (const id of inReports) {
    if (uses.some((u) => u.internal && u.finding.engagementId === id)) continue;
    const engagement = await db.Engagement.first({ id });
    if (engagement && (await engagementAccessFor(user, engagement))) return true;
  }
  // Just uploaded, not attached yet: only the uploader.
  return !uses.length && !reports && !inReports.length && asset.createdById === user.id;
}

/** Somebody takes the file of a piece of evidence with them. Looking at a picture isn't that. */
export async function evidenceTaken(event: H3Event, user: SessionUser, asset: Pick<Row<"Asset">, "id" | "originalName">): Promise<void> {
  askedForByPerson(event);
  const uses = await db.Evidence.where({ assetId: asset.id }).orderBy((e) => e.createdAt.asc()).include("finding").all();
  // The finding they have it from: the same file can be on one that they may not know of.
  let at: InActivity | null = null;
  for (const u of uses) if (!at && (await findingAccessFor(user, u.finding))) at = u.finding;
  const what = asset.originalName.slice(0, 200);
  await recordActivity(event, { actor: user, action: "downloaded_evidence", ...(at ? { ...aboutFinding(at), metadata: { number: at.number, title: at.title, what } } : { entityType: "asset", entityId: asset.id, metadata: { name: what } }) });
}

/** What a file is called for people. One that isn't a picture or a PDF keeps an ending that fits it, because its name is all that says what it is. */
export async function renameEvidence(id: string, name: string): Promise<void> {
  const { mime } = there(await db.Asset.where({ id }).select("mime").first());
  if (!mayBeCalled(mime, name)) throw createError({ statusCode: 400, statusMessage: `fileName: ${name.slice(-80)} doesn't fit this file. Keep the ending it was sent with.` });
  there(await db.Asset.where({ id }).updateFirst({ originalName: name }));
}

// ---------------------------------------------------------------------------
// Replacing a picture by one with parts blacked out

/** The delivered reports with this file in them, as evidence. An id that somebody typed into a text doesn't count: this decides who may read it. */
export async function deliveredWith(assetId: string): Promise<{ engagementId: string; number: number; versionLabel: string }[]> {
  return db.ReportVersion.where((v) => holds(v.data, { findings: [{ evidence: [{ assetId }] }] })).orderBy((v) => v.createdAt.asc()).select("engagementId", "number", "versionLabel").all();
}

/** A picture on a finding, for whoever may change it there. */
export async function requirePicture(event: H3Event): Promise<{ evidence: Row<"Evidence"> & { assetId: string }; access: FindingAccess & { user: SessionUser } }> {
  const evidence = await db.Evidence.first({ id: param(event) });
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
    db.Evidence.where({ assetId }).select("id", "retestId").include("finding").all(),
    db.InboxEvidence.where({ assetId }).select("id", "itemId").include("item", (i) => always(i.select("id").include("finding"))).all(),
  ]);
  const mine = new Set((await db.InboxItem.where((i) => i.id.in(reports.map((r) => r.itemId))).where(inboxScope(user)).select("id").all()).map((i) => i.id));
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
  const codes = new Map((await db.Engagement.where((e) => e.id.in(findings.map((f) => f.engagementId))).select("id", "code").all()).map((e) => [e.id, e.code]));
  return [...new Set(findings.map((f) => (f.number ? findingRef(f.number, codes.get(f.engagementId)) : `“${f.title}”`)))];
}
