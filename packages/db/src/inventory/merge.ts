import { appliesTo, canonical, sameValue, type AssetType } from "@flawtrail/core/inventory";
import { and } from "@prisma/orm-postgres/orm-client";
import type { Db, ModelName, Row } from "../client";
import { newId } from "../ids";
import { asIs, sql, type Sql } from "../sql";
import { lockInventory, logChange, networksCount, partsOf, resettle, type By } from "./edit";
import { InventoryError, portName, sha, takeIn } from "./intake";
import { assetFields, byHand } from "./policy";
import { change, put, type Column } from "./put";
import { grouped } from "./settle";

// Two assets that turn out to be one, and one that turns out to be two.
//
// The one that goes keeps its row and what was said about its fields, and points at the one that stays: that is how a source that
// only knows the old name still finds it (intake.ts), and what makes undoing exact. What hangs on it goes along, and is written
// down in InventoryMerge.moved. Undoing puts back what is still as the merge left it. What somebody or something said since
// stays on the one that was kept.

type Asset = Row<"InventoryAsset">;
/** Every source adds to these; the others are one answer. */
const LISTS = ["tags", "tagsOff", "names"];
/** A row as PostgreSQL writes it in Json. Dates have one length less when they are whole seconds, and still sort as text. */
type Raw = Record<string, unknown> & { id: string };

/** What hangs on an asset and goes along with it. */
const ALONG = ["InventoryService", "InventoryApi", "InventoryEndpoint", "InventoryObservation", "InventoryRecord", "InventoryRelation", "InventoryDns", "InventoryCertificateUse", "InventoryExposure", "InventoryImage", "InventoryNote", "InventoryFinding", "InventorySnapshot", "InventoryProposal"] as const;
type Along = (typeof ALONG)[number];

interface Moved {
  /** Rows that went along, with what they said before about where they belong. */
  went: Partial<Record<Along, Raw[]>>;
  /** Rows of the one that stays, which took something over from their like: before and after. */
  grew: Partial<Record<Along | "InventoryAsset", { id: string; was: Record<string, unknown>; is: Record<string, unknown> }[]>>;
  /** What was said about the one that goes, now also about the one that stays. */
  facts: { id: string; field: string }[];
  /** Tags and names that came to a list of the one that stays. `made`: that source had none there before. */
  lists: { id: string; added: string[]; made: boolean }[];
  /** Said about both, so one of them was too many. Whole, to put back. */
  dropped: Partial<Record<"InventoryRelation" | "InventoryCertificateUse" | "InventoryFinding", Raw[]>>;
}
const nothingMoved = (): Moved => ({ went: {}, grew: {}, facts: [], lists: [], dropped: {} });

const COLUMN: Record<string, Column> = {
  id: "text", assetId: "text", serviceId: "text", endpointId: "text", fromId: "text", toId: "text", findingId: "text", certificateId: "text", observationId: "text", sourceId: "text", byId: "text", createdById: "text",
  asId: "text", key: "text", hash: "text", kind: "text", state: "text", name: "text", product: "text", version: "text", level: "text", how: "text", note: "text", tls: "boolean", held: "boolean", primary: "boolean", ttl: "integer", data: "jsonb", value: "jsonb",
  sources: "text[]",
  observedAt: "timestamp", firstSeenAt: "timestamp", lastSeenAt: "timestamp", goneAt: "timestamp", endedAt: "timestamp", createdAt: "timestamp",
};
const DROPPED = {
  InventoryRelation: ["id", "fromId", "toId", "kind", "data", "sourceId", "held", "firstSeenAt", "lastSeenAt", "endedAt"],
  InventoryCertificateUse: ["id", "certificateId", "assetId", "serviceId", "key", "sourceId", "firstSeenAt", "lastSeenAt", "endedAt"],
  InventoryFinding: ["id", "findingId", "assetId", "serviceId", "endpointId", "observationId", "key", "createdById", "createdAt"],
} as const;

/** What such a row can't be without. It can be gone by the time it is put back. */
const PARENT = {
  InventoryRelation: { table: "InventoryAsset", by: ["fromId", "toId"] },
  InventoryCertificateUse: { table: "InventoryCertificate", by: ["certificateId"] },
  InventoryFinding: { table: "Finding", by: ["findingId"] },
} as const satisfies Record<keyof typeof DROPPED, { table: ModelName; by: string[] }>;
/** Things somebody would miss: what was deleted among these since a merge doesn't come back with undoing it. */
const LOST: readonly string[] = ["InventoryService", "InventoryImage", "InventoryNote", "InventoryFinding"];

