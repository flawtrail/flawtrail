import { ANY_INVENTORY, INVENTORY_FORMAT, OWN_INVENTORY, domainKey, hostKey, instantOf, isPrivate, parseIp, parseNetwork, reaches, type EndpointData, type IntakeCounts, type IntakeResult, type InventoryReport } from "@flawtrail/core/inventory";
import { and, count, everything, or, publicOrigin, same, type Row, type Where } from "@flawtrail/db";
import { InventoryError, deliver, reachesCustomer, sourceFor, takeIn, type Source } from "@flawtrail/db/inventory";
import type { H3Event } from "h3";
import type { z } from "zod";
import { inInventory, inventoryCustomers, inventoryScope } from "./access";
import type { AgentAudit } from "./agent";
import { relationships, writeRelationship } from "./inventory/relationships";
import { observations } from "./inventory/observations";
import { assetGraph } from "./inventory/graph";
import { apiChanges, apiDocuments, apiVersions, saveApiDocument } from "./inventory/api-documents";
import { routeHistory, routesShown, schemaDiff } from "./inventory/route-history";
import type { agentInventoryObservations, agentAssetObservations, agentAddRelationship, agentEndRelationship, agentListRelationships, agentGraphQuery, agentApiHistory, agentApiChanges, agentApiUpload, agentRouteQuery, agentSchemaQuery, agentAssetQuery, agentAssetsQuery, agentAssetsSchema, agentExportQuery, agentFileQuery, agentInventoryReport, agentNetworksQuery, agentPictureAbout, agentScreenshotSchema } from "./agent-inventory-schemas";
import { agentMay } from "./agent-rights";
import type { SessionUser } from "./auth";
import { filterSchema, listRules, type Filters } from "./inventory";
import { assetDetail, type AssetDetail, type FactOnPage } from "./inventory/detail";
import { exportLimit, exportOf, exportSaid, sendExport } from "./inventory/export";
import { imagesOf, takeImage } from "./inventory/images";
import { UPLOAD_MAX, importInventory, type ImportState } from "./inventory/import";
import { listAssets, type AssetRow } from "./inventory/list";
import { targetsOf } from "./inventory/targets";
import { childrenOf, overviewOf, type NetNode } from "./inventory/tree";
import { foundOn, type FoundSoftware } from "./inventory/where";
import { agentSourceKey } from "./key-inventories";

// What agents, scanners and scripts do in the asset inventory, shared by /api/v1 and /api/mcp. A key says whose inventories it
// opens (key-inventories.ts), and it needs no engagement for that. What is there says what was seen: what may be tested is in
// the scope of an engagement, and nothing here changes it.
//
// A key that only sends in never hears what is there. It asked about an address when it sent it, so even "that was new"
// would be an answer. It hears what it did wrong itself, and nothing else (told).

type Whose = { id: string | null; key: string; name: string };
const OWN: Whose = { id: null, key: OWN_INVENTORY, name: "The organisation's own" };
const NONE = "That inventory doesn't exist, or you have no access to it.";
const MOST_LISTED = 500;

const reads = (agent: SessionUser) => agentMay(agent, "inventory_read");
const opens = (agent: SessionUser) => agentMay(agent, "inventory", "inventory_read");

/** The same for one that somebody else has and one that isn't there. */
const noAsset: () => never = () => notFound("That asset"); // stays English: programs read it

/** Prisma filter: the customers whose inventory this key opens, as far as whoever made it still can. */
const customersOf = (agent: SessionUser): Where<"Customer"> => (c) => {
  const of = agent.inventoryOf ?? [];
  return and(c.archived.eq(false), of.includes(ANY_INVENTORY) ? everything() : c.id.in([...of]), inventoryCustomers(agent.givenBy!)(c));
};
const ownOf = (agent: SessionUser) => reaches(agent.inventoryOf ?? [], null) && inInventory(agent.givenBy!, null);

/** Whose inventories a program was let in to. */
async function agentInventories(agent: SessionUser): Promise<Whose[]> {
  if (!opens(agent)) return [];
  const customers = await db.Customer.where(customersOf(agent)).orderBy((c) => c.name.asc()).limit(MOST_LISTED).select("id", "key", "name").all();
  return [...(ownOf(agent) ? [OWN] : []), ...customers];
}

export const inventoriesOpenTo = async (agent: SessionUser) => (await agentInventories(agent)).map(shown);

