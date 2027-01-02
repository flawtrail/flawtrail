import { fileShape, type FileShape } from "@flawtrail/core";
import { hasLight, sniffMime, and, type CollectionRowOf, type Db, type Row, there } from "@flawtrail/db";
import { decodeText } from "@flawtrail/plugin-kit";
import type { z } from "zod";
import type { AgentAudit } from "./agent";
import type { agentEvidencePatchSchema, agentEvidenceQuery } from "./agent-tools";
import type { SessionUser } from "./auth";

// Evidence, for agents and tools: reading one piece whole, and correcting or
// removing what they added themselves, until a person checks the finding.

/** The largest picture an agent gets as it is. A larger one is only read as its light copy. */
const PICTURE_MAX = 3.5 * 1024 * 1024;

const withFinding = db.Evidence.fragment((e) => e.include("asset").include("finding"));
type Piece = CollectionRowOf<ReturnType<typeof withFinding>>;

async function evidenceFor(agent: SessionUser, id: string, right?: "findings"): Promise<Piece> {
  const e = await db.Evidence.where({ id }).with(withFinding).first();
  if (!e) throw sayError(404, "missing.evidence");
  await agentEngagement(agent, e.finding.engagementId, right, "That evidence");
  return e;
}

const unchecked = (f: { state: string; releasedAt: Date | null }) => !f.releasedAt && UNCHECKED_STATES.includes(f.state);
/** Whether an agent can change or remove it: its own, until the finding is in review. */
export const canCorrect = (agent: SessionUser, f: { state: string; releasedAt: Date | null }, e: { createdById: string | null; tokenId: string | null }): boolean => agentMay(agent, "findings") && unchecked(f) && isFrom(agent, { authorId: e.createdById, tokenId: e.tokenId });

// ---------------------------------------------------------------------------
// Reading

const NOT_READ: Partial<Record<FileShape, string>> = {
  pdf: "A PDF can't be read here. Ask a person what is in it.",
  capture: "A network capture can't be read here. Ask a person what is in it.",
  unknown: "This file can't be read here. Ask a person what is in it.",
};

async function pictureFor(asset: Row<"Asset">): Promise<{ picture: { mimeType: string; data: string } } | { message: string }> {
  const light = (await hasLight(asset)) ? await readLightCopy(asset.path) : null;
  const file = light ?? (asset.size <= PICTURE_MAX ? await readAsset(asset.path) : null);
  if (!file) return { message: "This picture is large, and a smaller copy of it is being made. Read it again in a minute." };
  return { picture: { mimeType: light ? sniffMime(light)! : asset.mime, data: file.toString("base64") } };
}

/** One piece of evidence with what is in it: its text from `from` on, or its picture. */
export async function readEvidence(agent: SessionUser, id: string, { from, limit }: z.infer<typeof agentEvidenceQuery>) {
  const e = await evidenceFor(agent, id);
  const shape = e.asset && fileShape(e.asset.mime);
  const texts = {
    ...(e.kind === "http" && { request: e.request, response: e.response }),
    ...((e.body || e.kind === "text" || e.kind === "note") && { body: e.body }),
    ...(shape === "text" && { fileText: decodeText(await readAsset(e.asset!.path)) }),
  };
  const longest = Math.max(0, ...Object.values(texts).map((t) => t.length));
  const next = from + limit < longest ? from + limit : null;
  return {
    id: e.id,
    findingId: e.findingId,
    kind: e.kind,
    caption: e.caption,
    internal: e.internal,
    createdAt: e.createdAt.toISOString(),
    canUpdate: canCorrect(agent, e.finding, e),
    file: fileOf(e.asset),
    ...Object.fromEntries(Object.entries(texts).map(([k, t]) => [k, t.slice(from, from + limit)])),
    /** Send it as from to read on. Null: this was all of it. */
    next,
    ...(next !== null && { message: `There is more: the longest text has ${longest} characters. Read on with from: ${next}.` }),
    ...(shape === "picture" && (await pictureFor(e.asset!))),
    ...(shape && NOT_READ[shape] && { message: NOT_READ[shape] }),
    audit: evidenceFetched(e.finding, e) satisfies AgentAudit,
  };
}