const read = async (tx: Db, table: ModelName, where: Sql) => (await tx.rows(sql`SELECT to_jsonb(t) AS r FROM ${asIs(`"${table}"`)} t WHERE ${where}`, { r: "json" })).map((x) => x.r as unknown as Raw);
const any = (list: readonly string[]) => sql`ANY(${[...list]}::text[])`;
/** Changes rows by id. Each only in the columns that it has. */
async function set(tx: Db, table: ModelName, rows: readonly Raw[]): Promise<void> {
  for (const [names, list] of grouped(rows, (r) => Object.keys(r).filter((k) => k !== "id").sort().join())) {
    if (names) for (let i = 0; i < list.length; i += 5000) await change(tx, table, Object.fromEntries(names.split(",").map((n) => [n, COLUMN[n]!])), list.slice(i, i + 5000));
  }
}
const pick = (row: Raw, names: readonly string[]): Raw => ({ id: row.id, ...Object.fromEntries(names.map((n) => [n, row[n] ?? null])) });
const text = (v: unknown) => (v === null || v === undefined ? "" : String(v));
const first = (a: unknown, b: unknown) => (text(a) <= text(b) ? a : b);
const last = (a: unknown, b: unknown) => (text(a) >= text(b) ? a : b);
/** Two that were seen by turns: from the first time to the last, and over only when both are. */
const both = (a: Raw, b: Raw) => ({ firstSeenAt: first(a.firstSeenAt, b.firstSeenAt), lastSeenAt: last(a.lastSeenAt, b.lastSeenAt) });
const ended = (a: Raw, b: Raw) => (a.endedAt && b.endedAt ? last(a.endedAt, b.endedAt) : null);

/** Takes what hangs on one asset to another: all of it, or a few services with what is on them. */
class Move {
  readonly moved = nothingMoved();
  /** Which service and endpoint of the other one stands for each. */
  private readonly services = new Map<string, string>();
  get samePorts() {
    return [...this.services].filter(([from, to]) => from !== to).length;
  }
  private readonly endpoints = new Map<string, string>();
  private ports = new Map<string, string>();

  constructor(
    private readonly tx: Db,
    private readonly from: Pick<Asset, "id" | "customerId">,
    private readonly to: Pick<Asset, "id" | "customerId">,
  ) {}

  private async go(table: Along, rows: { row: Raw; to: Record<string, unknown> }[]) {
    if (!rows.length) return;
    await set(this.tx, table, rows.map((r) => ({ id: r.row.id, ...r.to })));
    (this.moved.went[table] ??= []).push(...rows.map((r) => pick(r.row, Object.keys(r.to))));
  }
  private async grow(table: Along, rows: { row: Raw; is: Record<string, unknown> }[]) {
    const changed = rows.filter((r) => canonical(pick(r.row, Object.keys(r.is))) !== canonical({ id: r.row.id, ...r.is }));
    await set(this.tx, table, changed.map((r) => ({ id: r.row.id, ...r.is })));
    if (changed.length) (this.moved.grew[table] ??= []).push(...changed.map((r) => { const { id, ...was } = pick(r.row, Object.keys(r.is)); return { id, was, is: r.is }; }));
  }
  private async drop(table: keyof typeof DROPPED, rows: Raw[]) {
    if (!rows.length) return;
    await this.tx.run(sql`DELETE FROM ${asIs(`"${table}"`)} WHERE id = ${any(rows.map((r) => r.id))}`);
    (this.moved.dropped[table] ??= []).push(...rows.map((r) => pick(r, DROPPED[table])));
  }

  /** The same port is one service afterwards. What was seen last is how it is, unless a person corrected it. */
  async someServices(ids: readonly string[] | null): Promise<void> {
    const { tx, from, to } = this;
    const mine = await read(tx, "InventoryService", ids ? sql`t."assetId" = ${from.id} AND t.id = ${any(ids)}` : sql`t."assetId" = ${from.id}`);
    const theirs = new Map((await read(tx, "InventoryService", sql`t."assetId" = ${to.id}`)).map((s) => [portName(s as never), s]));
    this.ports = new Map(mine.map((s) => [s.id, portName(s as never)]));
    for (const s of mine) this.services.set(s.id, theirs.get(portName(s as never))?.id ?? s.id);
    await this.go("InventoryService", mine.filter((s) => this.services.get(s.id) === s.id).map((row) => ({ row, to: { assetId: to.id } })));

    const same = mine.flatMap((s) => { const there = theirs.get(portName(s as never)); return there ? [{ s, there }] : []; });
    await this.grow("InventoryService", same.map(({ s, there }) => {
      const better = !!s.held !== !!there.held ? !!s.held : text(s.lastSeenAt) > text(there.lastSeenAt);
      const now = better ? s : there;
      const facts = { name: now.name || (better ? there.name : s.name), product: now.product, version: now.version, state: now.state, goneAt: now.goneAt ?? null, tls: now.tls, data: { ...((better ? there : s).data as object), ...(now.data as object) }, held: !!s.held || !!there.held, sourceId: now.sourceId ?? null };
      return { row: there, is: { ...facts, ...both(s, there) } };
    }));
    if (!same.length) return;

    // Move a document's identity with its service, never copying the originals into the undo journal.
    // When both have a document for the same host, keep their histories separate like endpoint journals.
    const docs = await read(tx, "InventoryApi", sql`t."serviceId" = ${any(same.map((x) => x.s.id))}`);
    if (docs.length) {
      const taken = new Set((await read(tx, "InventoryApi", sql`t."serviceId" = ${any(same.map((x) => x.there.id))}`)).map(d => canonical([d.serviceId, d.host])));
      await this.go("InventoryApi", docs.flatMap(row => {
        const serviceId = this.services.get(row.serviceId as string)!;
        return taken.has(canonical([serviceId, row.host])) ? [] : [{ row, to: { serviceId } }];
      }));
    }

    const place = (e: Raw) => canonical([this.services.get(e.serviceId as string) ?? e.serviceId, e.host, e.path, e.kind, e.method]);
    const [ends, there] = await Promise.all([read(tx, "InventoryEndpoint", sql`t."serviceId" = ${any(same.map((x) => x.s.id))}`), read(tx, "InventoryEndpoint", sql`t."serviceId" = ${any(same.map((x) => x.there.id))}`)]);
    const at = new Map(there.map((e) => [place(e), e]));
    for (const e of ends) this.endpoints.set(e.id, at.get(place(e))?.id ?? e.id);
    await this.go("InventoryEndpoint", ends.filter((e) => !at.has(place(e))).map((row) => ({ row, to: { serviceId: this.services.get(row.serviceId as string) } })));
    // Revision numbers and schema references belong to their own endpoint. On a collision keep the destination's journal intact.
    await this.grow("InventoryEndpoint", ends.flatMap((e) => {
      const old = at.get(place(e));
      if (!old) return [];
      const data = !e.method && text(e.lastSeenAt) > text(old.lastSeenAt) ? e.data : old.data;
      return [{ row: old, is: { data, ...both(e, old) } }];
    }));
  }