/** The one that is meant. One that it wasn't let in to is as good as none. */
async function whoseFor(agent: SessionUser, called: string | undefined): Promise<Whose> {
  if (called?.toLowerCase() === OWN_INVENTORY && ownOf(agent)) return OWN;
  if (called) {
    const found = await db.Customer.where(customersOf(agent)).where((c) => or(c.id.eq(called), same(c.key, called), same(c.name, called))).limit(2).select("id", "key", "name").all();
    if (found.length > 1) agentError(400, `customer: more than one is called ${called.slice(0, 60)}. Send its key.`);
    return found[0] ?? agentError(404, NONE);
  }
  const all = await agentInventories(agent);
  if (all.length === 1) return all[0]!;
  agentError(all.length ? 400 : 404, all.length ? `customer: say whose inventory. You have access to those of ${all.slice(0, 20).map((w) => (w.id ? w.name : `the organisation itself ("${OWN_INVENTORY}")`)).join(", ")}${all.length > 20 ? " and others" : ""}.` : NONE);
}
const shown = (w: Whose) => ({ id: w.id ?? OWN_INVENTORY, key: w.key, name: w.name });

// ---------------------------------------------------------------------------
// Sending in

/** The program as a source. It is what its key says, never what it calls itself. */
async function sourceOf(agent: SessionUser): Promise<Source> {
  const source = await sourceFor(db, "agent", agentSourceKey(agent.id), agent.name, { customers: [...agent.inventoryOf!] });
  if (source.state !== "active") agentError(403, "An administrator paused or disconnected this source of the asset inventory. Ask them to turn it on again.");
  if (source.name !== agent.name) await db.InventorySource.where({ id: source.id }).updateFirst({ name: agent.name });
  return { ...source, name: agent.name };
}

type Report = z.infer<typeof agentInventoryReport>;
/** What a report became, for whoever may read there. */
interface Became {
  counts: IntakeCounts;
  assets: { at: number; value: string; result: IntakeResult["result"]; assetId: string | null; why: string[] }[];
}
/** And for a key that can't. */
interface Received {
  counts: { received: number; rejected: number };
  assets: { at: number; value: string; result: "received" | "rejected"; why: string[] }[];
}
function told(agent: SessionUser, counts: IntakeCounts, results: IntakeResult[]): Became | Received {
  if (reads(agent)) return { counts, assets: results.map((r) => ({ at: r.at, value: r.what, result: r.result, assetId: r.assetId ?? null, why: r.why })) };
  const rejected = results.filter((r) => r.unread).length;
  return { counts: { received: results.length - rejected, rejected }, assets: results.map((r) => (r.unread ? { at: r.at, value: r.what, result: "rejected", why: r.why } : { at: r.at, value: r.what, result: "received", why: [] })) };
}
const BLIND = "This key can't read all of the inventory, so it isn't told what was there already or what waits for a person.";
function summary({ counts }: Pick<Became | Received, "counts">, preview: boolean): string {
  if ("received" in counts) return `${counts.received} received, ${counts.rejected} rejected.${preview ? " Nothing was changed." : ""} ${BLIND}`;
  const say = `${counts.created} new, ${counts.enriched} updated, ${counts.unchanged} unchanged, ${counts.review} waiting for review, ${counts.rejected} rejected.`;
  if (preview) return `${say} Nothing was changed.`;
  return counts.review ? `${say} What waits counts once a person accepts it. There is no need to send it again.` : say;
}

/** Takes in what a program found: new assets, and what is new about known ones. */
async function reportAssets(agent: SessionUser, report: Report, { preview }: { preview: boolean }) {
  assertAgentMay(agent, "inventory");
  const whose = await whoseFor(agent, report.customer);
  const source = await sourceOf(agent);
  const { run: about } = report;
  const delivery = {
    source,
    customerId: whose.id,
    network: report.network || undefined,
    assets: report.assets,
    // An agent is its own source. With a person's own key it is them.
    byId: isOwnKey(agent) ? agent.id : null,
    ...(about.finishedAt && { observedAt: instantOf(about.finishedAt) }),
  };
  try {
    if (preview) {
      const { counts, results } = await takeIn(db, { ...delivery, preview });
      const became = told(agent, counts, results);
      return { audit: null, preview, customer: shown(whose), run: null, again: false, ...became, message: summary(became, preview) };
    }
    const { run, counts, results, again } = await deliver(db, { ...delivery, externalId: about.id, format: INVENTORY_FORMAT, fileName: about.tool });
    const became = told(agent, counts, results);
    return {
      audit: again ? null : ({ action: "imported_assets", entityType: "inventory", entityId: run.id, metadata: { name: about.tool || agent.name, customer: whose.id ? whose.name : OWN_INVENTORY, assets: report.assets.length, ...counts } } satisfies AgentAudit),
      preview,
      customer: shown(whose),
      run: { id: run.id, externalId: run.externalId, state: run.state },
      again,
      ...(again ? { counts: reads(agent) ? counts : null, assets: [] } : became),
      message: again ? "This delivery came in before, so nothing was changed." : summary(became, preview),
    };
  } catch (e) {
    if (e instanceof InventoryError) agentError(409, e.message);
    throw e;
  }
}
/** However it came. */
export async function receiveAssets(event: H3Event, agent: SessionUser, report: Report, how: { preview: boolean }) {
  await throttle(event, `inventory:${agent.id}`, { limit: 300, windowMs: 10 * 60_000, lockMs: 60_000 });
  return reportAssets(agent, report, how);
}
/** The same from a tool, which has fewer words for it. */
export const reportOfTool = ({ customer, network, runId, assets }: z.infer<typeof agentAssetsSchema>): Report => ({ format: INVENTORY_FORMAT, run: { id: runId }, customer, network, assets: assets satisfies unknown[] as InventoryReport["assets"] });

