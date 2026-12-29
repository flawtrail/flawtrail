import { NARRATIVE_FIELDS, findingRef, storedEnding, walk, writeFinding, type DocNode, type EvidenceKind } from "@flawtrail/core";
import { and, or } from "@flawtrail/db";

const MAX_BYTES = 500 * 1024 * 1024;

// The team's findings as Markdown files, with their pictures and evidence, in
// a ZIP. The import in any Flawtrail reads it back (docs/MARKDOWN-FINDINGS.md).
export default defineEventHandler(async (event) => {
  askedForByPerson(event);
  const id = param(event);
  const { user, engagement } = await requireEngagement(event, id, "full");
  await throttle(event, `export-findings:${user.id}`, { limit: 10, windowMs: 60_000, lockMs: 60_000 });
  const findings = await db.Finding.where((f) => and(f.engagementId.eq(id), f.number.isNotNull(), f.state.neq("dismissed")))
    .orderBy((f) => f.number.asc())
    .include("system", (s) => s.select("key"))
    .include("evidence", (e) => e.orderBy([(ev) => ev.order.asc(), (ev) => ev.createdAt.asc()]).include("asset"))
    .all();
  if (!findings.length) throw createError({ statusCode: 404, statusMessage: "There are no findings to download yet." });

  const docsOf = (f: (typeof findings)[number]) => NARRATIVE_FIELDS.map(({ key }) => f[key] as DocNode | null);
  const pictureIds = new Set<string>();
  for (const f of findings) for (const doc of docsOf(f)) walk(doc, (n) => void (n.type === "figure" && n.attrs?.assetId && pictureIds.add(String(n.attrs.assetId))));
  // A write-up can name any upload. Only what belongs here goes along.
  const pictures = new Map((await db.Asset.where((a) => and(a.id.in([...pictureIds]), a.kind.eq("image"), or(a.engagementId.eq(id), a.engagementId.isNull()))).all()).map((a) => [a.id, a]));

  const files: { path: string; data: Buffer }[] = [];
  let size = 0;
  const add = (path: string, data: Buffer) => {
    size += data.length;
    if (size > MAX_BYTES) throw createError({ statusCode: 413, statusMessage: "The findings and their evidence are larger than 500 MB, which is the limit for one download." });
    files.push({ path, data });
  };
  /** The path of an upload in the ZIP, seen from a finding, or null when its file is gone. */
  const addUpload = async (asset: { id: string; path: string; mime: string; originalName: string }, name: string) => {
    const path = `evidence/${name}.${storedEnding(asset.mime, asset.originalName)}`;
    const data = await readAsset(asset.path).catch((e) => {
      // A storage that doesn't answer is no reason to leave evidence out without a word.
      if (e.statusCode === 404) return null;
      throw e;
    });
    if (!data) return null;
    add(path, data);
    return `../${path}`;
  };

  for (const f of findings) {
    const name = findingRef(f.number!, engagement.code).replace(/[^\w-]+/g, "-");
    const inText = new Map<string, string | null>();
    for (const doc of docsOf(f)) {
      const ids: string[] = [];
      walk(doc, (n) => void (n.type === "figure" && n.attrs?.assetId && ids.push(String(n.attrs.assetId))));
      for (const assetId of ids) {
        const asset = pictures.get(assetId);
        if (asset && !inText.has(assetId)) inText.set(assetId, await addUpload(asset, `${name}-text-${inText.size + 1}`));
      }
    }
    const evidence = [];
    for (const [i, e] of f.evidence.entries()) {
      const file = e.asset ? await addUpload(e.asset, `${name}-${i + 1}`) : null;
      if (file || e.request || e.response || e.body) evidence.push({ kind: e.kind as EvidenceKind, caption: e.caption, request: e.request, response: e.response, body: e.body, file: file ?? "", internal: e.internal });
    }
    const [description, impact, steps, recommendation] = docsOf(f) as [DocNode | null, DocNode | null, DocNode | null, DocNode | null];
    const { title, severity, cvssVector, cwe, owasp, affected, references, tags } = f;
    const text = writeFinding({ ref: findingRef(f.number!, engagement.code), title, severity, cvssVector, cwe, owasp, affected, references, tags, system: f.system?.key ?? "", description, impact, steps, recommendation, evidence }, (assetId) => inText.get(assetId) ?? null);
    add(`findings/${name}.md`, Buffer.from(text, "utf8"));
  }

  await recordActivity(event, { actor: user, action: "exported_findings", entityType: "engagement", entityId: id, engagementId: id, metadata: { findings: findings.length, files: files.length } });
  const fileName = `${engagement.code.replace(/[^\w-]+/g, "-")}-findings.zip`;
  setResponseHeaders(event, { "content-type": "application/zip", "content-disposition": `attachment; filename="${fileName}"`, "cache-control": "no-store" });
  return zip(files);
});