  private readonly service = (row: Raw) => (row.serviceId ? (this.services.get(row.serviceId as string) ?? (row.serviceId as string)) : null);
  private readonly endpoint = (row: Raw) => (row.endpointId ? (this.endpoints.get(row.endpointId as string) ?? (row.endpointId as string)) : null);

  /** What was seen, said and written about it. With `only` that is what stands on the services that went. */
  async rest(only: "services" | "all"): Promise<void> {
    const { tx, from, to } = this;
    const mine = (table: ModelName) => read(tx, table, only === "all" ? sql`t."assetId" = ${from.id}` : sql`t."assetId" = ${from.id} AND t."serviceId" = ${any([...this.services.keys()])}`);

    const seen = (await mine("InventoryObservation")).map((row) => ({ row, to: { assetId: to.id, serviceId: this.service(row), hash: this.sighting(to.id, row) } }));
    const known = new Set((await tx.rows(sql`SELECT "sourceId" AS s, hash AS h, to_jsonb("firstAt") #>> '{}' AS f FROM "InventoryObservation" WHERE "assetId" = ${to.id} AND hash = ${any(seen.map((s) => s.to.hash))}`, { s: "text", h: "text", f: "text" })).map((x) => `${x.s} ${x.h} ${x.f}`));
    // The very same sighting of both stays where it is.
    await this.go("InventoryObservation", seen.filter((s) => !known.has(`${text(s.row.sourceId)} ${s.to.hash} ${text(s.row.firstAt)}`)));

    const uses = new Map((await read(tx, "InventoryCertificateUse", sql`t."assetId" = ${to.id}`)).map((u) => [text(u.key), u]));
    const used = (await mine("InventoryCertificateUse")).map((row) => ({ row, to: { assetId: to.id, serviceId: this.service(row), key: `${text(row.key).split(":")[0]}:${to.id}:${this.service(row) ?? ""}` } }));
    await this.go("InventoryCertificateUse", used.filter((u) => !uses.has(u.to.key)));
    await this.grow("InventoryCertificateUse", used.flatMap((u) => { const old = uses.get(u.to.key); return old ? [{ row: old, is: { ...both(u.row, old), endedAt: ended(u.row, old) } }] : []; }));
    await this.drop("InventoryCertificateUse", used.filter((u) => uses.has(u.to.key)).map((u) => u.row));

    const exposures = new Map((await read(tx, "InventoryExposure", sql`t."assetId" = ${to.id}`)).map((e) => [text(e.key), e]));
    const reached = (await mine("InventoryExposure")).map((row) => {
      // Which of its addresses it was about stays in the key, as intake.ts writes it: the most open one counts.
      const about = text(row.key).split("|")[1] ?? (only === "all" ? from.id : "");
      return { row, to: { assetId: to.id, serviceId: this.service(row), key: `${to.id}:${text(row.sourceId)}:${this.service(row) ?? ""}:${text(row.via)}${about && about !== to.id ? `|${about}` : ""}` } };
    });
    await this.go("InventoryExposure", reached.filter((e) => !exposures.has(e.to.key)));
    await this.grow("InventoryExposure", reached.flatMap(({ row, to: { key } }) => {
      const old = exposures.get(key);
      return old && !old.held && (row.held || text(row.observedAt) > text(old.observedAt)) ? [{ row: old, is: { level: row.level, how: row.how, note: row.note, held: row.held, observedAt: row.observedAt, byId: row.byId ?? null } }] : [];
    }));

    // One picture stands for an asset.
    const main = await read(tx, "InventoryImage", sql`t."assetId" = ${to.id} AND t."primary"`);
    await this.go("InventoryImage", (await mine("InventoryImage")).map((row) => ({ row, to: { assetId: to.id, serviceId: this.service(row), endpointId: this.endpoint(row), primary: !!row.primary && !main.length } })));
    await this.go("InventoryNote", (await mine("InventoryNote")).map((row) => ({ row, to: { assetId: to.id, serviceId: this.service(row) } })));

    const there = new Set((await read(tx, "InventoryFinding", sql`t."assetId" = ${to.id}`)).map((f) => text(f.key)));
    const findings = (await mine("InventoryFinding")).map((row) => ({ row, to: { assetId: to.id, serviceId: this.service(row), endpointId: this.endpoint(row), key: `${text(row.findingId)}:${to.id}:${this.service(row) ?? ""}:${this.endpoint(row) ?? ""}` } }));
    await this.go("InventoryFinding", findings.filter((f) => !there.has(f.to.key)));
    await this.drop("InventoryFinding", findings.filter((f) => there.has(f.to.key)).map((f) => f.row));
  }