// ---------------------------------------------------------------------------
// Files

type FileAbout = z.infer<typeof agentFileQuery>;
// stay English: programs read these
const NOTES: Record<ImportState["notes"][number]["what"], string> = {
  cutOff: "The file stops halfway, so the scan wasn't finished. What was in it was read.", // stays English
  failed: "The scan says that it failed.", // stays English
  badLines: "These lines or entries couldn't be read.", // stays English
  dates: "These dates couldn't be read, so the assets count as seen now. Write them like 2026-06-04.", // stays English
  silent: "These addresses didn't answer.", // stays English
  columns: "These columns or properties have no place in the inventory and were left out.", // stays English
  tooMany: "The file has more assets than fit in one import. The rest was left out.", // stays English
  cdn: "These addresses belong to a content delivery network, not to the customer.", // stays English
  noPorts: "These have no port.", // stays English
  noHosts: "There were no assets in the file.", // stays English
};

/** What a file became. A key that can't read there hears only which entries were wrong in themselves. */
function toldOfFile(agent: SessionUser, s: ImportState) {
  const wrong = s.rows.filter((r) => (reads(agent) ? r.why.length : r.unread));
  return {
    counts: (reads(agent) && s.counts) || { received: s.total - s.refused, rejected: s.refused },
    problems: wrong.map((r) => ({ value: r.what, type: r.type, result: r.result ?? "rejected", assetId: (reads(agent) && r.assetId) || null, why: r.why })),
  };
}

/** Reads a scanner's file into the inventory, with this program as the source. A large one goes to the worker. */
async function importAssetFile(event: H3Event, agent: SessionUser, file: Buffer, fileName: string, { customer, ...about }: FileAbout) {
  assertAgentMay(agent, "inventory");
  const whose = await whoseFor(agent, customer);
  const program = { source: await sourceOf(agent), byId: isOwnKey(agent) ? agent.id : null, tokenId: agent.tokenId!, reads: reads(agent) };
  const { audit, ...s } = await importInventory(event, { ...about, user: agent, customerId: whose.id, fileName, file, program });
  const shared = {
    preview: s.preview,
    customer: shown(whose),
    format: s.label,
    run: s.runId ? { id: s.runId, state: s.state === "working" ? "queued" : s.state } : null,
    again: !!s.again,
    notes: [...s.notes.map((n) => ({ message: NOTES[n.what], count: n.count, detail: n.detail ?? "" })), ...s.warnings.map((message) => ({ message, count: 1, detail: "" }))],
  };
  if (s.state === "working") return { audit, ...shared, counts: null, problems: [], message: "This is a large file, so it is read in the background. Ask how far it is with the id of the run." };
  if (s.again) return { audit, ...shared, counts: null, problems: [], message: "This file came in before, so nothing was changed." };
  const told = toldOfFile(agent, s);
  return { audit, ...shared, ...told, message: summary(told, s.preview) };
}
/** However it came: the bytes are the body of the request. */
export async function receiveInventoryFile(event: H3Event, agent: SessionUser, name: string, about: FileAbout) {
  assertAgentMay(agent, "inventory");
  await throttle(event, `inventory-file:${agent.id}`, { limit: 60, windowMs: 10 * 60_000, lockMs: 60_000 });
  if (Number(getHeader(event, "content-length") ?? 0) > UPLOAD_MAX) agentError(413, `That file is too large (max ${UPLOAD_MAX / 1024 / 1024} MB). Pack it with gzip.`);
  const file = await readRawBody(event, false);
  if (!file?.length) agentError(400, "Send the file as the body of the request.");
  return importAssetFile(event, agent, file, name, about);
}
/** Said before the file is sent, and not after. */
export async function agentFilePlace(agent: SessionUser, about: FileAbout): Promise<FileAbout> {
  assertAgentMay(agent, "inventory");
  const whose = await whoseFor(agent, about.customer);
  await sourceOf(agent);
  return { ...about, customer: whose.id ?? OWN_INVENTORY };
}
/** Whether a file that waited may still be read, by the key it came with as that is now. */
export async function mayStillAdd(tokenId: string, customerId: string | null): Promise<boolean> {
  const agent = await callerAgain(tokenId);
  if (!agent || !agentMay(agent, "inventory")) return false;
  return customerId ? !!(await count(db.Customer.where({ id: customerId }).where(customersOf(agent)))) : ownOf(agent);
}

