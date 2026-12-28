import { normalizeDocument } from "@flawtrail/editor/collab";
import type { H3Event } from "h3";
import type { DocNode } from "@flawtrail/core";
import type { Prisma } from "@flawtrail/db";
import type { AgentChange } from "./agent-edit";
import { steadyJson } from "./findings";
import { sayError } from "./say";

// The sections of a report: putting one in, what each said before an agent changed it,
// and which of those changes nobody has read yet. Their texts are live (utils/collab.ts).

type Tx = Prisma.TransactionClient;

/** The section of a request, for somebody on the team. With "write", for somebody who may change it. */
export async function requireSection(event: H3Event, need: "full" | "write" = "full") {
  const section = await prisma.reportSection.findUnique({ where: { id: param(event) }, select: { id: true, engagementId: true, title: true } });
  if (!section) throw sayError(404, "missing.section");
  return { ...(await requireEngagement(event, section.engagementId, need, "That section")), section };
}

const MAX_SECTIONS = 60;

/** Puts a section in at this place, or at the end. Whoever else wants to add one at the same time waits. */
export async function insertSection(tx: Tx, engagementId: string, title: string, content: DocNode, place: (sections: { id: string }[]) => number = (all) => all.length) {
  await tx.$queryRaw`SELECT 1 FROM "Engagement" WHERE id = ${engagementId} FOR NO KEY UPDATE`;
  const all = await tx.reportSection.findMany({ where: { engagementId }, orderBy: { order: "asc" }, select: { id: true } });
  if (all.length >= MAX_SECTIONS) throw sayError(409, "changed.sectionsMax", { max: MAX_SECTIONS });
  const at = place(all);
  const created = await tx.reportSection.create({ data: { engagementId, title, content: content as object, order: at } });
  for (const [order, { id }] of [...all.slice(0, at), created, ...all.slice(at)].entries()) await tx.reportSection.update({ where: { id }, data: { order } });
  return created;
}

type Kind = "before" | "agent" | "restore";

/** Keeps what a section says as a version. `via`: the app or API key that did it in this person's name. */
export async function keepSection(tx: Tx, sectionId: string, kind: Kind, userId: string | null = null, via = "") {
  const s = await tx.reportSection.findUniqueOrThrow({ where: { id: sectionId }, select: { title: true, content: true } });
  const last = await tx.reportSectionVersion.findFirst({ where: { sectionId }, orderBy: { number: "desc" }, select: { number: true, title: true, content: true } });
  if (last && kind === "before" && last.title === s.title && steadyJson(normalizeDocument(last.content)) === steadyJson(normalizeDocument(s.content))) return null;
  return tx.reportSectionVersion.create({ data: { sectionId, number: (last?.number ?? 0) + 1, kind, title: s.title, content: s.content as object, createdById: userId, via: via.slice(0, 120) } });
}

/** What agents, apps and keys changed in the sections of this report that nobody has read yet, by section: the newest of it, and the version from before all of it. */
export async function unreadSections(engagementId: string, tx: Tx = prisma): Promise<Map<string, AgentChange>> {
  const versions = await tx.reportSectionVersion.findMany({
    where: { section: { engagementId, versions: { some: { kind: "agent", readAt: null } } } },
    orderBy: { number: "asc" },
    select: { sectionId: true, number: true, kind: true, readAt: true, createdAt: true, createdById: true, via: true },
  });
  const names = await namesOf(versions.map((v) => v.createdById), tx);
  const out = new Map<string, AgentChange>();
  const before = new Map<string, number>();
  for (const v of versions) {
    if (v.kind === "agent" && !v.readAt) {
      out.set(v.sectionId, { version: v.number, since: out.get(v.sectionId)?.since ?? before.get(v.sectionId) ?? 0, by: names.get(v.createdById ?? "") ?? "", via: v.via, at: v.createdAt.toISOString() });
    }
    before.set(v.sectionId, v.number);
  }
  return out;
}

export async function namesOf(ids: (string | null)[], tx: Tx = prisma): Promise<Map<string, string>> {
  const some = [...new Set(ids.filter((x): x is string => !!x))];
  return new Map(some.length ? (await tx.user.findMany({ where: { id: { in: some } }, select: { id: true, name: true } })).map((u) => [u.id, u.name]) : []);
}

/**
 * Whoever delivers the report was told what agents changed in it. `known` is what they were
 * told, by section. Then it counts as read. The engagement has to be locked.
 */
export async function assertSectionsKnown(tx: Tx, engagementId: string, known: Record<string, number>): Promise<void> {
  const unread = await unreadSections(engagementId, tx);
  if ([...unread].some(([id, change]) => (known[id] ?? 0) < change.version)) throw sayError(409, "changed.sections", undefined, { code: "sections" });
  await readSections(tx, { engagementId });
}

export const readSections = (tx: Tx, section: Prisma.ReportSectionWhereInput, upTo?: number) => tx.reportSectionVersion.updateMany({ where: { section, kind: "agent", readAt: null, ...(upTo !== undefined && { number: { lte: upTo } }) }, data: { readAt: new Date() } });