  /** As intake.ts counts it, so that the next delivery goes on where the last one was. */
  private sighting(assetId: string, row: Raw): string {
    return row.kind === "service" && row.serviceId && this.ports.has(row.serviceId as string) ? sha(`${assetId} ${this.ports.get(row.serviceId as string)} ${canonical(row.data)}`) : text(row.hash);
  }

  /** What belongs to the asset itself. */
  async itself(): Promise<void> {
    const { tx, from, to } = this;
    const records = (await tx.rows(sql`SELECT id, "sourceId" AS source, hash, encode(sha256(convert_to(${`${this.to.customerId ?? "own"} ${to.id} `} || body, 'UTF8')), 'hex') AS next FROM "InventoryRecord" WHERE "assetId" = ${from.id}`, { id: "text", source: "text", hash: "text", next: "text" }));
    const had = new Set((await tx.rows(sql`SELECT "sourceId" AS s, hash AS h FROM "InventoryRecord" WHERE hash = ${any(records.map((r) => r.next))}`, { s: "text", h: "text" })).map((r) => `${r.s} ${r.h}`));
    await this.go("InventoryRecord", records.filter((r) => !had.has(`${r.source} ${r.next}`)).map((r) => ({ row: { id: r.id, assetId: from.id, hash: r.hash }, to: { assetId: to.id, hash: r.next } })));

    const relations = await read(tx, "InventoryRelation", sql`t."fromId" = ${any([from.id, to.id])} OR t."toId" = ${any([from.id, to.id])}`);
    const isMine = (r: Raw) => r.fromId === from.id || r.toId === from.id;
    const pair = (r: Raw) => { const swap = (id: unknown) => (id === from.id ? to.id : (id as string)); return { fromId: swap(r.fromId), toId: swap(r.toId) }; };
    const name = (r: Raw) => { const p = pair(r); return `${p.fromId} ${p.toId} ${text(r.kind)}`; };
    const there = new Map(relations.filter((r) => !isMine(r)).map((r) => [name(r), r]));
    const mine = relations.filter(isMine);
    const self = (r: Raw) => pair(r).fromId === pair(r).toId;
    const twice = mine.filter((r) => !self(r) && there.has(name(r)));
    await this.go("InventoryRelation", mine.filter((r) => !self(r) && !there.has(name(r))).map((row) => ({ row, to: pair(row) })));
    await this.grow("InventoryRelation", twice.map((r) => {
      const old = there.get(name(r))!;
      // An observation on an alias must not erase a maintained note, end or
      // ownership. grow() records the previous values for an undo.
      const kept = old.held ? old : r.held ? r : null;
      const is = kept ? { ...both(r, old), held: true, data: kept.data, sourceId: kept.sourceId, endedAt: kept.endedAt }
        : { ...both(r, old), endedAt: ended(r, old) };
      return { row: old, is };
    }));
    await this.drop("InventoryRelation", [...twice, ...mine.filter(self)]);

    const dns = new Map((await read(tx, "InventoryDns", sql`t."assetId" = ${to.id}`)).map((d) => [`${text(d.type)} ${text(d.value)}`, d]));
    const names = await read(tx, "InventoryDns", sql`t."assetId" = ${from.id}`);
    await this.go("InventoryDns", names.filter((d) => !dns.has(`${text(d.type)} ${text(d.value)}`)).map((row) => ({ row, to: { assetId: to.id } })));
    await this.grow("InventoryDns", names.flatMap((d) => { const old = dns.get(`${text(d.type)} ${text(d.value)}`); return old ? [{ row: old, is: { ...both(d, old), endedAt: ended(d, old) } }] : []; }));

    for (const table of ["InventorySnapshot", "InventoryProposal"] as const) {
      const rows = await read(tx, table, table === "InventoryProposal" ? sql`t."assetId" = ${from.id} AND t.state = 'open'` : sql`t."assetId" = ${from.id}`);
      await this.go(table, rows.map((row) => ({ row, to: { assetId: to.id } })));
    }
  }