/** How a delivery of this program went, or how far it is. */
export async function agentInventoryRun(agent: SessionUser, id: string) {
  assertAgentMay(agent, "inventory");
  const run = await db.InventoryRun.where({ id }).where((r) => r.source.some((s) => s.key.eq(agentSourceKey(agent.id)))).first();
  // An agent can have several keys, each for its own customers.
  if (!run || !(run.customerId ? await count(db.Customer.where({ id: run.customerId }).where(customersOf(agent))) : ownOf(agent))) throw sayError(404, "missing.delivery"); // stays English: programs read it
  const problems = run.problems as unknown as IntakeResult[] | null;
  const { counts, assets } = told(agent, run.counts as unknown as IntakeCounts, problems ?? []);
  return {
    id: run.id,
    externalId: run.externalId,
    state: run.state,
    total: run.total,
    done: run.done,
    /** What of it was read is all that a key can hear that can't read there. */
    counts: reads(agent) ? counts : null,
    problems: assets.filter((a) => a.why.length),
    error: run.error,
    createdAt: run.createdAt.toISOString(),
    finishedAt: run.finishedAt?.toISOString() ?? null,
  };
}

// ---------------------------------------------------------------------------
// Looking things up

const urlOf = (id: string) => `${publicOrigin() ?? ""}/inventory/${id}`;
/** The id of the internal network with this name. */
async function spaceCalled(whose: Whose, name: string) {
  const space = await db.InventorySpace.where({ customerId: whose.id, kind: "internal" }).where((s) => same(s.name, name)).select("id", "name").first();
  return space ?? agentError(404, `network: there is no internal network called ${name.slice(0, 60)} there.`);
}

const rowFor = ({ why, owner, ownerFrom: _, owners: _n, key, ports, system, ...a }: AssetRow, network: string | null, found?: FoundSoftware[]) => ({
  id: a.id,
  type: a.type,
  value: key,
  /** The internal network it is in. The same address can be in several, and is another asset in each. */
  network,
  name: a.name === key ? "" : a.name,
  hostname: a.hostname,
  exposure: a.exposure,
  exposedVia: why?.via ?? "",
  owner: owner && { id: owner.id, name: owner.name, kind: owner.kind },
  environment: a.environment,
  system,
  provider: a.provider,
  region: a.region,
  tags: [...new Set([...a.tags, ...a.inheritedTags])],
  openPorts: ports,
  /** What a search for ports, services or software found on it, so that not every asset has to be read. */
  ...(found && { matches: found.map((s) => ({ port: `${s.port}/${s.transport}`, service: s.name, product: s.product, version: s.version })) }),
  leadsTo: a.leadsTo.map((l) => l.value),
  firstSeenAt: a.firstSeenAt,
  lastSeenAt: a.lastSeenAt,
  state: a.state,
  url: urlOf(a.id),
});

export async function agentSearchAssets(agent: SessionUser, q: z.infer<typeof agentAssetsQuery>) {
  assertAgentMay(agent, "inventory_read");
  const whose = await whoseFor(agent, q.customer);
  const { limit, page, sort, ...asked } = q;
  const [filters, seen] = await Promise.all([filtersOf(whose, asked), listRules(agent, whose.id)]);
  const { items, total } = await listAssets(agent, whose.id, { ...filters, customer: whose.id ?? OWN_INVENTORY, sort, page, per: limit }, { seen });
  const found = await foundOn(items.map((i) => i.id), filters, seen);
  const spaces = new Map((await db.InventoryAsset.where((a) => a.id.in(items.map((i) => i.id))).where((a) => a.space.some((s) => s.kind.eq("internal"))).include("space", (s) => s.select("name")).select("id").all()).map((a) => [a.id, a.space?.name ?? null]));
  return { customer: shown(whose), assets: items.map((i) => rowFor(i, spaces.get(i.id) ?? null, found.get(i.id))), total, page, pages: Math.max(1, Math.ceil(total / limit)) };
}

async function filtersOf(whose: Whose, { customer: _, network, domain, changed, stale, ...rest }: Omit<z.infer<typeof agentAssetsQuery>, "limit" | "page" | "sort">): Promise<Filters> {
  if (rest.net && !parseNetwork(rest.net)) agentError(400, "net: send a network such as 10.42.0.0/16.");
  return { ...filterSchema.parse({ ...rest, registered: domain, ...(network && { space: (await spaceCalled(whose, network)).id }) }), changed, stale };
}

/** What it finds with the same search, as a file. Whoever made the key has to be allowed to take that with them. */
export async function agentExportAssets(event: H3Event, agent: SessionUser, { format, ...q }: z.infer<typeof agentExportQuery>): Promise<void> {
  assertAgentMay(agent, "inventory_read");
  if (!can(agent.givenBy!, "inventory.export")) agentError(403, `${agent.givenBy!.name}, who made this key, isn't allowed to export assets.`);
  const whose = await whoseFor(agent, q.customer);
  const filters = await filtersOf(whose, q);
  await exportLimit(event, agent);
  const x = await exportOf(agent, await targetsOf(agent, { customer: whose.id ?? OWN_INVENTORY, filters }), format);
  await recordActivity(event, { actor: agent, ...(await exportSaid(x, filters)) });
  await sendExport(event, x);
}

