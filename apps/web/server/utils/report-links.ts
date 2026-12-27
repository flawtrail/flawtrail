import { createHash, randomBytes } from "node:crypto";
import { reportLinkEnds, reportLinkState, type ReportLinkFacts, type ReportLinkRules } from "@flawtrail/core";
import { hashPassword, randomGroups, verifyPassword, type OrgSettings, type Prisma } from "@flawtrail/db";
import type { H3Event } from "h3";

// A delivered report by link, for somebody without an account. The address has 256
// random bits after its #, so it never reaches a server, a log or the preview that a
// chat program makes: only the page itself reads it, and sends it on in a POST. Of the
// address and of the password only hashes are kept.

const MINUTE = 60_000;
const hashOf = (token: string) => createHash("sha256").update(token).digest("hex");
/** People leave out the hyphens, or start with a capital. */
const plain = (password: string) => password.toLowerCase().replace(/[^a-z0-9]/g, "");

export const linkRules = (org: Pick<OrgSettings, "reportLinks" | "reportLinkDays">): ReportLinkRules => ({ on: org.reportLinks, days: org.reportLinkDays });

export const LINK_FACTS = { createdBy: { select: { name: true, isActive: true } }, version: { select: { number: true, versionLabel: true, engagementId: true, engagement: { select: { code: true, status: true, lock: true } }, pdfAsset: { select: { path: true, originalName: true } } } } } satisfies Prisma.ReportLinkInclude;
export type LinkRow = Prisma.ReportLinkGetPayload<{ include: typeof LINK_FACTS }>;
const factsOf = (l: LinkRow): ReportLinkFacts => ({ createdAt: l.createdAt, expiresAt: l.expiresAt, endedAt: l.endedAt, status: l.version.engagement.status, makerActive: !!l.createdBy?.isActive });

/** The links to an engagement's report, for whoever may deliver it. There are none while the organisation has them off. */
export async function requireLinks(event: H3Event, id: string) {
  const a = await requireEngagement(event, id, "full");
  const org = await orgSettings();
  if (!org.reportLinks) throw createError({ statusCode: 404, statusMessage: "Sharing reports by link is turned off in Settings." });
  if (a.engagement.lock) deny(lockWords(a.engagement.lock)!);
  if (!a.canSendLetter) deny("Only the engagement lead or reviewer with delivery rights can share the report by link.");
  return { ...a, org };
}

/** A link for the list. Its address and password can't be shown again. */
export const linkForTeam = (l: LinkRow, org: OrgSettings) => ({
  id: l.id,
  version: l.version.number,
  recipient: l.recipient,
  by: l.createdBy?.name ?? "",
  createdAt: l.createdAt.toISOString(),
  endsAt: (l.endedAt ?? reportLinkEnds(l, linkRules(org))).toISOString(),
  state: reportLinkState(factsOf(l), linkRules(org)),
  opened: l.opened,
  firstOpenedAt: l.firstOpenedAt?.toISOString() ?? null,
  lastOpenedAt: l.lastOpenedAt?.toISOString() ?? null,
});

/** The address and the password, which are never seen again after this. */
export async function newLinkSecrets() {
  const token = randomBytes(32).toString("base64url");
  // Twelve characters, about 59 bits. Guessing goes through the limits below.
  const password = randomGroups(3, 4);
  return { token, password, stored: { tokenHash: hashOf(token), passwordHash: await hashPassword(plain(password)) } };
}

/** The link behind an address, when it works right now. */
export async function workingLink(token: string): Promise<LinkRow | null> {
  const [org, link] = await Promise.all([orgSettings(), prisma.reportLink.findUnique({ where: { tokenHash: hashOf(token) }, include: LINK_FACTS })]);
  return link && !link.version.engagement.lock && reportLinkState(factsOf(link), linkRules(org)) === "open" ? link : null;
}

/** The same for one that has ended and one that never was. */
export const linkGone = () => createError({ statusCode: 404, statusMessage: "This link doesn't work. It has ended, or a part of the address is missing." });

/** The link, for whoever has its password as well. Wrong ones count: few from one address, and more for a link from all of them together. */
export async function unlock(event: H3Event, token: string, password: string): Promise<LinkRow> {
  const tries = [await throttle(event, "shared", { limit: 20, windowMs: 10 * MINUTE, lockMs: 10 * MINUTE })];
  const link = await workingLink(token);
  if (!link) throw linkGone();
  tries.push(await throttle(event, `shared:${link.id}`, { limit: 8, windowMs: 15 * MINUTE, lockMs: 15 * MINUTE }));
  tries.push(await throttleKey(`shared:${link.id}`, { limit: 40, windowMs: 60 * MINUTE, lockMs: 60 * MINUTE }));
  if (!(await verifyPassword(link.passwordHash, plain(password)))) {
    await recordActivity(event, { actor: null, action: "report_link_refused", entityType: "engagement", entityId: link.version.engagementId, engagementId: link.version.engagementId, metadata: aboutLink(link) });
    throw createError({ statusCode: 401, statusMessage: "That password isn't right." });
  }
  await Promise.all(tries.map((takeBack) => takeBack()));
  return link;
}

/** For the audit log. */
export const aboutLink = (l: Pick<LinkRow, "id" | "recipient"> & { version: { number: number; engagement: { code: string } } }) => ({ code: l.version.engagement.code, version: l.version.number, link: l.id, recipient: l.recipient });

/** A version's PDF is made when it is delivered. When that went wrong, again. */
export async function askForPdf(engagementId: string, version: number, userId: string | null): Promise<void> {
  const is = (path: string, equals: string | number) => ({ payload: { path: [path], equals } });
  const waiting = await prisma.job.count({ where: { type: "pdf", status: { in: ["queued", "running"] }, AND: [is("engagementId", engagementId), is("version", version)] } });
  if (!waiting) await enqueueJob("pdf", { engagementId, version, attach: true }, userId);
}