  /**
   * What sources and people said about its fields counts for the other one too, unless the same source already said something about
   * that. `as` keeps which of the two it was about: what comes in later about one doesn't push out what was said about the other.
   */
  async facts(gone: Asset, kept: Asset, by: By): Promise<void> {
    const { tx } = this;
    const [all, defs, hand] = await Promise.all([tx.InventoryFact.where((f) => f.assetId.in([gone.id, kept.id])).all(), assetFields(tx, { archived: true }), byHand(tx)]);
    const of = new Map(defs.map((d) => [d.key, d]));
    const there = new Map(all.filter((f) => f.assetId === kept.id).map((f) => [`${f.sourceId} ${f.field}`, f]));
    const now = new Date();
    const rows: Record<string, unknown>[] = [];
    const lists = new Map<string, { source: string; field: string; add: string[]; at: Date; held: boolean; byId: string | null }>();
    const add = (source: string, field: string, list: string[], at: Date, held: boolean, byId: string | null) => {
      const l = lists.get(`${source} ${field}`) ?? { source, field, add: [], at, held, byId };
      lists.set(`${source} ${field}`, { ...l, add: [...l.add, ...list], at: at > l.at ? at : l.at });
    };
    const shown = new Set(kept.tags.map((t) => t.toLowerCase()));
    for (const f of all.filter((x) => x.assetId === gone.id)) {
      const known = f.sourceId === hand.id || there.has(`${f.sourceId} ${f.field}`);
      const list = f.value as string[];
      if (f.field === "names") add(f.sourceId, "names", list, f.observedAt, f.held, f.byId);
      // A tag that somebody took off the one that goes stays on the other, where nobody did.
      else if (f.field === "tagsOff") add(f.sourceId, "tagsOff", list.filter((t) => !shown.has(t.toLowerCase())), f.observedAt, f.held, f.byId);
      // The same source goes on saying what it says about the other one, and that would take these off again.
      else if (f.field === "tags" && known) add(hand.id, "tags", list.filter((t) => !shown.has(t.toLowerCase())), now, true, by.byId);
      else if (f.field !== "name" && !there.has(`${f.sourceId} ${f.field}`)) {
        const def = of.get(f.field);
        if (!def || appliesTo(def, kept.type as AssetType)) rows.push({ ...f, id: newId(), assetId: kept.id, origin: { as: gone.id, ...(f.origin as object | null) } });
      }
    }
    this.moved.facts = rows.map((r) => ({ id: r.id as string, field: r.field as string }));
    // Found by its old address and names from now on.
    add(hand.id, "names", [gone.key, gone.name, gone.hostname].filter(Boolean), now, false, by.byId);
    const longer: Raw[] = [];
    for (const l of lists.values()) {
      const old = there.get(`${l.source} ${l.field}`);
      const had = (old?.value as string[] | undefined) ?? [];
      const have = new Set(had.map((t) => t.toLowerCase()));
      const added = [...new Map(l.add.filter((t) => !have.has(t.toLowerCase())).map((t) => [t.toLowerCase(), t])).values()];
      if (!added.length) continue;
      const id = old?.id ?? newId();
      this.moved.lists.push({ id, added, made: !old });
      if (old) longer.push({ id, value: [...had, ...added] });
      else rows.push({ id, assetId: kept.id, sourceId: l.source, field: l.field, value: added, held: l.held, observedAt: l.at, receivedAt: now, byId: l.byId, recordId: null, origin: null });
    }
    await put(tx, "InventoryFact", FACT, rows, ["assetId", "field", "sourceId"], [], ["origin"]);
    await set(tx, "InventoryFact", longer);
  }
}

/** Which kinds can be the same thing: a machine is known by its address, its name or what it is. */
const MACHINES = ["ip", "host", "device"];
export const canBeOne = (a: string, b: string): boolean => a === b || (MACHINES.includes(a) && MACHINES.includes(b));

/** The asset that this one is part of by now: itself, when nobody merged it. */
export async function keptOf(db: Db, id: string): Promise<string> {
  const rows = await db.rows(
    sql`WITH RECURSIVE up AS (SELECT id, "mergedIntoId", 0 AS n FROM "InventoryAsset" WHERE id = ${id} UNION ALL SELECT a.id, a."mergedIntoId", up.n + 1 FROM "InventoryAsset" a JOIN up ON a.id = up."mergedIntoId" WHERE up.n < 50)
      SELECT id FROM up ORDER BY n DESC LIMIT 1`,
    { id: "text" },
  );
  return rows[0]?.id ?? id;
}
/** Two assets of one customer, with nobody else at their inventory until this is done. */
async function pairFor(tx: Db, keptId: string, goneId: string): Promise<[Asset, Asset]> {
  const find = () => tx.InventoryAsset.where((a) => a.id.in([keptId, goneId])).all();
  const customer = (await find())[0]?.customerId ?? null;
  await lockInventory(tx, customer);
  const rows = await find();
  const [kept, gone] = [rows.find((a) => a.id === keptId), rows.find((a) => a.id === goneId)];
  if (!kept || !gone) throw new InventoryError("One of the two isn't there any more.");
  if (kept.id === gone.id) throw new InventoryError("Choose two different assets.");
  if (kept.customerId !== gone.customerId) throw new InventoryError("Only assets of the same customer can become one.");
  return [kept, gone];
}

export interface Merged {
  mergeId: string;
  /** How the one that stays is now. */
  asset: Asset;
  /** How much of what went along, by table. */
  moved: Partial<Record<Along, number>>;
  /** How many ports were on both, and are one now. */
  samePorts: number;
}

