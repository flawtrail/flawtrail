import { normalizeDocument } from "@flawtrail/editor/collab";
import type { H3Event } from "h3";
import { EMPTY_DOC, type DocNode, type SectionRole } from "@flawtrail/core";
import { and, type Db, everything, json, sql, there, type Where } from "@flawtrail/db";
import type { AgentChange } from "./agent-edit";
import { steadyJson } from "./findings";
import { sayError } from "./say";

// The sections of a report: putting one in, what each said before an agent changed it,
// and which of those changes nobody has read yet. Their texts are live (utils/collab.ts).

type Tx = Db;

/** The section of a request, for somebody on the team. With "write", for somebody who may change it. */
export async function requireSection(event: H3Event, need: "full" | "write" = "full") {
  const section = await db.ReportSection.where({ id: param(event) }).select("id", "engagementId", "title", "role").first();
  if (!section) throw sayError(404, "missing.section");
  return { ...(await requireEngagement(event, section.engagementId, need, "That section")), section };
}

const MAX_SECTIONS = 60;

export interface NewSection {
  title: string;
  role?: SectionRole | "";
  content?: DocNode;
}

/** Puts a section in at this place, or at the end. Whoever else wants to add one at the same time waits. */
export async function insertSection(tx: Tx, engagementId: string, { title, role = "", content = EMPTY_DOC }: NewSection, place: (sections: { id: string }[]) => number = (all) => all.length) {
  await tx.run(sql`SELECT 1 FROM "Engagement" WHERE id = ${engagementId} FOR NO KEY UPDATE`);
  const all = await tx.ReportSection.where({ engagementId }).orderBy((r) => r.order.asc()).select("id").all();
  if (all.length >= MAX_SECTIONS) throw sayError(409, "changed.sectionsMax", { max: MAX_SECTIONS });
  const at = place(all);
  const created = await tx.ReportSection.create({ engagementId, title, role, content: json(content), order: at });
  for (const [order, { id }] of [...all.slice(0, at), created, ...all.slice(at)].entries()) there(await tx.ReportSection.where({ id }).updateFirst({ order }));
  return created;
}

type Kind = "before" | "agent" | "restore";

/** Keeps what a section says as a version. `via`: the app or API key that did it in this person's name. */
export async function keepSection(tx: Tx, sectionId: string, kind: Kind, userId: string | null = null, via = "") {
  const s = there(await tx.ReportSection.where({ id: sectionId }).select("title", "content").first());
  const last = await tx.ReportSectionVersion.where({ sectionId }).orderBy((r) => r.number.desc()).select("number", "title", "content").first();
  if (last && kind === "before" && last.title === s.title && steadyJson(normalizeDocument(last.content)) === steadyJson(normalizeDocument(s.content))) return null;
  return tx.ReportSectionVersion.create({ sectionId, number: (last?.number ?? 0) + 1, kind, title: s.title, content: s.content, createdById: userId, via: via.slice(0, 120) });
}

/** What agents, apps and keys changed in the sections of this report that nobody has read yet, by section: the newest of it, and the version from before all of it. */
export async function unreadSections(engagementId: string, tx: Tx = db): Promise<Map<string, AgentChange>> {
  const versions = await tx.ReportSectionVersion.where((r) => r.section.some((re) => and(re.engagementId.eq(engagementId), re.versions.some({ kind: "agent", readAt: null }))))
    .orderBy((r) => r.number.asc())
    .select("sectionId", "number", "kind", "readAt", "createdAt", "createdById", "via")
    .all();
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

export async function namesOf(ids: (string | null)[], tx: Tx = db): Promise<Map<string, string>> {
  const some = [...new Set(ids.filter((x): x is string => !!x))];
  return new Map(some.length ? (await tx.User.where((u) => u.id.in(some)).select("id", "name").all()).map((u) => [u.id, u.name]) : []);
}

/**
 * Whoever delivers the report was told what agents changed in it. `known` is what they were
 * told, by section. Then it counts as read. The engagement has to be locked.
 */
export async function assertSectionsKnown(tx: Tx, engagementId: string, known: Record<string, number>): Promise<void> {
  const unread = await unreadSections(engagementId, tx);
  if ([...unread].some(([id, change]) => (known[id] ?? 0) < change.version)) throw sayError(409, "changed.sections", undefined, { code: "sections" });
  await readSections(tx, (s) => s.engagementId.eq(engagementId));
}

export const readSections = (tx: Tx, section: Where<"ReportSection">, upTo?: number) =>
  tx.ReportSectionVersion.where((r) => and(r.section.some(section), r.kind.eq("agent"), r.readAt.isNull(), upTo !== undefined ? r.number.lte(upTo) : everything())).updateAndCount({ readAt: new Date() });