/** One asset by its id. One that was merged is the one it became. */
async function assetById(agent: SessionUser, id: string): Promise<Row<"InventoryAsset"> | null> {
  const asset = await db.InventoryAsset.where({ id }).where(inventoryScope(agent)).first();
  return asset?.mergedIntoId ? assetById(agent, asset.mergedIntoId) : asset;
}
/** Or by what it is called, which is what an agent has in hand. */
async function assetCalled(agent: SessionUser, q: z.infer<typeof agentAssetQuery>): Promise<Row<"InventoryAsset">> {
  const byId = await assetById(agent, q.asset);
  if (byId) return byId;
  const whose = await whoseFor(agent, q.customer);
  const keys = [...new Set([parseIp(q.asset)?.text, q.asset.includes("/") ? parseNetwork(q.asset)?.text : null, domainKey(q.asset), hostKey(q.asset), q.asset.toLowerCase().replace(/\s+/g, " ")].filter((k): k is string => !!k))];
  const space = q.network ? (await spaceCalled(whose, q.network)).id : null;
  const found = await db.InventoryAsset.where(inventoryScope(agent))
    .where((a) => and(a.customerId.eq(whose.id), a.key.in(keys), a.mergedIntoId.isNull(), space ? a.spaceId.eq(space) : everything()))
    .include("space", (s) => s.select("name"))
    .limit(20)
    .all();
  if (found.length > 1) agentError(409, `asset: ${found.length} are called ${q.asset.slice(0, 100)}. Send the id of one: ${found.map((a) => `${a.id} (${a.type}, ${a.space?.name ?? ""})`).join(", ")}.`);
  if (!found[0]) agentError(404, `${q.asset.slice(0, 100)} isn't in the inventory, or you have no access to it.`);
  const { space: _, ...asset } = found[0];
  return asset;
}

const factFor = (f: FactOnPage) => ({
  key: f.key,
  ...(f.label && { label: f.label }),
  value: f.who ? f.who.map((w) => w.name) : f.value,
  source: f.source,
  /** A person decided this, so no source changes it. */
  heldByPerson: f.held,
  observedAt: f.observedAt,
  // Only when they don't agree, or more than one says so.
  ...(f.said.length > 1 && { said: f.said.map((s) => ({ source: s.source, value: s.who ? s.who.map((w) => w.name) : s.value, observedAt: s.observedAt })) }),
});
const hasValue = (f: FactOnPage) => (f.who ? f.who.length > 0 : f.value !== null && f.value !== "" && !(Array.isArray(f.value) && !f.value.length));

function detailFor(a: AssetDetail) {
  const portOf = new Map(a.services.map((s) => [s.id, `${s.port}/${s.transport}`]));
  return {
    id: a.id,
    type: a.type,
    value: a.key,
    name: a.name === a.key ? "" : a.name,
    hostname: a.hostname,
    customer: a.customer ? { id: a.customer.id, key: a.customer.key, name: a.customer.name } : shown(OWN),
    network: a.network?.kind === "internal" ? a.network.name : null,
    subnet: a.subnet?.net ?? null,
    state: a.state,
    firstSeenAt: a.firstSeenAt,
    lastSeenAt: a.lastSeenAt,
    /** Nobody has seen it for longer than the settings allow. */
    stale: a.stale,
    exposure: { level: a.exposure, via: a.exposedVia, said: a.exposures.map((e) => ({ level: e.level, how: e.how, via: e.via, note: e.note, port: portOf.get(e.serviceId ?? "") ?? null, source: e.source, observedAt: e.observedAt })) },
    system: a.system,
    tags: a.tags,
    inheritedTags: a.inheritedTags,
    facts: a.facts.filter(hasValue).map(factFor),
    names: a.names.map((n) => ({ name: n.name, how: n.how, ports: n.ports, lastSeenAt: n.lastSeenAt })),
    services: a.services.map(({ id: _, held: _h, sourceKind: _k, endpoints, ...s }) => ({ ...s, endpoints: endpoints.map(({ id: _e, ...e }) => e) })),
    certificates: a.certificates.map(({ id: _, serviceId, ...c }) => ({ ...c, port: portOf.get(serviceId ?? "") ?? null })),
    dns: a.dns.map(({ id: _, ...d }) => d),
    relations: a.relations.map((r) => ({ kind: r.kind, direction: r.out ? "to" : "from", asset: { id: r.asset.id, type: r.asset.type, value: r.asset.key }, source: r.source, lastSeenAt: r.lastSeenAt, endedAt: r.endedAt })),
    subdomains: a.subdomains.map((d) => ({ id: d.id, value: d.key, exposure: d.exposure, lastSeenAt: d.lastSeenAt })),
    /** Those in engagements that this program works in. */
    findings: a.findings.map((f) => ({ id: f.id, ref: f.ref, title: f.title, severity: f.severity, state: f.state, engagementId: f.engagement.id })),
    /** How many. What is said about each is a call of its own. */
    screenshots: a.counts.images,
    url: urlOf(a.id),
  };
}
export type AgentAsset = ReturnType<typeof detailFor>;

