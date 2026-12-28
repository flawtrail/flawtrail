import { NARRATIVE_KEYS, REUSED_PARTS, findingRef, reusableText, similarity, titleWords, writtenParts, type DocNode, type NarrativeField, type SimilarFacts } from "@flawtrail/core";
import type { Prisma } from "@flawtrail/db";
import type { SessionUser } from "./auth";

// Found before: findings about the same thing in other engagements, and their
// text to start from. Only of engagements this person sees all of, as anywhere
// else: a tester who isn't on another customer's team never learns of it here.

const CANDIDATES = 300;
const SHOWN = 4;

/** Findings people have written, in the other engagements this person sees all of. */
const earlierScope = (user: SessionUser, engagementId: string): Prisma.FindingWhereInput => ({
  engagement: { is: { AND: [fullScope(user), { id: { not: engagementId } }] } },
  number: { not: null },
  state: { notIn: ["triage", "dismissed"] },
  OR: [{ status: null }, { status: { not: "false_positive" } }],
});

export async function similarFindings(user: SessionUser, engagement: { id: string; customerId: string | null; language: string }, about: SimilarFacts) {
  const groups = (await prisma.synonymGroup.findMany({ select: { terms: true }, orderBy: { createdAt: "asc" } })).map((g) => g.terms);
  const words = [...titleWords(about.title)].slice(0, 12);
  const terms = [...new Set([...words, ...(await searchTerms(about.title)).flatMap((v) => [...titleWords(v)])])].slice(0, 40);
  const candidates = await prisma.finding.findMany({
    where: {
      AND: [
        earlierScope(user, engagement.id),
        {
          OR: [
            ...terms.map((w) => ({ title: { contains: w, mode: "insensitive" as const } })),
            ...(about.cwe ? [{ cwe: about.cwe }] : []),
            ...(about.templateId ? [{ templateId: about.templateId }] : []),
          ],
        },
      ],
    },
    orderBy: [{ createdAt: "desc" }, { id: "asc" }],
    take: CANDIDATES,
    select: { id: true, title: true, cwe: true, systemId: true, templateId: true },
  });
  const best = candidates
    .map((f) => ({ id: f.id, score: similarity(about, f, groups) }))
    .filter((f) => f.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, SHOWN);
  if (!best.length) return [];
  const rows = await prisma.finding.findMany({
    where: { id: { in: best.map((f) => f.id) } },
    include: { engagement: { select: { id: true, code: true, title: true, language: true, customerId: true, customer: { select: { name: true } } } }, system: { select: { id: true, name: true } } },
  });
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
  const f = await prisma.finding.findFirst({ where: { AND: [earlierScope(user, engagementId), { id: from }] } });
  if (!f) throw createError({ statusCode: 400, statusMessage: "That finding doesn't exist, or you don't have access to it." });
  await collabRooms.flush(`finding:${from}`);
  const { cwe, owasp, references, tags, ...text } = await prisma.finding.findUniqueOrThrow({ where: { id: from }, select: { cwe: true, owasp: true, references: true, tags: true, description: true, impact: true, recommendation: true } });
  const narrative = Object.fromEntries(NARRATIVE_KEYS.map((k) => [k, null])) as Record<NarrativeField, DocNode | null>;
  for (const k of REUSED_PARTS) narrative[k] = reusableText(text[k] as DocNode | null);
  return { cwe, owasp, references, tags, narrative };
}
