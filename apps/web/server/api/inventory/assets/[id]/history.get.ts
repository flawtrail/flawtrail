import { CHANGE_GROUPS, type ChangeGroup } from "@flawtrail/core/inventory";
import { and, everything, only, or, sql, type Where } from "@flawtrail/db";
import { inventoryPolicy, partsOf } from "@flawtrail/db/inventory";
import { z } from "zod";
import { changesOnPage } from "../../../../utils/inventory/changes";
import { sourceNames } from "../../../../utils/inventory/list";

const list = z.string().max(2000).default("").transform((v) => v.split(",").filter(Boolean));
const query = z.object({
  before: z.string().max(80).optional(),
  /** What changed: ports, tags … or a field, as field:environment. Several, with commas between them. */
  what: list,
  source: list,
});
const PAGE = 50;
const FIELD = ["changed", "filled"];

/** What changed on an asset, newest first, and how much of that is kept. What was merged into it brings its own history along. */
export default defineEventHandler(async (event) => {
  const { user, asset } = await requireAsset(event, param(event), "inside");
  const { before, what, source } = queryValid(event, query);
  const [at, id] = before?.split(" ") ?? [];
  const from = at && !Number.isNaN(Date.parse(at)) ? new Date(at) : null;
  const parts = await partsOf(db, [asset.id]);
  const theirs: Where<"InventoryChange"> = (c) => c.assetId.in(parts);
  const fields = what.flatMap((w) => (w.startsWith("field:") ? [w.slice(6)] : []));
  const kinds = what.flatMap((w) => CHANGE_GROUPS[w as ChangeGroup] ?? []);
  const rows = await db.InventoryChange.where(theirs)
    .where((c) => and(from ? or(c.at.lt(from), and(c.at.eq(from), c.id.lt(id ?? ""))) : everything(), source.length ? c.sourceId.in(source) : everything(), what.length ? or(c.kind.in(kinds), and(c.kind.in(FIELD), c.what.in(fields))) : everything()))
    .orderBy([(c) => c.at.desc(), (c) => c.id.desc()])
    .limit(PAGE + 1)
    .include("asset", (a) => a.select("id", "key"))
    .all();
  const page = rows.slice(0, PAGE);
  const [items, policy, merges, facets] = await Promise.all([
    changesOnPage(user, page),
    inventoryPolicy(db, asset.customerId),
    db.InventoryMerge.where({ keptId: asset.id, undoneAt: null }).orderBy((m) => m.createdAt.desc()).select("id", "goneId", "byId", "createdAt").all(),
    before ? null : facetsOf(theirs),
  ]);
  const last = page.at(-1);
  // Only who sees both of them can make two of them again.
  const gone = merges.length ? await db.InventoryAsset.where((a) => a.id.in(merges.map((m) => m.goneId))).where(inventoryScope(user)).select("id", "key", "name").all() : [];
  const people = merges.length ? await db.User.where((u) => u.id.in(merges.flatMap((m) => m.byId ?? []))).select("id", "name").all() : [];
  const sources = facets ? await sourceNames(user) : null;
  const labels = facets ? await db.FieldDefinition.where({ entity: "asset" }).select("key", "label").all() : [];
  return {
    items: items.map((c, i) => ({ ...c, /** What it was called then, when it was another asset. */ then: page[i]!.assetId === asset.id ? "" : (page[i]!.asset?.key ?? "") })),
    next: rows.length > PAGE && last ? `${last.at.toISOString()} ${last.id}` : null,
    keeps: policy.history,
    merges: merges.flatMap((m) => { const a = gone.find((x) => x.id === m.goneId); return a ? [{ id: m.id, key: a.key, name: a.name, by: people.find((p) => p.id === m.byId)?.name ?? "", at: m.createdAt.toISOString() }] : []; }),
    facets: facets && {
      groups: (Object.keys(CHANGE_GROUPS) as ChangeGroup[]).flatMap((g) => { const n = facets.filter((f) => (CHANGE_GROUPS[g] as readonly string[]).includes(f.kind)).reduce((t, f) => t + f.n, 0); return n ? [{ value: g, count: n }] : []; }),
      fields: [...new Set(facets.filter((f) => FIELD.includes(f.kind)).map((f) => f.what))].map((key) => ({ key, label: labels.find((l) => l.key === key)?.label ?? "", count: facets.filter((f) => FIELD.includes(f.kind) && f.what === key).reduce((t, f) => t + f.n, 0) })),
      sources: [...new Set(facets.flatMap((f) => f.source ?? []))].flatMap((s) => { const x = sources!.get(s); return x ? [{ id: x.id, name: x.name, count: facets.filter((f) => f.source === s).reduce((t, f) => t + f.n, 0) }] : []; }),
    },
  };
});

/** How many there are of each. What a port or a name is about isn't one of the choices. */
const facetsOf = (where: Where<"InventoryChange">) =>
  db.rows(sql`SELECT kind, CASE WHEN kind = ANY(${FIELD}::text[]) THEN what ELSE '' END AS what, "sourceId" AS source, count(*)::int AS n FROM ${only("InventoryChange", where)} GROUP BY 1, 2, 3 ORDER BY 2`, { kind: "text", what: "text", source: "text?", n: "int" });
