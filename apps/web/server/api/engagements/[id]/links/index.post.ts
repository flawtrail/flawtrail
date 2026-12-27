import { z } from "zod";
import { publicOrigin } from "@flawtrail/db";

// A link to one delivered version, for somebody without an account. The address and the
// password are in this answer and nowhere else.
const body = z.object({
  version: z.number().int().min(1),
  recipient: z.string().trim().min(1, "Write who the link is for.").max(120),
  /** When it stops working. */
  until: z.iso.datetime(),
});

const DAY = 86_400_000;

export default defineEventHandler(async (event) => {
  const id = param(event);
  const { user, engagement: e, org } = await requireLinks(event, id);
  const b = await readValid(event, body);
  const expiresAt = new Date(b.until);
  const ahead = expiresAt.getTime() - Date.now();
  if (ahead <= 0) throw createError({ statusCode: 400, statusMessage: "Choose a day that isn't over." });
  // People choose a day, and that one lasts until it is over where they are.
  if (ahead > (org.reportLinkDays + 1) * DAY) throw createError({ statusCode: 400, statusMessage: `A link can work for ${org.reportLinkDays === 1 ? "one day" : `${org.reportLinkDays} days`} at most.` });
  const version = await prisma.reportVersion.findUnique({ where: { engagementId_number: { engagementId: id, number: b.version } }, select: { id: true, kind: true, pdfAssetId: true } });
  if (version?.kind !== "delivery") notFound("That version");
  if (e.status !== "delivered" && e.status !== "closed") throw createError({ statusCode: 409, statusMessage: "The report is being worked on again. Deliver it first." });
  await throttle(event, `report-link:${user.id}`, { limit: 30, windowMs: 10 * 60_000, lockMs: 10 * 60_000 });
  const { token, password, stored } = await newLinkSecrets();
  const link = await prisma.reportLink.create({ data: { ...stored, versionId: version.id, recipient: b.recipient, createdById: user.id, expiresAt }, include: LINK_FACTS });
  if (!version.pdfAssetId) await askForPdf(id, b.version, user.id);
  await recordActivity(event, { actor: user, action: "made_report_link", entityType: "engagement", entityId: id, engagementId: id, metadata: { ...aboutLink(link), until: b.until } });
  return { link: linkForTeam(link, org), origin: publicOrigin(), path: `/shared#${token}`, password };
});