async function relationshipAsset(agent: SessionUser, asset: string, customer?: string, network?: string) {
  assertAgentMay(agent, "inventory_read");
  const row = await assetCalled(agent, { asset, customer, network });
  if (customer && (await whoseFor(agent, customer)).id !== row.customerId) noAsset();
  return row;
}

export async function agentObservations(agent: SessionUser, q: z.infer<typeof agentInventoryObservations> | z.infer<typeof agentAssetObservations>) {
  assertAgentMay(agent, "inventory_read");
  if ("asset" in q) {
    const asset = await relationshipAsset(agent, q.asset, q.customer, q.network);
    return observations(agent, asset.customerId, q, asset);
  }
  const whose = await whoseFor(agent, q.customer);
  return observations(agent, whose.id, q);
}

export async function agentRelationships(agent: SessionUser, q: z.infer<typeof agentListRelationships>) {
  return relationships(agent, await relationshipAsset(agent, q.asset, q.customer, q.network), q);
}

export async function agentChangeRelationship(event: H3Event, agent: SessionUser, q: z.infer<typeof agentAddRelationship> | z.infer<typeof agentEndRelationship>) {
  assertAgentMay(agent, "inventory");
  const asset = await relationshipAsset(agent, "from" in q ? q.from : q.asset, q.customer, q.network);
  const source = await sourceOf(agent);
  if (!reachesCustomer(source, asset.customerId) || source.may.sees !== "auto") agentError(403, "Only trusted sources may manage relationships in this inventory.");
  if ("from" in q) {
    const target = await relationshipAsset(agent, q.to, asset.customerId ?? OWN_INVENTORY, q.network);
    return writeRelationship(event, agent, asset, { action: "add", kind: q.kind, from: asset.id, to: target.id, note: q.note }, source);
  }
  return writeRelationship(event, agent, asset, { action: "end", relationshipId: q.relationshipId, version: q.version }, source);
}

export async function agentAssetGraph(agent: SessionUser, q: z.infer<typeof agentGraphQuery>) {
  assertAgentMay(agent, "inventory_read");
  const asset = await assetCalled(agent, q);
  if (q.customer && (await whoseFor(agent, q.customer)).id !== asset.customerId) noAsset();
  return assetGraph(agent, asset, q);
}

async function documentAsset(agent: SessionUser, q: z.infer<typeof agentAssetQuery>) {
  assertAgentMay(agent, "inventory_read");
  const asset = await assetCalled(agent, q);
  if (!(await routesShown(asset.customerId))) agentError(403, "Inventory endpoints are hidden.");
  return asset;
}

export async function agentApiDocuments(agent: SessionUser, q: z.infer<typeof agentApiHistory>) {
  const asset = await documentAsset(agent, q);
  const apis = await apiDocuments(asset.id);
  const apiId = q.apiId ?? (apis.length === 1 ? apis[0]?.id : undefined);
  if (!apiId) return { asset: asset.id, apis };
  if (!apis.some(a => a.id === apiId)) agentError(404, "No matching API.");
  const history = await apiVersions(asset.id, apiId, q.before);
  const link = `${publicOrigin() ?? ""}/api/inventory/assets/${asset.id}/schemas?part=download&apiId=${apiId}&version=`;
  return { asset: asset.id, apis, apiId, nextBefore: history.nextBefore,
    versions: history.versions.map(v => ({ ...v, downloadForUser: link + v.version })) };
}

export async function agentCompareApis(agent: SessionUser, q: z.infer<typeof agentApiChanges>) {
  const asset = await documentAsset(agent, q);
  return { asset: asset.id, ...await apiChanges(asset.id, q) };
}

export async function agentSaveApi(event: H3Event, agent: SessionUser, q: z.infer<typeof agentApiUpload>) {
  assertAgentMay(agent, "inventory");
  const asset = await documentAsset(agent, q);
  const source = await sourceOf(agent);
  if (!reachesCustomer(source, asset.customerId) || source.may.sees !== "auto") agentError(403, "API uploads require a trusted source for this inventory.");
  return saveApiDocument(event, agent, asset, q);
}

/** Exact lookup of a known route on an accessible asset, without loading its siblings or any documents. */
async function knownRoute(agent: SessionUser, q: z.infer<typeof agentRouteQuery>) {
  const asset = await documentAsset(agent, q);
  const matches = await db.InventoryEndpoint.where({ path: q.path }).where(e => q.method ? e.method.eq(q.method) : e.method.neq(""))
    .where(e => and(q.host !== undefined ? e.host.eq(q.host.toLowerCase()) : everything(),
      e.service.some(s => and(s.assetId.eq(asset.id), q.port !== undefined ? s.port.eq(q.port) : everything(), s.transport.eq(q.transport)))))
    .limit(2).select("id", "host", "method", "path", "firstSeenAt", "lastSeenAt", "data")
    .include("service", s => s.select("port", "transport")).all();
  if (!matches.length) return;
  if (matches.length > 1) agentError(409, "Specify the exact method, host and port to distinguish these operations.");
  return { asset, row: matches[0]! };
}

