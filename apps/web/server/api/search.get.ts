import { z } from "zod";
import { findingRef, isAway } from "@flawtrail/core";
import { Prisma } from "@flawtrail/db";

const query = z.object({ q: z.string().trim().min(2).max(200) });
const LIMIT = 8;
const CANDIDATES = 400;

/** "sql inj" → "sql:* & inj:*" (prefix match on every word), any of the variants; null when nothing searchable is left. */
function tsQuery(variants: string[]): string | null {
  const all = variants.map((q) => q.match(/[\p{L}\p{N}]+/gu)?.slice(0, 8).map((w) => `${w}:*`).join(" & ")).filter(Boolean);
  return all.length ? all.map((v) => `(${v})`).join(" | ") : null;
}

// The command palette's search: findings, engagements, systems and finding
// templates, each limited to what the person may open. Owners only ever get
// released findings and never their QA state.
export default defineEventHandler(async (event) => {
  const user = await requireUser(event);
  const { q } = queryValid(event, query);
  const variants = await searchTerms(q);
  const likes = variants.map((v) => `%${v.replace(/[\\%_]/g, (c) => `\\${c}`)}%`);
  const cwe = /^(cwe-?)?(\d{1,6})$/i.exec(q)?.[2] ?? null;
  const ts = tsQuery(variants);
  const refMatch = /^(?:([A-Z][A-Z0-9]{1,9}-\d{2}-\d{3,4})-)?F-?(\d{1,4})$/i.exec(q);

  // Candidate ids by full text (same expression as finding_search_idx) and
  // plain matches. The rows are read through the access scope once more.
  const doc = Prisma.sql`to_tsvector('simple', coalesce(f.title,'') || ' ' || coalesce(f."plainText",''))`;
  const rankSql = ts ? Prisma.sql`ts_rank(${doc}, to_tsquery('simple', ${ts}))` : Prisma.sql`0`;
  // By itself, because PostgreSQL doesn't use the index for one part of an OR. Without it
  // every finding is taken apart into words, for every letter somebody types.
  const byText = ts ? Prisma.sql`SELECT f.id FROM "Finding" f WHERE ${doc} @@ to_tsquery('simple', ${ts}) UNION` : Prisma.empty;
  // Before the best ones are chosen: otherwise they could all be findings this person can't see.
  const scope = await findingScope(user);
  const mine = Object.keys(scope).length ? (await prisma.finding.findMany({ where: scope, select: { id: true } })).map((f) => f.id) : null;
  const hits = await prisma.$queryRaw<{ id: string; rank: number }[]>`
    SELECT f.id, (${rankSql})::float AS rank
    FROM "Finding" f
    WHERE f.state <> 'dismissed' AND (${mine}::text[] IS NULL OR f.id = ANY(${mine}::text[])) AND f.id IN (
      ${byText}
      SELECT f.id FROM "Finding" f
      WHERE f.title ILIKE ANY(${likes}::text[])
        OR array_to_string(f.affected, ' ') ILIKE ${likes[0]}
        OR (${cwe}::text IS NOT NULL AND f.cwe = ${cwe})
    )
    ORDER BY rank DESC, f."updatedAt" DESC
    LIMIT ${CANDIDATES}`;

  const findingWhere: Prisma.FindingWhereInput = { AND: [scope, { id: { in: hits.map((h) => h.id) } }] };
  const refWhere: Prisma.FindingWhereInput | null = refMatch
    ? { AND: [scope, { number: Number(refMatch[2]) }, refMatch[1] ? { engagement: { code: refMatch[1].toUpperCase() } } : {}] }
    : null;
  // The number of a finding that is locked away still leads to where it is.
  const awayRef: Prisma.EngagementWhereInput[] = refMatch?.[1] ? [{ code: refMatch[1].toUpperCase(), lock: { in: ["locked", "unlocking"] } }] : [];
  const systemWhere: Prisma.SystemWhereInput = { AND: [systemScope(user), { archived: false, OR: [{ key: { contains: q, mode: "insensitive" } }, { name: { contains: q, mode: "insensitive" } }] }] };

  const [findings, byRef, engagements, systems, templates, memberships] = await Promise.all([
    prisma.finding.findMany({ where: findingWhere, select: searchFindingSelect }),
    refWhere ? prisma.finding.findMany({ where: refWhere, take: LIMIT, select: searchFindingSelect }) : [],
    prisma.engagement.findMany({
      where: { AND: [await engagementScope(user), { OR: [{ code: { contains: q, mode: "insensitive" } }, { title: { contains: q, mode: "insensitive" } }, ...awayRef] }] },
      orderBy: { updatedAt: "desc" },
      take: LIMIT,
      select: { id: true, code: true, title: true, status: true, type: true, lock: true },
    }),
    prisma.system.findMany({ where: systemWhere, orderBy: { name: "asc" }, take: LIMIT, select: { id: true, key: true, name: true, criticality: true } }),
    can(user, "findings.write") || can(user, "library.manage")
      ? prisma.findingTemplate.findMany({
          where: { archived: false, OR: [...variants.map((v) => ({ title: { contains: v, mode: "insensitive" as const } })), ...(cwe ? [{ cwe }] : []), { tags: { hasSome: variants } }] },
          orderBy: { title: "asc" },
          take: LIMIT,
          select: { id: true, title: true, category: true, severity: true },
        })
      : [],
    prisma.engagementMember.findMany({ where: { userId: user.id, engagement: teamScope(user) }, select: { engagementId: true } }),
  ]);

  const rank = new Map(hits.map((h, i) => [h.id, i]));
  const seen = new Set<string>();
  const ordered = [...byRef, ...findings.sort((a, b) => (rank.get(a.id) ?? 0) - (rank.get(b.id) ?? 0))].filter((f) => !seen.has(f.id) && !!seen.add(f.id)).slice(0, LIMIT);
  const full = can(user, "engagements.view_all");
  const member = new Set(memberships.map((m) => m.engagementId));

  return {
    findings: ordered.map((f) => {
      const team = full || member.has(f.engagement.id);
      return {
        id: f.id,
        ref: f.number ? findingRef(f.number, f.engagement.code) : null,
        title: f.title,
        severity: f.severity,
        state: team ? f.state : null,
        status: f.status,
        engagement: f.engagement,
        system: f.system,
      };
    }),
    engagements: engagements.map(({ lock, ...e }) => ({ ...e, locked: isAway(lock) })),
    systems,
    templates,
  };
});

const searchFindingSelect = {
  id: true,
  number: true,
  title: true,
  severity: true,
  state: true,
  status: true,
  engagement: { select: { id: true, code: true, title: true } },
  system: { select: { id: true, key: true, name: true } },
} satisfies Prisma.FindingSelect;