/** Makes one of two: `goneId` becomes part of `keptId`. In a transaction of its own, or in yours. */
export async function mergeAssets(db: Db, keptId: string, goneId: string, by: By): Promise<Merged> {
  return db.transaction(async (tx) => {
    const [kept, gone] = await pairFor(tx, keptId, goneId);
    if (kept.mergedIntoId || gone.mergedIntoId) throw new InventoryError("One of the two was merged with another one already.");
    if (!canBeOne(kept.type, gone.type)) throw new InventoryError("These two are different kinds of things, so they can't be the same one.");
    const move = new Move(tx, gone, kept);
    await move.someServices(null);
    await move.rest("all");
    await move.itself();
    await move.facts(gone, kept, by);
    const [was] = await read(tx, "InventoryAsset", sql`t.id = ${kept.id}`);
    const [other] = await read(tx, "InventoryAsset", sql`t.id = ${gone.id}`);
    const seen = {
      firstSeenAt: was!.firstSeenAt && other!.firstSeenAt ? first(was!.firstSeenAt, other!.firstSeenAt) : (was!.firstSeenAt ?? other!.firstSeenAt), lastSeenAt: last(was!.lastSeenAt, other!.lastSeenAt) ?? null,
      sources: [...new Set([...kept.sources, ...gone.sources])],
    };
    await set(tx, "InventoryAsset", [{ id: kept.id, ...seen }]);
    move.moved.grew.InventoryAsset = (["firstSeenAt", "lastSeenAt", "sources"] as const).map((k) => ({ id: kept.id, was: { [k]: was![k] ?? null }, is: { [k]: seen[k] ?? null } }));

    const mergeId = newId();
    await tx.InventoryMerge.create({ id: mergeId, customerId: kept.customerId, keptId, goneId, moved: move.moved as never, byId: by.byId });
    await tx.InventoryAsset.where({ id: gone.id }).updateFirst({ mergedIntoId: kept.id, revision: gone.revision + 1 });
    await tx.InventoryAsset.where({ id: kept.id }).updateFirst({ revision: kept.revision + 1 });
    await resettle(tx, [kept.id], by);
    await networksCount(tx, [gone.id]);
    await logChange(tx, kept, by, "merged", gone.key, null, { merge: mergeId, id: gone.id, name: gone.name });
    const size = (of: Partial<Record<string, unknown[]>>) => Object.fromEntries(Object.entries(of).map(([k, v]) => [k, v!.length]));
    return { mergeId, asset: (await tx.InventoryAsset.first({ id: kept.id }))!, moved: size(move.moved.went), samePorts: move.samePorts };
  }, LONG);
}
const LONG = { timeout: 120_000 };

/** Does it, says what came of it, and takes it back: how it will be is only known for certain by doing it. */
export async function tryOut<T>(db: Db, work: (tx: Db) => Promise<T>): Promise<T> {
  class Back extends Error {}
  let done: { value: T } | undefined;
  try {
    await db.transaction(async (tx) => {
      done = { value: await work(tx) };
      throw new Back();
    }, LONG);
  } catch (e) {
    if (!(e instanceof Back) || !done) throw e;
  }
  return done!.value;
}

export interface Undone {
  keptId: string;
  goneId: string;
  /** Fields that say something else since then. That stays on the one that was kept. */
  stays: string[];
  /** What was deleted since then, by table. It doesn't come back. */
  lost: Partial<Record<Along, number>>;
  /** The findings that aren't linked to it any more, so that a page can count those that its reader may see. */
  unlinked: string[];
}