export async function agentSchemaDiff(agent: SessionUser, q: z.infer<typeof agentSchemaQuery>) {
  const found = await knownRoute(agent, q);
  if (!found) agentError(404, "No matching route.");
  const { host, method, path, service, id } = found.row;
  const diff = await schemaDiff(id, q.from, q.to, q.page, true);
  if (!diff) agentError(404, "Use two retained schemaVersion numbers from get_route_history for this route.");
  return { asset: found.asset.id, host, method, path, ...service, ...diff };
}

export async function agentRouteHistory(agent: SessionUser, q: z.infer<typeof agentRouteQuery>) {
  const found = await knownRoute(agent, q);
  if (!found) return { result: "unknown", message: "No matching history. This does not establish removal." };
  const { asset, row: { id, service, data, ...route } } = found;
  const { routeState, revision, schemaVersion, reportedAt } = data as EndpointData;
  const history = await routeHistory(id, q.before);
  return {
    asset: asset.id, ...route, ...service, ...history,
    current: { state: routeState, version: revision, schemaVersion: schemaVersion ?? null, reportedAt: reportedAt ?? route.lastSeenAt },
    evidence: "Stored observations only. Missing means absent from a list. Removed is a source's explicit report. No network check was made.",
  };
}

export async function agentAssetById(agent: SessionUser, id: string): Promise<AgentAsset> {
  assertAgentMay(agent, "inventory_read");
  const asset = await assetById(agent, id);
  if (!asset) noAsset();
  return detailFor(await assetDetail(agent, asset));
}

/** For a tool: what fits in an answer that a model reads. How much there is of each is said, and /api/v1 has all of it. */
export async function agentReadAsset(agent: SessionUser, q: z.infer<typeof agentAssetQuery>) {
  assertAgentMay(agent, "inventory_read");
  const a = detailFor(await assetDetail(agent, await assetCalled(agent, q)));
  const left: Record<string, number> = {};
  const some = <T>(what: string, list: T[], max: number): T[] => {
    if (list.length > max) left[what] = list.length - max;
    return list.slice(0, max);
  };
  const cut = {
    ...a,
    names: some("names", a.names, 100),
    services: some("services", a.services, 100).map((s) => ({ ...s, ...(s.banner && { banner: s.banner.slice(0, 300) }), endpoints: s.endpoints.slice(0, 10) })),
    certificates: some("certificates", a.certificates, 20).map((c) => ({ ...c, names: c.names.slice(0, 30) })),
    dns: some("dns", a.dns, 100),
    relations: some("relations", a.relations, 100),
    subdomains: some("subdomains", a.subdomains, 200),
  };
  return { ...cut, ...(Object.keys(left).length && { leftOut: left }) };
}

// ---------------------------------------------------------------------------
// Screenshots
//
// A program adds them, and reads what is said about them. Looking at one, blacking something out, sharing it outside the team
// and deleting it are for people. It has to be able to read there: that an asset is there at all is an answer.

type About = z.infer<typeof agentPictureAbout>;
/** Where a program can put a picture, asked before the file comes and again when it is there. */
async function placeFor(agent: SessionUser, asset: Row<"InventoryAsset">, { service, ...about }: About) {
  const source = await sourceOf(agent);
  if (!reachesCustomer(source, asset.customerId)) agentError(409, "An administrator took this customer away from this source. Ask them to add it again.");
  // Nothing puts a picture in a queue, so a source whose every word waits for somebody can't bring any.
  if (source.may.sees !== "auto") agentError(403, "An administrator has to look at everything this source reports, and screenshots can't wait for that. Ask them to trust it with what it sees.");
  if (!service || about.serviceId) return { source, about };
  const [port, transport = "tcp"] = service.split("/");
  const found = await db.InventoryService.where({ assetId: asset.id, port: Number(port), transport }).select("id").first();
  return { source, about: { ...about, serviceId: found?.id ?? agentError(400, `service: ${port}/${transport} isn't on ${asset.key}. Add it to the asset first, or leave it out.`) } };
}

export async function addAssetPicture(agent: SessionUser, assetId: string, file: Buffer, name: string, said: About) {
  assertAgentMay(agent, "inventory");
  assertAgentMay(agent, "inventory_read");
  const asset = await assetById(agent, assetId);
  if (!asset) noAsset();
  const { source, about } = await placeFor(agent, asset, said);
  const { id, already } = await takeImage(asset, { file, name, ...about }, { byId: isOwnKey(agent) ? agent.id : null, sourceId: source.id }, agent.id);
  return {
    audit: already ? null : ({ action: "added_asset_image", entityType: "inventory", entityId: asset.id, metadata: { name: asset.key } } satisfies AgentAudit),
    screenshotId: id,
    assetId: asset.id,
    already,
    message: already ? "This screenshot was there already." : `Added to ${asset.key}. Only the team sees it, until a person shares it.`,
  };
}

