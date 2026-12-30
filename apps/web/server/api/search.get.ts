import { z } from "zod";
import { findingRef, isAway } from "@flawtrail/core";
import type { AssetType } from "@flawtrail/core/inventory";
import { always, and, asIs, contains, everything, hasSome, nothing, only, or, sql, type Where } from "@flawtrail/db";

const query = z.object({ q: z.string().trim().min(2).max(200) });
const LIMIT = 8;
const CANDIDATES = 400;

/** "sql inj" → "sql:* & inj:*" (prefix match on every word), any of the variants; null when nothing searchable is left. */
function tsQuery(variants: string[]): string | null {
  const all = variants.map((q) => q.match(/[\p{L}\p{N}]+/gu)?.slice(0, 8).map((w) => `${w}:*`).join(" & ")).filter(Boolean);
  return all.length ? all.map((v) => `(${v})`).join(" | ") : null;
}

// The command palette's search: findings, engagements, systems, assets and finding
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
  const doc = sql`to_tsvector('simple', coalesce(f.title,'') || ' ' || coalesce(f."plainText",''))`;
  const rankSql = ts ? sql`ts_rank(${doc}, to_tsquery('simple', ${ts}))` : sql`0`;
  // By itself, because PostgreSQL doesn't use the index for one part of an OR. Without it
  // every finding is taken apart into words, for every letter somebody types.
  const byText = ts ? sql`SELECT f.id FROM "Finding" f WHERE ${doc} @@ to_tsquery('simple', ${ts}) UNION` : asIs("");
  // Before the best ones are chosen: otherwise they could all be findings this person can't see.
  const scope = await findingScope(user);
  const mine = scope === everything ? null : (await db.Finding.where(scope).select("id").all()).map((f) => f.id);
  const hits = await db.rows(sql`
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
    LIMIT ${CANDIDATES}`, { id: "text", rank: "float" });

  const findingWhere: Where<"Finding"> = (f) => and(scope(f), f.id.in(hits.map((h) => h.id)));
  const code = refMatch?.[1]?.toUpperCase();
  const refWhere: Where<"Finding"> | null = refMatch && ((f) => and(scope(f), f.number.eq(Number(refMatch[2])), code ? f.engagement.some({ code }) : everything()));
  // The number of a finding that is locked away still leads to where it is.
  const awayRef: Where<"Engagement"> = code ? (e) => and(e.code.eq(code), e.lock.in(["locked", "unlocking"])) : nothing;
  const systemWhere: Where<"System"> = (s) => and(systemScope(user)(s), s.archived.eq(false), or(contains(s.key, q), contains(s.name, q)));

  const [findings, byRef, engagements, systems, assets, templates, memberships] = await Promise.all([
    db.Finding.where(findingWhere).with(searchFindingSelect).all(),
    refWhere ? db.Finding.where(refWhere).limit(LIMIT).with(searchFindingSelect).all() : [],
    db.Engagement.where(await engagementScope(user))
      .where((e) => or(contains(e.code, q), contains(e.title, q), awayRef(e)))
      .orderBy((e) => e.updatedAt.desc())
      .limit(LIMIT)
      .select("id", "code", "title", "status", "type", "lock")
      .all(),
    db.System.where(systemWhere).orderBy((s) => s.name.asc()).limit(LIMIT).select("id", "key", "name", "criticality").all(),
    seesInventory(user) ? assetsLike(user, q) : [],
    can(user, "findings.write") || can(user, "library.manage")
      ? db.FindingTemplate.where({ archived: false })
          .where((t) => or(...variants.map((v) => contains(t.title, v)), cwe ? t.cwe.eq(cwe) : nothing(), hasSome(t.tags, variants)))
          .orderBy((t) => t.title.asc())
          .limit(LIMIT)
          .select("id", "title", "category", "severity")
          .all()
      : [],
    db.EngagementMember.where((e) => and(e.userId.eq(user.id), e.engagement.some(teamScope(user)))).select("engagementId").all(),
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
    assets,
    templates,
  };
});

/** By address, hostname and name. The very one that was typed comes first, then those that begin with it. */
async function assetsLike(user: SessionUser, q: string) {
  const like = q.replace(/[\\%_]/g, (c) => `\\${c}`);
  const rows = await db.rows(sql`
    SELECT a.id, a.type, a.key, a.name, a.hostname, c.name AS customer
    FROM "InventoryAsset" a LEFT JOIN "Customer" c ON c.id = a."customerId"
    WHERE (a.key ILIKE ${`%${like}%`} OR a.hostname ILIKE ${`%${like}%`} OR a.name ILIKE ${`%${like}%`})
      AND a.id IN (SELECT id FROM ${only("InventoryAsset", (x) => and(inventoryScope(user)(x), x.mergedIntoId.isNull(), x.state.neq("archived")))})
    ORDER BY (a.key ILIKE ${like} OR a.hostname ILIKE ${like}) DESC, (a.key ILIKE ${`${like}%`} OR a.hostname ILIKE ${`${like}%`}) DESC, COALESCE(a."ipKey", a.key), a.id
    LIMIT ${LIMIT}`, { id: "text", type: "text", key: "text", name: "text", hostname: "text", customer: "text?" });
  return rows.map((r) => ({ ...r, type: r.type as AssetType }));
}

const searchFindingSelect = db.Finding.fragment((f) =>
  f
    .select("id", "number", "title", "severity", "state", "status")
    .include("engagement", (e) => always(e.select("id", "code", "title")))
    .include("system", (s) => s.select("id", "key", "name")),
);
