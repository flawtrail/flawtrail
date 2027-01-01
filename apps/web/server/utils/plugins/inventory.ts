import { ANY_INVENTORY, hiddenTypes, typePolicy, INVENTORY_FORMAT, OWN_INVENTORY, mappingSchema, reaches } from "@flawtrail/core/inventory";
import { isRegistered } from "@flawtrail/core/inventory/domains";
import { and, count, everything, isPublicAddress, json, nothing, only, or, sql, type Row, type Where } from "@flawtrail/db";
import { InventoryError, deliver, inventoryPolicy, reachesCustomer, sourceFor, withRules, type Source } from "@flawtrail/db/inventory";
import { saveComparisons } from "../inventory/observations";
import { INVENTORY_LOOKUPS, type InventoryComparison, type InventoryLookup, type InventoryReported, type InventorySource, type InventoryTarget, type PluginManifest } from "@flawtrail/plugin-kit";
import { inInventory, inventoryCustomers, inventoryScope } from "../access";
import type { SessionUser } from "../auth";
import { inventoryMay } from "../inventory";

// Plugins and the asset inventory. A plugin is a source there like any other, by its own id and never by what it says it is.
// It reaches nobody's assets until an administrator gave it a customer under Settings, Asset inventory. What it may look up
// somewhere else is only what the whole internet can see: no private address, no internal name, and nothing that people wrote.

export const pluginSource = (pluginId: string) => `plugin:${pluginId}`;
const usesInventory = (m: PluginManifest) => m.permissions.some((p) => p.endsWith(":inventory"));

const sourceOf = async (pluginId: string, name: string): Promise<Source> => {
  const source = await sourceFor(db, "plugin", pluginSource(pluginId), name);
  if (source.name !== name) await db.InventorySource.where({ id: source.id }).updateFirst({ name });
  return { ...source, name };
};

/** After installing. `fresh`: it wasn't there, so what an earlier one was given doesn't count any more. */
export async function connectInventory(m: PluginManifest, fresh: boolean): Promise<void> {
  if (!usesInventory(m)) return;
  const source = await sourceOf(m.id, m.name);
  if (fresh) await db.InventorySource.where({ id: source.id }).updateFirst({ state: "active", problem: "", rules: json({ ...source.may, customers: [], everyMinutes: 0 }) });
}
/** What it found stays, with where it came from. */
export async function disconnectInventory(pluginId: string): Promise<void> {
  const source = await db.InventorySource.where({ key: pluginSource(pluginId) }).first();
  if (source) await db.InventorySource.where({ id: source.id }).updateFirst({ state: "disconnected", problem: "", rules: json({ ...withRules(source).may, customers: [], everyMinutes: 0 }) });
}
/** A turn that failed, beside the source. The next delivery that works takes it away. */
export async function inventoryProblem(m: PluginManifest, problem: string): Promise<void> {
  if (usesInventory(m)) await db.InventorySource.where({ key: pluginSource(m.id) }).updateAndCount({ problem: problem.slice(0, 500), lastRunAt: new Date() });
}

// ── What a plugin may know ──

type Asking = { id: string; name: string; person: SessionUser | null };

const customersFor = (source: Source, person: SessionUser | null): Where<"Customer"> => (c) =>
  and(c.archived.eq(false), source.may.customers.includes(ANY_INVENTORY) ? everything() : c.id.in(source.may.customers), person ? inventoryCustomers(person)(c) : everything());
const ownFor = (source: Source, person: SessionUser | null) => reaches(source.may.customers, null) && (!person || inInventory(person, null));

export async function inventorySource(p: Asking): Promise<InventorySource> {
  const source = await sourceOf(p.id, p.name);
  const customers = await db.Customer.where(customersFor(source, p.person)).orderBy((c) => c.name.asc()).select("id", "name").all();
  const own = ownFor(source, p.person);
  const all = p.person && can(p.person, "plugins.manage") ? (await count(db.Customer.where(customersFor(source, null)))) + (ownFor(source, null) ? 1 : 0) : 0;
  return {
    state: source.state as InventorySource["state"],
    everyMinutes: source.may.everyMinutes,
    customers: [...(own ? [{ id: OWN_INVENTORY, name: (await orgSettings()).orgName }] : []), ...customers],
    hidden: Math.max(0, all - customers.length - (own ? 1 : 0)),
    fields: mappingSchema.safeParse(source.mapping).data?.fields.map((f) => f.from) ?? [],
    problem: source.problem,
  };
}

const goesOut = (a: { type: string; key: string }): boolean => (a.type === "ip" ? isPublicAddress(a.key) : isRegistered(a.key));
/** Assets that this source may ask others about. */
const lookedUp = (types: readonly InventoryLookup[]): Where<"InventoryAsset"> => (a) => and(a.type.in([...types]), a.state.eq("active"), a.mergedIntoId.isNull(), a.space.some({ kind: "public" }));

export async function inventoryTargets(p: Asking, o: { customer?: string; asset?: string; types?: InventoryLookup[]; after?: string | null; limit: number }): Promise<{ items: InventoryTarget[]; next: string | null }> {
  const source = await sourceOf(p.id, p.name);
  if (source.state !== "active") return { items: [], next: null };
  const where: Where<"InventoryAsset"> = (a) =>
    and(
      lookedUp(o.types ?? INVENTORY_LOOKUPS)(a),
      or(a.customer.some(customersFor(source, p.person)), ownFor(source, p.person) ? a.customerId.isNull() : nothing()),
      p.person ? inventoryScope(p.person)(a) : everything(),
      o.customer ? (o.customer === OWN_INVENTORY ? a.customerId.isNull() : a.customerId.eq(o.customer)) : everything(),
      o.asset ? a.id.eq(o.asset) : everything(),
      o.after ? a.id.gt(o.after) : everything(),
    );
  const rows = await db.rows(sql`SELECT id, type, key, "customerId" FROM ${only("InventoryAsset", where)} WHERE type = 'ip' OR key = registered ORDER BY id LIMIT ${o.limit + 1}`, { id: "text", type: "text", key: "text", customerId: "text?" });
  const page = rows.slice(0, o.limit);
  return { items: page.filter(goesOut).map((a) => ({ id: a.id, type: a.type as InventoryLookup, value: a.key, customer: a.customerId ?? OWN_INVENTORY })), next: rows.length > o.limit ? page.at(-1)!.id : null };
}