/** Makes two of them again. What was merged later has to be undone first, where one of the two went on into another. */
export async function undoMerge(db: Db, mergeId: string, by: By): Promise<Undone> {
  return db.transaction(async (tx) => {
    const found = await tx.InventoryMerge.first({ id: mergeId });
    if (!found) throw new InventoryError("That merge isn't there any more.");
    const [kept, gone] = await pairFor(tx, found.keptId, found.goneId);
    const merge = (await tx.InventoryMerge.first({ id: mergeId }))!;
    if (merge.undoneAt || gone.mergedIntoId !== kept.id) throw new InventoryError("This was undone already.");
    if (kept.mergedIntoId) throw new InventoryError(`${kept.key} became part of another asset since. Undo that first.`);
    const moved = { ...nothingMoved(), ...(merge.moved as unknown as Moved) };
    const lost: Undone["lost"] = {};
    const unlinked: string[] = [];
    const stays = new Set<string>();

    for (const table of ALONG) {
      const rows = moved.went[table] ?? [];
      if (!rows.length) continue;
      const now = new Map((await read(tx, table, sql`t.id = ${any(rows.map((r) => r.id))}`)).map((r) => [r.id, r]));
      if (LOST.includes(table) && now.size < rows.length) lost[table] = rows.length - now.size;
      if (table === "InventoryFinding") unlinked.push(...rows.filter((r) => !now.has(r.id)).map((r) => text(r.key).split(":")[0]!));
      // Services go last, with all that is on them by now.
      if (table === "InventoryService") continue;
      const back = rows.flatMap((r) => {
        const n = now.get(r.id);
        if (!n) return [];
        if (table === "InventoryRelation") return [{ id: r.id, ...Object.fromEntries((["fromId", "toId"] as const).filter((k) => r[k] === gone.id && n[k] === kept.id).map((k) => [k, gone.id])) }];
        // One that somebody took elsewhere since stays there.
        return table === "InventoryEndpoint" || table === "InventoryApi" || n.assetId === kept.id ? [r] : [];
      });
      await set(tx, table, back);
    }
    // From where one of the two could be reached, and we heard since.
    await tx.run(sql`UPDATE "InventoryExposure" SET "assetId" = ${gone.id}, key = ${gone.id} || ':' || "sourceId" || '::' || via WHERE "assetId" = ${kept.id} AND "serviceId" IS NULL AND split_part(key, '|', 2) = ${gone.id} AND NOT id = ${any((moved.went.InventoryExposure ?? []).map((e) => e.id))}`);
    // The ports that came along, and those that were found at it since.
    const parts = await partsOf(tx, [gone.id]);
    const since = await tx.InventoryService.where({ assetId: kept.id }).where((s) => s.asId.in(parts)).select("id", "asId").all();
    await set(tx, "InventoryService", since.filter((s) => s.asId === gone.id).map((s) => ({ id: s.id, asId: null })));
    const back = new Move(tx, kept, gone);
    await back.someServices([...new Set([...(moved.went.InventoryService ?? []), ...since].map((s) => s.id))]);
    await back.rest("services");

    for (const [table, rows] of Object.entries(moved.grew) as [Along, NonNullable<Moved["grew"][Along]>][]) {
      const now = new Map((await read(tx, table, sql`t.id = ${any(rows.map((r) => r.id))}`)).map((r) => [r.id, r]));
      const same = (r: (typeof rows)[number]) => { const n = now.get(r.id); return !!n && canonical(pick(n, Object.keys(r.is))) === canonical({ id: r.id, ...r.is }); };
      await set(tx, table, rows.filter(same).map((r) => ({ id: r.id, ...r.was })));
    }
    await factsBack(tx, kept, gone, new Set(parts), by);
    const facts = new Map((await tx.InventoryFact.where((f) => f.id.in([...moved.facts, ...moved.lists].map((x) => x.id))).select("id", "value", "held").all()).map((f) => [f.id, f]));
    for (const f of moved.facts) if (facts.get(f.id)?.held) stays.add(f.field);
    const over: string[] = [];
    const shorter: Raw[] = [];
    for (const l of moved.lists) {
      const added = new Set(l.added.map((t) => t.toLowerCase()));
      const value = ((facts.get(l.id)?.value ?? []) as string[]).filter((t) => !added.has(t.toLowerCase()));
      if (l.made && !value.length) over.push(l.id);
      else if (facts.has(l.id)) shorter.push({ id: l.id, value });
    }
    await set(tx, "InventoryFact", shorter);
    if (over.length) await tx.InventoryFact.where((f) => f.id.in(over)).deleteAndCount();
    for (const [table, rows] of Object.entries(moved.dropped) as [keyof typeof DROPPED, Raw[]][]) {
      const parent = PARENT[table];
      const there = new Set((await read(tx, parent.table, sql`t.id = ${any(rows.flatMap((r) => parent.by.map((k) => r[k] as string)))}`)).map((r) => r.id));
      await put(tx, table, Object.fromEntries(DROPPED[table].map((n) => [n, COLUMN[n]!])), rows.filter((r) => parent.by.every((k) => there.has(r[k] as string))), ["id"]);
    }

    await tx.InventoryAsset.where({ id: gone.id }).updateFirst({ mergedIntoId: null, revision: gone.revision + 1 });
    await tx.InventoryAsset.where({ id: kept.id }).updateFirst({ revision: kept.revision + 1 });
    await tx.InventoryMerge.where({ id: mergeId }).updateFirst({ undoneAt: new Date(), undoneById: by.byId });
    await resettle(tx, [kept.id, gone.id], by);
    await networksCount(tx, [kept.id, gone.id]);
    await logChange(tx, kept, by, "separated", gone.key, null, { merge: mergeId, id: gone.id, name: gone.name });
    await logChange(tx, gone, by, "separated", kept.key, null, { merge: mergeId, id: kept.id, name: kept.name });
    return { keptId: kept.id, goneId: gone.id, stays: [...stays], lost, unlinked };
  }, LONG);
}

/** What was said about the one that goes back, also what came in since: the newest of it counts there again. */
async function factsBack(tx: Db, kept: Asset, gone: Asset, parts: ReadonlySet<string>, by: By): Promise<void> {
  const all = await tx.InventoryFact.where((f) => f.assetId.in([kept.id, gone.id])).all();
  const theirs = all.filter((f) => f.assetId === kept.id && parts.has((f.origin as { as?: string } | null)?.as ?? ""));
  const had = new Map(all.filter((f) => f.assetId === gone.id).map((f) => [`${f.sourceId} ${f.field}`, f]));
  const newer = theirs.filter((f) => f.sourceId !== by.sourceId && !(had.get(`${f.sourceId} ${f.field}`)?.observedAt.getTime()! >= f.observedAt.getTime()));
  const about = (f: Row<"InventoryFact">) => { const { as, ...origin } = f.origin as { as: string }; return as === gone.id ? (Object.keys(origin).length ? origin : null) : f.origin; };
  if (theirs.length) await tx.InventoryFact.where((f) => f.id.in(theirs.map((x) => x.id))).deleteAndCount();
  await put(tx, "InventoryFact", FACT, newer.map((f) => ({ ...f, id: newId(), assetId: gone.id, origin: about(f) })), ["assetId", "field", "sourceId"], ["value", "held", "observedAt", "receivedAt", "byId", "origin"], ["origin"]);
}

