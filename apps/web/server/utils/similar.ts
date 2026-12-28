import { NARRATIVE_KEYS, REUSED_PARTS, findingRef, reusableText, similarity, titleWords, writtenParts, type DocNode, type NarrativeField, type SimilarFacts } from "@flawtrail/core";
import { always, and, or, there, type Where, contains, nothing } from "@flawtrail/db";
import type { SessionUser } from "./auth";

// Found before: findings about the same thing in other engagements, and their
// text to start from. Only of engagements this person sees all of, as anywhere
// else: a tester who isn't on another customer's team never learns of it here.

const CANDIDATES = 300;
const SHOWN = 4;

/** Findings people have written, in the other engagements this person sees all of. */
const earlierScope =
  (user: SessionUser, engagementId: string): Where<"Finding"> =>
  (f) =>
    and(
      f.engagement.some((e) => and(fullScope(user)(e), e.id.neq(engagementId))),
      f.number.isNotNull(),
      f.state.notIn(["triage", "dismissed"]),
      or(f.status.isNull(), f.status.neq("false_positive")),
    );

export async function similarFindings(user: SessionUser, engagement: { id: string; customerId: string | null; language: string }, about: SimilarFacts) {
  const groups = (await db.SynonymGroup.orderBy((s) => s.createdAt.asc()).select("terms").all()).map((g) => g.terms);
  const words = [...titleWords(about.title)].slice(0, 12);
  const terms = [...new Set([...words, ...(await searchTerms(about.title)).flatMap((v) => [...titleWords(v)])])].slice(0, 40);
  const like: Where<"Finding"> = (f) => or(...terms.map((w) => contains(f.title, w)), about.cwe ? f.cwe.eq(about.cwe) : nothing(), about.templateId ? f.templateId.eq(about.templateId) : nothing());
  const candidates = await db.Finding.where(earlierScope(user, engagement.id))
    .where(like)
    .orderBy([(f) => f.createdAt.desc(), (f) => f.id.asc()])
    .limit(CANDIDATES)
    .select("id", "title", "cwe", "systemId", "templateId")
    .all();
  const best = candidates
    .map((f) => ({ id: f.id, score: similarity(about, f, groups) }))
    .filter((f) => f.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, SHOWN);
  if (!best.length) return [];
  const rows = await db.Finding.where((fi) => fi.id.in(best.map((f) => f.id)))
    .include("engagement", (e) => always(e.select("id", "code", "title", "language", "customerId").include("customer", (c) => c.select("name"))))
    .include("system", (s) => s.select("id", "name"))
    .all();
  return best.flatMap(({ id }) => {
    const f = rows.find((r) => r.id === id);
    if (!f) return [];
    return {
      id: f.id,
      ref: findingRef(f.number!, f.engagement.code),
      title: f.title,
      severity: f.severity,
      status: f.status,
      engagement: { id: f.engagement.id, code: f.engagement.code, title: f.engagement.title },
      system: f.system,
      sameSystem: !!about.systemId && f.systemId === about.systemId,
      /** Whose it is, when that is somebody else: their name can be in the text. */
      customer: f.engagement.customerId === engagement.customerId ? null : (f.engagement.customer?.name ?? "Your own organisation"),
      /** What it is written in, when that is another language than this report. */
      language: f.engagement.language === engagement.language ? null : f.engagement.language,
      date: (f.releasedAt ?? f.createdAt).toISOString(),
      fixedAt: f.status === "resolved" ? (f.resolvedAt?.toISOString() ?? null) : null,
      parts: writtenParts(f).filter((k) => (REUSED_PARTS as readonly NarrativeField[]).includes(k)),
    };
  });
}

/** What an earlier finding gives a new one. Not its steps, addresses, rating or proof: those are of the other test. */
export async function earlierText(user: SessionUser, engagementId: string, from: string) {
  const f = await db.Finding.where(earlierScope(user, engagementId)).where({ id: from }).first();
  if (!f) throw createError({ statusCode: 400, statusMessage: "That finding doesn't exist, or you don't have access to it." });
  await collabRooms.flush(`finding:${from}`);
  const { cwe, owasp, references, tags, ...text } = there(await db.Finding.where({ id: from }).select("cwe", "owasp", "references", "tags", "description", "impact", "recommendation").first());
  const narrative = Object.fromEntries(NARRATIVE_KEYS.map((k) => [k, null])) as Record<NarrativeField, DocNode | null>;
  for (const k of REUSED_PARTS) narrative[k] = reusableText(text[k] as DocNode | null);
  return { cwe, owasp, references, tags, narrative };
}
