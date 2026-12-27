import { LIGHT_WIDTH } from "@flawtrail/core";
import { canHaveLight, hasLight, sniffMime } from "@flawtrail/db";
import type { SessionUser } from "../../utils/auth";

// Serve an uploaded file to a signed-in user, or to the PDF renderer
// holding a valid print token (?pt=). Evidence and images pasted into an
// engagement are different: only people who can see the finding or
// engagement get them (internal evidence: the team only), and the renderer
// only for the engagement it prints. With ?w=1600 it is the light copy of a
// large picture, for looking at, once there is one.
export default defineEventHandler(async (event) => {
  const user = await resolveSessionUser(event);
  const pt = getQuery(event).pt;
  const printing = printedEngagement(typeof pt === "string" ? pt : null);
  if (!user && !printing) {
    throw createError({ statusCode: 401, statusMessage: "Sign in to continue." });
  }
  const asset = await prisma.asset.findUnique({ where: { id: param(event) } });
  // A part of an engagement that is locked away is of no use to anybody without the rest of it.
  if (!asset || asset.kind === "locked") notFound("That file");
  if (asset.kind === "evidence" && !(await mayReadEvidence(asset, user, printing))) notFound("That file");
  if (asset.engagementId && !(await mayReadEngagementImage(asset.engagementId, user, printing))) notFound("That file");
  // Also a file they had made before the right was taken from them.
  if (asset.kind === "docx" && !(user && can(user, "reports.word"))) notFound("That file");
  if ((asset.kind === "pdf" || asset.kind === "docx") && !(user && (await mayReadReport(asset, user)))) notFound("That file");
  // The PDF of a report leaves with the engagement's password. With another password it is another file.
  const lock = asset.kind === "pdf" ? await lockFor(asset) : null;
  const wantsLight = getQuery(event).w === String(LIGHT_WIDTH) && canHaveLight(asset);
  const known = wantsLight && (await hasLight(asset));
  // What belongs to an engagement: a browser asks each time before it shows its own
  // copy, also when somebody else sits at it by now. The rest is the look of things.
  // So does one that wanted a light copy and got the original: there may be one next time.
  const cache = (light: boolean) => {
    const askFirst = !!asset.engagementId || ["evidence", "pdf", "docx"].includes(asset.kind) || (wantsLight && !light);
    return askFirst ? { "Cache-Control": "private, no-cache", ETag: `"${asset.id}${light ? "-light" : lock ? `-${lock.tag}` : ""}"` } : { "Cache-Control": "private, max-age=31536000, immutable" };
  };
  const { ETag: tag } = cache(known);
  if (tag && getHeader(event, "if-none-match") === tag) {
    setResponseHeaders(event, cache(known));
    return sendNoContent(event, 304);
  }
  if (lock) await throttle(event, `pdf:${user!.id}`, { limit: 30, windowMs: 60_000, lockMs: 60_000 });
  const light = known ? await readLightCopy(asset.path) : null;
  const stored = light ?? (await readAsset(asset.path));
  const buf = lock ? await protectPdf(stored, lock.password) : stored;
  const mime = light ? sniffMime(light)! : asset.mime;
  const name = asset.originalName || asset.path.split("/").at(-1)!;
  setResponseHeaders(event, {
    "Content-Type": mime,
    "Content-Length": String(buf.length),
    ...cache(!!light),
    // An SVG opened directly must not run script, nor show a form that looks like ours. Browsers show no PDF in a sandbox.
    "Content-Security-Policy": `default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:; form-action 'none'; base-uri 'none'; frame-ancestors 'self'${asset.mime === "application/pdf" ? "" : "; sandbox"}`,
    "Content-Disposition": contentDisposition(light ? `${name.replace(/\.\w+$/, "")}-${LIGHT_WIDTH}.${mime.split("/")[1]}` : name, asset.kind === "docx" || (asset.mime === "application/pdf" && getQuery(event).download) ? "attachment" : "inline"),
  });
  return buf;
});

async function mayReadEvidence(asset: { id: string; createdById: string | null }, user: SessionUser | null, printing: string | null): Promise<boolean> {
  const uses = await prisma.evidence.findMany({ where: { assetId: asset.id }, select: { internal: true, finding: true } });
  const delivered = async () => [...new Set((await deliveredWith(asset.id)).map((v) => v.engagementId))];
  if (!user) {
    return uses.some((u) => !u.internal && u.finding.engagementId === printing) || (await delivered()).some((id) => id === printing);
  }
  const inbox = { evidence: { some: { assetId: asset.id } } };
  const reports = await prisma.inboxItem.count({ where: inbox });
  if (reports && (await prisma.inboxItem.count({ where: { AND: [inbox, inboxScope(user)] } }))) return true;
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
    const engagement = await prisma.engagement.findUnique({ where: { id } });
    if (engagement && (await engagementAccessFor(user, engagement))) return true;
  }
  // Just uploaded, not attached yet: only the uploader.
  return !uses.length && !reports && !inReports.length && asset.createdById === user.id;
}

/** Images pasted into a finding or report section: whoever can open the engagement, and its print renderer. */
async function mayReadEngagementImage(engagementId: string, user: SessionUser | null, printing: string | null): Promise<boolean> {
  if (!user) return printing === engagementId;
  const engagement = await prisma.engagement.findUnique({ where: { id: engagementId } });
  return !!engagement && !!(await engagementAccessFor(user, engagement));
}

/** A delivered version's PDF: anyone who can open the engagement. Any other file made of a report: whoever asked for it. */
async function mayReadReport(asset: { id: string; createdById: string | null }, user: SessionUser): Promise<boolean> {
  const versions = await prisma.reportVersion.findMany({ where: { pdfAssetId: asset.id }, select: { engagement: true } });
  for (const v of versions) if (await engagementAccessFor(user, v.engagement)) return true;
  return asset.createdById === user.id;
}