/** The plugins that may look this asset up: their buttons are on its page. With `given: false` those that only miss somebody's yes for this customer. */
export async function lookupsFor(asset: Pick<Row<"InventoryAsset">, "id" | "type" | "key" | "customerId">, { given = true } = {}): Promise<string[]> {
  if (!goesOut(asset) || !(await count(db.InventoryAsset.where({ id: asset.id }).where(lookedUp(INVENTORY_LOOKUPS))))) return [];
  const sources = await db.InventorySource.where({ kind: "plugin", state: "active" }).all();
  return sources.filter((s) => reachesCustomer(withRules(s), asset.customerId) === given).map((s) => s.key.slice(pluginSource("").length));
}

// ── What a plugin says ──

export class InventoryRefusal extends Error {
  constructor(
    readonly code: "forbidden" | "not_found" | "conflict",
    message: string,
  ) {
    super(message);
  }
}

export async function reportObservations(p: Asking, o: { customer: string; items: InventoryComparison[] }) {
  const source = await sourceOf(p.id, p.name);
  const customerId = o.customer === OWN_INVENTORY ? null : o.customer;
  if (p.person || source.state !== "active" || !reachesCustomer(source, customerId) ||
      (customerId && !(await db.Customer.where({ id: customerId, archived: false }).select("id").first())))
    throw new InventoryRefusal("forbidden", "This source cannot report observations here.");
  return saveComparisons(source, customerId, o.items);
}

/** A registry can compare its own linked records to observations without
 * obtaining asset IDs, addresses, banners, notes, evidence or customer lists. */
export async function inventoryServiceStates(p: Asking, o: { customer: string; externalIds: string[] }) {
  const source = await sourceOf(p.id, p.name);
  const customerId = o.customer === OWN_INVENTORY ? null : o.customer;
  if (p.person || source.state !== "active" || !reachesCustomer(source, customerId) ||
      (customerId && !(await db.Customer.where({ id: customerId, archived: false }).select("id").first()))) {
    throw new InventoryRefusal("forbidden", "This source cannot compare services here.");
  }
  const policy = await inventoryPolicy(db, customerId);
  if (!typePolicy(policy, "service").shown) return [];
  const ids = [...new Set(o.externalIds)];
  const rows = await db.rows(sql`
    SELECT e."externalId", s.transport, s.port, s.state
    FROM "InventoryExternal" e
    JOIN "InventoryAsset" a ON a.id = e."assetId"
    JOIN "InventoryService" s ON s."assetId" = a.id
    WHERE e."sourceId" = ${source.id} AND e.scope = ${o.customer} AND e."externalId" = ANY(${ids}::text[])
      AND a."customerId" IS NOT DISTINCT FROM ${customerId}::text AND a."mergedIntoId" IS NULL AND a.state = 'active'
      AND a.type <> ALL(${hiddenTypes(policy)}::text[])
      ${source.may.types.length ? sql`AND a.type = ANY(${source.may.types}::text[])` : sql``}
      AND s."sourceId" IS DISTINCT FROM ${source.id}
    LIMIT 2001`, { externalId: "text", transport: "text", port: "int", state: "text" });
  if (rows.length > 2000) throw new InventoryRefusal("conflict", "Too many services to compare in one batch. Request fewer records.");
  return rows;
}

/** Takes in what a plugin found. `told`: for the audit log, unless nothing is new. */
export async function reportToInventory(p: Asking, r: { customer: string; run: string; assets: unknown[] }): Promise<InventoryReported & { told: { runId: string; metadata: Record<string, unknown> } | null }> {
  const { person } = p;
  // An agent has a key of its own for this, and rights that say so.
  if (person && (person.kind === "agent" || !inventoryMay(person).edit)) throw new InventoryRefusal("forbidden", "Only people who can change assets can do this.");
  const source = await sourceOf(p.id, p.name);
  if (source.state !== "active") throw new InventoryRefusal("forbidden", "An administrator paused this source of the asset inventory.");
  const customerId = r.customer === OWN_INVENTORY ? null : r.customer;
  const customer = customerId ? await db.Customer.where({ id: customerId }).where(customersFor(source, person)).select("name").first() : ownFor(source, person) ? { name: OWN_INVENTORY } : null;
  if (!customer) throw new InventoryRefusal("forbidden", "An administrator hasn't given the plugin this customer's inventory. They can under Settings → Asset inventory → Sources.");
  try {
    const { run, counts, results, again } = await deliver(db, { source, customerId, assets: r.assets, externalId: r.run, format: INVENTORY_FORMAT });
    const news = !again && counts.created + counts.enriched + counts.review > 0;
    return {
      again,
      ...counts,
      problems: results.filter((x) => x.why.length).slice(0, 100).map(({ what, why }) => ({ what, why })),
      told: news ? { runId: run.id, metadata: { customer: customer.name, assets: r.assets.length, ...counts } } : null,
    };
  } catch (e) {
    if (e instanceof InventoryError) throw new InventoryRefusal("conflict", e.message);
    throw e;
  }
}