// ---------------------------------------------------------------------------
// Correcting and removing

/** Evidence this agent added, on a finding nobody has checked. */
async function ownEvidence(agent: SessionUser, id: string) {
  const e = await evidenceFor(agent, id, "findings");
  const person = writerOf(agent);
  if (!isFrom(agent, { authorId: e.createdById, tokenId: e.tokenId })) throw sayError(403, "agent.evidence.notYours");
  if (e.finding.state === "dismissed") throw sayError(409, "agent.evidence.dismissed");
  if (!unchecked(e.finding)) throw sayError(409, "agent.evidence.checked");
  if (person && !(await findingAccessFor(person, e.finding))?.canEdit) throw sayError(403, "agent.evidence.mayNot", { name: person.name });
  return { evidence: e, author: person ?? agent, as: person && { actor: person } };
}

/** Only while nobody has checked the finding, also when somebody sends it to review in the same moment. */
const whileUnchecked = <T>(findingId: string, author: SessionUser, work: (tx: Db) => Promise<T>) =>
  db.transaction(async (tx) => {
    const count = await tx.Finding.where((f) => and(f.id.eq(findingId), UNCHECKED(f))).updateAndCount({ lastEditedAt: new Date(), lastEditedById: author.id });
    if (!count) throw sayError(409, "agent.evidence.movedOn");
    return work(tx);
  });

/** What each kind has, apart from a caption. */
const HAS: Record<string, readonly ("request" | "response" | "body")[]> = { http: ["request", "response", "body"], text: ["body"], note: ["body"], file: ["body"], image: [] };

export async function updateEvidence(agent: SessionUser, id: string, { position, ...patch }: z.infer<typeof agentEvidencePatchSchema>) {
  const { evidence: e, author, as } = await ownEvidence(agent, id);
  for (const k of ["request", "response", "body"] as const) if (patch[k] !== undefined && !HAS[e.kind]?.includes(k)) throw sayError(400, "agent.evidence.noField", { field: k, kind: e.kind });
  const after = { ...e, ...patch };
  if (e.kind === "http" && !after.request.trim() && !after.response.trim()) throw sayError(400, "agent.evidence.httpNeeds");
  if ((e.kind === "text" || e.kind === "note") && !after.body.trim()) throw sayError(400, "agent.evidence.bodyNeeds");
  await whileUnchecked(e.findingId, author, async (tx) => {
    if (!(await tx.Evidence.where({ id }).select("id").updateFirst(patch))) throw sayError(404, "missing.evidence");
    if (position === undefined) return;
    const all = await tx.Evidence.where({ findingId: e.findingId }).orderBy([(e) => e.order.asc(), (e) => e.createdAt.asc()]).select("id", "order").all();
    const others = all.filter((x) => x.id !== id);
    others.splice(position - 1, 0, all.find((x) => x.id === id)!);
    for (const [i, x] of others.entries()) if (x.order !== i + 1) there(await tx.Evidence.where({ id: x.id }).updateFirst({ order: i + 1 }));
  });
  const changed = [...Object.keys(patch), ...(position === undefined ? [] : ["order"])];
  return { evidenceId: id, findingId: e.findingId, changed, audit: { ...evidenceChanged(e.finding, changed), ...as } satisfies AgentAudit };
}

export async function removeOwnEvidence(agent: SessionUser, id: string) {
  const { evidence: e, author, as } = await ownEvidence(agent, id);
  await whileUnchecked(e.findingId, author, async (tx) => {
    const count = await tx.Evidence.where({ id }).deleteAndCount();
    if (!count) throw sayError(404, "missing.evidence");
  });
  await clearEvidenceFiles([e.assetId]);
  return { evidenceId: id, findingId: e.findingId, removed: true, audit: { ...evidenceRemoved(e.finding, e), ...as } satisfies AgentAudit };
}