/** Which asset a tool means, and what is said about the picture, for the pass that sends the file. */
export async function agentPicturePlace(agent: SessionUser, { caption, url, service, capturedAt, ...which }: z.infer<typeof agentScreenshotSchema>) {
  assertAgentMay(agent, "inventory");
  assertAgentMay(agent, "inventory_read");
  const asset = await assetCalled(agent, which);
  const { about } = await placeFor(agent, asset, { caption, url, service, capturedAt, serviceId: null, endpointId: null });
  return { assetId: asset.id, ...about };
}

/** What is said about the pictures of an asset. The pictures themselves are for people. */
export async function agentAssetPictures(agent: SessionUser, id: string) {
  assertAgentMay(agent, "inventory_read");
  const asset = await assetById(agent, id);
  if (!asset) noAsset();
  return (await imagesOf(agent, asset.id)).map((i) => ({
    id: i.id,
    caption: i.caption,
    /** What was open. */
    url: i.url,
    service: i.service && { id: i.service.id, port: i.service.port, transport: i.service.transport },
    page: i.endpoint && { id: i.endpoint.id, host: i.endpoint.host, path: i.endpoint.path },
    /** The one that stands for the asset. */
    primary: i.primary,
    shared: i.shared,
    capturedAt: i.capturedAt,
    addedAt: i.addedAt,
    width: i.width,
    height: i.height,
    source: i.source?.name ?? "",
    by: i.by?.name ?? "",
  }));
}

// ---------------------------------------------------------------------------
// Networks

const netFor = (n: NetNode) => ({ net: n.net, name: n.name, addresses: n.count, assetId: n.id });
/** The networks and domains there, from the top, or what is directly in one of them. */
export async function agentNetworks(agent: SessionUser, q: z.infer<typeof agentNetworksQuery>) {
  assertAgentMay(agent, "inventory_read");
  const whose = await whoseFor(agent, q.customer);
  if (q.net) {
    const range = parseNetwork(q.net);
    if (!range) agentError(400, "net: send a network such as 10.42.0.0/16.");
    const spaces = q.network ? [await spaceCalled(whose, q.network)] : await db.InventorySpace.where({ customerId: whose.id }).select("id", "name", "kind").all().then((all) => all.filter((s) => s.kind === (isPrivate(range.first) ? "internal" : "public")));
    if (spaces.length > 1) agentError(400, `network: say which one: ${spaces.map((s) => s.name).join(", ")}.`);
    return { customer: shown(whose), network: spaces[0]?.name ?? null, net: range.text, networks: spaces[0] ? (await childrenOf(agent, whose.id, spaces[0].id, range)).map(netFor) : [] };
  }
  const { spaces, public: pub, domains, moreDomains, counts } = await overviewOf(agent, whose.id);
  /** Of very many only the first are here. How many aren't is said: search_assets finds those. */
  const left = (n: number) => (n ? { more: n } : {});
  return {
    customer: shown(whose),
    internal: spaces.map((s) => ({ network: s.name, addresses: s.count, networks: s.nets.map(netFor), ...left(s.more) })),
    public: { addresses: pub.count, networks: pub.nets.map(netFor), hosted: pub.hosted.map((h) => ({ provider: h.provider, region: h.region, addresses: h.count })), ...left(pub.more) },
    domains: domains.map((d) => ({ domain: d.domain, names: d.count, assetId: d.id })),
    ...(moreDomains && { moreDomains }),
    counts,
  };
}

/** What a program was let in to there, and what becomes of what it sends. */
export async function agentListInventories(agent: SessionUser) {
  assertAgentMay(agent, "inventory_read", "inventory");
  const [canRead, canAdd] = [reads(agent), agentMay(agent, "inventory")];
  const whose = await agentInventories(agent);
  const spaces = canRead ? await db.InventorySpace.where({ kind: "internal" }).where((s) => or(s.customerId.in(whose.flatMap((w) => w.id ?? [])), whose.some((w) => !w.id) ? s.customerId.isNull() : s.customerId.in([]))).orderBy((s) => s.order.asc()).select("customerId", "name").all() : [];
  const source = canAdd ? await db.InventorySource.where({ key: agentSourceKey(agent.id) }).first() : null;
  return {
    canRead,
    canAdd,
    inventories: whose.map((w) => ({ ...shown(w), ...(canRead && { networks: spaces.filter((s) => s.customerId === w.id).map((s) => s.name) }) })),
    ...(canAdd && { newAssets: source && (source.rules as { creates?: string }).creates === "auto" ? "They are added at once." : "They wait until a person accepts them." }),
  };
}