export interface Parts {
  /** Ids of services and of external ids, and names as sources reported them. */
  services: string[];
  externals: string[];
  names: string[];
}
/** Another machine than was thought: some of what is known about one asset goes to another one, or to a new one. */
export async function separate(db: Db, assetId: string, parts: Parts, target: { assetId: string } | { type: AssetType; value: string; network?: string }, by: By): Promise<{ assetId: string; created: boolean }> {
  if (!parts.services.length && !parts.externals.length && !parts.names.length) throw new InventoryError("Choose what belongs to the other one.");
  return db.transaction(async (tx) => {
    const customerId = (await tx.InventoryAsset.where({ id: assetId }).select("customerId").first())?.customerId ?? null;
    await lockInventory(tx, customerId);
    let toId = "assetId" in target ? target.assetId : "";
    if (!("assetId" in target)) {
      const { results } = await takeIn(tx, { source: await byHand(tx), customerId, assets: [target], byId: by.byId, held: true });
      if (results[0]!.result === "rejected") throw new InventoryError(results[0]!.why[0] ?? "That can't be added.");
      if (results[0]!.result !== "created") throw new InventoryError(`${results[0]!.what} is here already. Choose it from the list.`);
      toId = results[0]!.assetId!;
    }
    const [from, to] = await pairFor(tx, assetId, toId);
    if (from.mergedIntoId || to.mergedIntoId) throw new InventoryError("One of the two was merged with another one already.");

    const ports = (await tx.InventoryService.where({ assetId: from.id }).where((x) => x.id.in(parts.services)).select("port", "transport").all()).map(portName);
    const move = new Move(tx, from, to);
    await move.someServices(parts.services);
    await move.rest("services");
    // The same port was there already: that one took over what was on it.
    if (parts.services.length) await tx.InventoryService.where({ assetId: from.id }).where((x) => x.id.in(parts.services)).deleteAndCount();
    const mine = parts.externals.length ? await partsOf(tx, [from.id]) : [];
    const externals = mine.length ? await tx.InventoryExternal.where((e) => and(e.id.in(parts.externals), e.assetId.in(mine))).updateAndCount({ assetId: to.id }) : 0;
    const names = await namesGo(tx, from.id, to.id, parts.names);
    if (!("assetId" in target)) {
      // It was seen when what came with it was.
      await tx.run(sql`UPDATE "InventoryAsset" a SET "firstSeenAt" = x.f, "lastSeenAt" = x.l FROM (SELECT min("firstSeenAt") AS f, max("lastSeenAt") AS l FROM "InventoryService" WHERE "assetId" = ${to.id}) x WHERE a.id = ${to.id} AND x.f IS NOT NULL`);
    }
    // What came with it, came from somewhere. The other one keeps its own: they did report it.
    await tx.run(sql`UPDATE "InventoryAsset" a SET sources = ARRAY(SELECT unnest(a.sources) UNION SELECT "sourceId" FROM "InventoryFact" WHERE "assetId" = a.id UNION SELECT "sourceId" FROM "InventoryExternal" WHERE "assetId" = a.id
      UNION SELECT "sourceId" FROM "InventoryObservation" WHERE "assetId" = a.id UNION SELECT "sourceId" FROM "InventoryService" WHERE "assetId" = a.id AND "sourceId" IS NOT NULL) WHERE a.id = ${to.id}`);
    await resettle(tx, [from.id, to.id], by);
    const what = { ports, names, ids: externals };
    await logChange(tx, from, by, "separated", to.key, null, { id: to.id, name: to.name, ...what });
    await logChange(tx, to, by, "separated", from.key, null, { id: from.id, name: from.name, from: true, ...what });
    return { assetId: to.id, created: !("assetId" in target) };
  }, LONG);
}
/** Names that sources reported, from one asset to another. Says which of them there were. */
async function namesGo(tx: Db, fromId: string, toId: string, names: readonly string[]): Promise<string[]> {
  if (!names.length) return [];
  const gone = new Set(names.map((n) => n.toLowerCase()));
  const all = await tx.InventoryFact.where((f) => and(f.assetId.in([fromId, toId]), f.field.in(["names", "hostname"]))).all();
  const went = new Set<string>();
  const rows: Raw[] = [];
  const over: string[] = [];
  const news: Record<string, unknown>[] = [];
  for (const f of all.filter((x) => x.assetId === fromId)) {
    const value = [f.value].flat() as string[];
    const take = value.filter((n) => gone.has(n.toLowerCase()));
    if (!take.length) continue;
    for (const n of take) went.add(n);
    const there = all.find((x) => x.assetId === toId && x.field === f.field && x.sourceId === f.sourceId);
    if (f.field === "names") rows.push({ id: f.id, value: value.filter((n) => !take.includes(n)) }, ...(there ? [{ id: there.id, value: [...new Set([...(there.value as string[]), ...take])] }] : []));
    else over.push(f.id);
    if (!there) news.push({ ...f, id: newId(), assetId: toId, value: f.field === "names" ? take : f.value });
  }
  await set(tx, "InventoryFact", rows);
  if (over.length) await tx.InventoryFact.where((f) => f.id.in(over)).deleteAndCount();
  await put(tx, "InventoryFact", FACT, news, ["assetId", "field", "sourceId"], [], ["origin"]);
  return [...went];
}
const FACT = { id: "text", assetId: "text", sourceId: "text", field: "text", value: "jsonb", held: "boolean", origin: "jsonb", observedAt: "timestamp", receivedAt: "timestamp", byId: "text", recordId: "text" } as const;
