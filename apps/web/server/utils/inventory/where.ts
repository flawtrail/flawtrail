import {
  ENVIRONMENT_FIELD, EXPOSURES, PROVIDERS, asksVersion, countriesCalled, daysOf, domainKey, isAssetType, isDayFilter, isWho, likeText, parseIp, parseNetwork, providerName, readPorts, readSearch, servicesCalled, softwareIs,
  type AssetField, type AssetType, type SearchFilter,
} from "@flawtrail/core/inventory";
import { SEVERITIES } from "@flawtrail/core";
import { loadedLanguages } from "@flawtrail/i18n";
import { and, anyOf, contains, everything, hasSome, holds, isEmpty, joined, lacks, matches, not, nothing, only, or, saysMatch, sql, startsWith, type On, type Where } from "@flawtrail/db";
import type { ServiceData } from "@flawtrail/db/inventory";
import type { SessionUser } from "../auth";
import { LIST_KINDS, OWNERS, isChange, isHosted, listRules, ownersSeen, within, type Filters, type ListRules } from "../inventory";
import { imagesFor } from "./images";
import { softwareCalled, systemsCalled } from "./software";

// Which assets a list, a count or a change to many is about. The filters come from the page's address and from what
// somebody wrote in the search box, and both mean the same: port=443 is port:443.

type Assets = Where<"InventoryAsset">;
/** Those that take several values. One that begins with ! is one that it mustn't have. */
/** What a country can be called when somebody writes it. */
const COUNTRY_LANGUAGES = loadedLanguages();
type ListFilter = Exclude<SearchFilter, "state" | "seen" | "first" | "changed" | "expires">;
interface Asked {
  lists: Partial<Record<ListFilter, readonly string[]>>;
  days: Partial<Record<"seen" | "first" | "changed" | "expires" | "stale", number>>;
  /** Fields of an administrator's own, by key. */
  fields: Record<string, readonly unknown[]>;
}

/**
 * The assets of one inventory that fit these filters, of those that this person sees. A filter on something that they don't
 * see finds nothing: how many it finds would tell them what is in it. So does one that nobody can read.
 */
export async function assetsFor(user: SessionUser, customerId: string | null, f: Filters, given?: ListRules): Promise<Assets> {
  const seen = given ?? (await listRules(user, customerId));
  const rules: Assets[] = [inventoryScope(user), (a) => and(a.customerId.eq(customerId), a.mergedIntoId.isNull())];
  if (seen.hidden.length) rules.push((a) => a.type.notIn(seen.hidden));
  const types: AssetType[] = f.type?.filter(isAssetType) ?? (f.kind ? [...LIST_KINDS[f.kind]] : []);
  if (types.length) rules.push((a) => a.type.in(types));
  rules.push(...placeOf(f, seen));

  const said = saidIn(f, seen);
  const states = said.filters.state?.map((s) => s.toLowerCase()) ?? [f.state ?? "active"];
  if (!states.includes("any")) rules.push(either(states, (s) => (a) => a.state.eq(s)));
  for (const word of said.words) rules.push(searched(word));
  for (const word of said.not) rules.push(except(searched(word)));

  const { lists, days, fields } = asked(f);
  const [more, again] = [written(said), { lists: {}, days: {}, fields: {} } as Asked];
  // What was written is added to the filters that were chosen. One that was chosen as well has to fit both.
  for (const part of ["lists", "days", "fields"] as const)
    for (const [key, value] of Object.entries(more[part])) Object.assign(key in { lists, days, fields }[part] ? again[part] : { lists, days, fields }[part], { [key]: value });
  for (const one of [{ lists, days, fields }, again]) rules.push(...(await rulesFor(user, customerId, one, seen)));
  return (a) => and(...rules.map((r) => r(a)));
}

const saidIn = (f: Filters, seen: ListRules) => readSearch(f.q ?? "", [...seen.fields.values()].filter((d) => d.filterable).map((d) => d.key));
const asked = (f: Filters): Asked => ({
  lists: Object.fromEntries((["port", "service", "software", "os", "exposure", "tag", "owner", "environment", "system", "hosting", "regions", "country", "asn", "hostname", "finding", "screenshot", "source"] as const).flatMap((k) => (f[k]?.length ? [[k, f[k]]] : []))),
  days: Object.fromEntries((["seen", "first", "changed", "expires", "stale"] as const).flatMap((k) => (f[k] ? [[k, f[k]]] : []))),
  fields: fieldsIn(f.fields),
});
function written({ filters: { state: _, ...filters }, fields, stale }: ReturnType<typeof readSearch>): Asked {
  const out: Asked = { lists: {}, days: {}, fields };
  for (const [key, values] of Object.entries(filters)) {
    // 0 days: nothing was seen, found or changed in none.
    if (isDayFilter(key)) out.days[key] = daysOf(values[0]!) ?? 0;
    else out.lists[key as ListFilter] = values;
  }
  if (stale) out.days.stale = daysOf(stale) ?? 0;
  return out;
}

/** The part of the inventory that the page is about. */
function placeOf(f: Filters, seen: ListRules): Assets[] {
  const out: Assets[] = [];
  const place: Assets[] = [];
  if (f.space) place.push(f.provider && !f.net && f.space === seen.internet.space ? isHosted(seen) : (a) => a.spaceId.eq(f.space!));
  if (f.net) {
    const n = parseNetwork(f.net);
    place.push(n ? within(n) : nothing);
  }
  if (f.provider) place.push((a) => a.provider.eq(f.provider === "none" ? "" : f.provider!));
  if (f.region !== undefined) place.push((a) => a.region.eq(f.region === "none" ? "" : f.region!));
  // Domains aren't in a network: those there are the ones that lead to an address in it. And the hosts of a domain are the addresses its names lead to.
  if (place.length) out.push(f.kind === "domains" ? (a) => a.relationsFrom.some((r) => and(...now(r), r.to.some((t) => and(...place.map((p) => p(t)))))) : (a) => and(...place.map((p) => p(a))));
  if (f.registered) {
    const name = domainKey(f.registered) ?? "";
    out.push(f.kind === "hosts" ? (a) => a.relationsTo.some((r) => and(...now(r), r.from.some((d) => and(d.type.eq("domain"), d.registered.eq(name))))) : (a) => a.registered.eq(name));
  }
  return out;
}
/** A name that leads to an address, and still does. */
const now = (r: On<"InventoryRelation">) => [r.kind.eq("resolves_to"), r.endedAt.isNull()];

const except = (rule: Assets): Assets => (a) => not(rule(a));
const either = (values: readonly string[], rule: (value: string) => Assets): Assets => anyOf(...values.map(rule));
/** What it has to be and what it mustn't. A value that begins with ! itself is written %21. */
function parted(values: readonly string[] = []): { yes: string[]; no: string[] } {
  const plain = (v: string) => v.replace(/^%21/, "!");
  return { yes: values.filter((v) => !v.startsWith("!")).map(plain), no: values.filter((v) => v.startsWith("!")).map((v) => plain(v.slice(1))) };
}

const SERVING = ["port", "service", "software"] as const;
type Serves = Record<(typeof SERVING)[number], (value: string) => Where<"InventoryService">>;
const servesFor = async (lists: Asked["lists"], seen: ListRules): Promise<Serves> => ({
  port: (v) => {
    const p = readPorts(v);
    return p ? (s) => and(p.from === p.to ? s.port.eq(p.from) : and(s.port.gte(p.from), s.port.lte(p.to)), p.transport ? s.transport.eq(p.transport) : everything()) : nothing;
  },
  service: (v) => (s) => (v.includes("*") ? matches(s.name, v) : s.name.in(servicesCalled(v))),
  software: await softwareCalled(lists.software, seen),
});
/** Port, service and software that go together are one service: nginx on 8443, not nginx somewhere and something on 8443. */
const servicesIn = (lists: Asked["lists"], serves: Serves): Where<"InventoryService">[] =>
  SERVING.flatMap((key) => {
    const { yes } = parted(lists[key]);
    const some = yes.filter((v) => v !== "any" && v !== "none");
    return [...(some.length ? [anyOf(...some.map(serves[key]))] : []), ...(yes.includes("any") ? [everything] : [])];
  });
/** The open services that these filters are about, for counting what is on them. */
export async function servicesFor(f: Filters, seen: ListRules): Promise<Where<"InventoryService">> {
  const lists = { ...written(saidIn(f, seen)).lists, ...asked(f).lists };
  const rules = servicesIn(lists, await servesFor(lists, seen));
  return (s) => and(s.state.eq("open"), ...rules.map((r) => r(s)));
}

/** One product on one port of an asset. */
export interface FoundSoftware {
  id: string;
  port: number;
  transport: string;
  name: string;
  product: string;
  version: string;
}
/** What a search about ports, services or software found on each of these assets, so that nobody has to open them to see it. */
export async function foundOn(ids: string[], f: Filters, seen: ListRules): Promise<Map<string, FoundSoftware[]>> {
  const lists = { ...written(saidIn(f, seen)).lists, ...asked(f).lists };
  const out = new Map<string, FoundSoftware[]>();
  if (!ids.length || !SERVING.some((key) => parted(lists[key]).yes.some((v) => v !== "none"))) return out;
  const software = parted(lists.software).yes.filter((v) => v !== "any" && v !== "none");
  const rows = await db.InventoryService.where((s) => s.assetId.in(ids)).where(await servicesFor(f, seen)).orderBy([(s) => s.port.asc(), (s) => s.transport.asc()]).select("id", "assetId", "port", "transport", "name", "product", "version", "data").all();
  for (const { assetId, data, product, version, ...service } of rows) {
    const beside = ((data as ServiceData).software ?? []).map((s) => ({ product: s.product ?? "", version: s.version ?? "" }));
    const all = [{ product, version }, ...beside];
    const those = software.length ? all.filter((s, i) => software.some((v) => softwareIs(v, s)) && all.findIndex((x) => x.product === s.product && x.version === s.version) === i) : all.slice(0, 1);
    out.set(assetId, [...(out.get(assetId) ?? []), ...those.map((s) => ({ ...service, ...s }))]);
  }
  return out;
}

async function rulesFor(user: SessionUser, customerId: string | null, { lists, days, fields }: Asked, seen: ListRules): Promise<Assets[]> {
  const out: Assets[] = [];
  /** One of these, and none of those. */
  const add = (values: readonly string[] | undefined, rule: (value: string) => Assets) => {
    const { yes, no } = parted(values);
    if (yes.length) out.push(either(yes, rule));
    for (const v of no) out.push(except(rule(v)));
  };

  const serves = await servesFor(lists, seen);
  const chosen = SERVING.map((key) => parted(lists[key]).yes).filter((yes) => yes.length);
  if (chosen.length) {
    const [service, fits] = [servicesIn(lists, serves), [] as Assets[]];
    if (chosen.every((yes) => yes.includes("none"))) fits.push((a) => a.services.none((s) => s.state.eq("open")));
    if (chosen.every((yes) => yes.some((v) => v !== "none"))) fits.push((a) => a.services.some((s) => and(s.state.eq("open"), ...service.map((r) => r(s)))));
    out.push(anyOf(...fits));
  }
  for (const key of SERVING)
    for (const v of parted(lists[key]).no) out.push(v === "none" ? (a) => a.services.some((s) => s.state.eq("open")) : (a) => a.services.none((s) => and(s.state.eq("open"), v === "any" ? everything() : serves[key](v)(s))));

  add(lists.exposure, (v) => ((EXPOSURES as readonly string[]).includes(v.toLowerCase()) ? (a) => a.exposure.eq(v.toLowerCase()) : nothing));
  const systems = await systemsCalled(customerId, lists.os ?? []);
  add(lists.os, (v) => (a) => (v === "none" ? a.os.eq("") : asksVersion(v) ? a.os.in(systems(v)) : matches(a.os, v, { part: true })));
  add(lists.hosting, (v) => (a) => (v === "none" ? a.provider.eq("") : or(matches(a.provider, v), a.provider.in(Object.keys(PROVIDERS).filter((key) => providerName(key).toLowerCase().includes(v.toLowerCase()))))));
  add(lists.regions, (v) => (a) => (v === "none" ? a.region.eq("") : matches(a.region, v)));
  add(lists.country, (v) => (a) => (v === "none" ? a.country.eq("") : or(matches(a.country, v), a.country.in(countriesCalled(v, COUNTRY_LANGUAGES)))));
  add(lists.screenshot, (v) => (/^(?:any|yes|true)$/i.test(v) ? (a) => a.images.some(imagesFor(user)) : /^(?:none|no|false)$/i.test(v) ? (a) => a.images.none(imagesFor(user)) : nothing));
  add(lists.asn, (v) => (a) => (/^(?:as)?\d{1,10}$/i.test(v) ? a.asn.eq(Number(v.replace(/^as/i, ""))) : matches(a.asnName, v, { part: true })));
  add(lists.hostname, (v) => (a) => {
    if (v === "none") return a.hostname.eq("");
    if (v === "any") return a.hostname.neq("");
    // The names of an asset have an index, and its hostname is one of them.
    const known = v.split("*").reduce((long, part) => (part.length > long.length ? part : long), "");
    return and(known.length > 2 ? contains(a.names, known) : everything(), matches(a.hostname, v, { part: true }));
  });
  if (lists.environment && !seen.fields.has(ENVIRONMENT_FIELD)) out.push(nothing);
  else add(lists.environment, (v) => (a) => (v === "none" ? a.environment.eq("") : matches(a.environment, v)));

  if (lists.tag) {
    const has = await tagsCalled(customerId, lists.tag);
    const { yes, no } = parted(lists.tag);
    const tagged = (v: string): Assets => (v === "none" ? (a) => and(isEmpty(a.tags), isEmpty(a.inheritedTags)) : has(v).length ? (a) => or(hasSome(a.tags, has(v)), hasSome(a.inheritedTags, has(v))) : nothing);
    // Tags are the one filter where several mean all of them.
    out.push(...yes.map(tagged), ...no.map((v) => except(tagged(v))));
  }
  if (lists.owner) {
    const [owners, who] = [ownersSeen(seen), await whoIs(lists.owner)];
    if (!owners.length) out.push(nothing);
    else add(lists.owner, (v) => (a) => (v === "none" ? a.contacts.none((c) => c.field.in(owners)) : a.contacts.some((c) => and(c.field.in(owners), who(v)(c)))));
  }
  if (lists.system) {
    const said = parted(lists.system);
    const known = await db.System.where(systemScope(user.inventory?.through ?? user)).where((s) => or(...[...said.yes, ...said.no].flatMap((v) => [s.id.eq(v), matches(s.key, v), matches(s.name, v, { part: true })]))).select("id", "key", "name").all();
    // The whole name first: "Payments" isn't "Payments gateway" as well.
    const called = (v: string) => {
      const exact = known.filter((s) => s.id === v || [s.key, s.name].some((n) => n.toLowerCase() === v.toLowerCase()));
      return (exact.length || !v.replaceAll("*", "") ? exact : known.filter((s) => likeText(v, s.name) || likeText(v, s.key))).map((s) => s.id);
    };
    add(lists.system, (v) => (a) => (v === "none" ? a.systemId.isNull() : a.systemId.in(called(v))));
  }
  if (lists.finding) {
    const mine = await findingScope(user);
    const linked = (rule: Where<"Finding">): Assets => (a) => a.findings.some((l) => l.finding.some((f) => and(mine(f), rule(f))));
    const { yes, no } = parted(lists.finding.map((v) => v.toLowerCase()));
    const severity = yes.filter((v) => (SEVERITIES as readonly string[]).includes(v));
    if (yes.includes("none")) out.push(except(linked(everything)));
    else if (yes.some((v) => !severity.includes(v) && v !== "any" && v !== "open")) out.push(nothing);
    // finding:critical is one that is still open. finding:any,critical is one that was fixed as well.
    else if (yes.length) out.push(linked((f) => and(severity.length ? f.severity.in(severity) : everything(), yes.includes("any") ? everything() : isOpen(f))));
    for (const v of no) out.push(except(linked((f) => (v === "any" ? everything() : and(isOpen(f), v === "open" ? everything() : f.severity.eq(v))))));
  }
  if (lists.source) {
    // Where something comes from is for those who work here.
    const sources = user.outside ? [] : await db.InventorySource.select("id", "key", "kind", "name").all();
    const called = (v: string) => sources.filter((s) => s.id === v || s.kind === v.toLowerCase() || s.key.split(":").some((k) => k === v.toLowerCase()) || likeText(v, s.name)).map((s) => s.id);
    if (user.outside) out.push(nothing);
    else add(lists.source, (v) => {
      const ids = called(v);
      return ids.length ? (a) => hasSome(a.sources, ids) : nothing;
    });
  }

  for (const [key, values] of Object.entries(fields)) out.push(...(await fieldRules(seen.fields.get(key), values)));

  const day = (n: number | undefined, rule: (from: Date, n: number) => Assets) => {
    if (n !== undefined) out.push(n > 0 ? rule(new Date(Date.now() - n * DAY), n) : nothing);
  };
  day(days.seen, (from) => (a) => a.lastSeenAt.gte(from));
  day(days.stale, (from) => (a) => a.lastSeenAt.lt(from));
  day(days.first, (from) => (a) => a.firstSeenAt.gte(from));
  day(days.changed, (from) => (a) => a.changes.some((c) => and(c.customerId.eq(customerId), c.at.gte(from), isChange(c))));
  // Those that expired already and are still there too.
  day(days.expires, (_, n) => (a) => a.certificates.some((u) => and(u.endedAt.isNull(), u.certificate.some((c) => c.notAfter.lte(new Date(Date.now() + n * DAY))))));
  return out;
}
const DAY = 86_400_000;
/** What isn't fixed yet. Until its report is delivered, a finding has no status. */
const isOpen: Where<"Finding"> = (f) => and(f.state.neq("dismissed"), or(f.status.isNull(), f.status.in(["open", "in_progress", "ready_for_retest"])));

/** The tags of this inventory that somebody means by a word: "pci" is PCI, and prod* are all that begin so. */
async function tagsCalled(customerId: string | null, said: readonly string[]): Promise<(value: string) => string[]> {
  const { yes, no } = parted(said);
  if ([...yes, ...no].every((v) => v === "none")) return () => [];
  // Whole lists first: there are few of those, and many assets have the same.
  const lists = ["tags", "inheritedTags"].map((c) => (c === "tags" ? sql`SELECT DISTINCT tags AS list` : sql`SELECT DISTINCT "inheritedTags"`)).map((s) => sql`${s} FROM ${only("InventoryAsset", (a) => a.customerId.eq(customerId))}`);
  const all = (await db.rows(sql`SELECT DISTINCT unnest(list) AS tag FROM (${joined(lists, " UNION ")}) x`, { tag: "text" })).map((r) => r.tag);
  return (v) => {
    const exact = all.filter((t) => t.toLowerCase() === v.toLowerCase());
    return exact.length || !v.includes("*") ? exact : all.filter((t) => likeText(v, t));
  };
}

/** Who somebody means: user:<id>, group:<id>, name:<text>, or a part of a name. */
async function whoIs(said: readonly string[]): Promise<(value: string) => Where<"InventoryContact">> {
  const { yes, no } = parted(said);
  const names = [...yes, ...no].filter((v) => v !== "none" && !/^(?:user|group|name):/.test(v));
  const [users, groups] = names.length
    ? await Promise.all([db.User.where((u) => or(...names.map((n) => matches(u.name, n, { part: true })))).select("id", "name").limit(500).all(), db.Group.where((g) => or(...names.map((n) => matches(g.name, n, { part: true })))).select("id", "name").limit(500).all()])
    : [[], []];
  return (v) => {
    const [, kind, id] = /^(user|group|name):(.*)$/s.exec(v) ?? [];
    if (kind) return (c) => (kind === "user" ? c.userId.eq(id!) : kind === "group" ? c.groupId.eq(id!) : c.name.eq(id!));
    const called = (all: { id: string; name: string }[]) => all.filter((x) => likeText(v, x.name)).map((x) => x.id);
    return (c) => or(c.userId.in(called(users)), c.groupId.in(called(groups)), matches(c.name, v, { part: true }));
  };
}

/** A field of an administrator's own. The values from the address are the ones it has; one that was written can be a part. */
async function fieldRules(field: AssetField | undefined, values: readonly unknown[]): Promise<Assets[]> {
  if (!field?.filterable) return [nothing];
  const { key, type } = field;
  const said = parted(values.filter((v) => typeof v === "string"));
  const other = values.filter((v) => typeof v !== "string");
  const who = isWho(type) ? await whoIs(said.yes.concat(said.no)) : null;
  const is = (v: string): Assets => {
    if (who) return (a) => (v === "none" ? a.contacts.none((c) => c.field.eq(key)) : a.contacts.some((c) => and(c.field.eq(key), who(v)(c))));
    if (v === "none") return (a) => lacks(a.fields, key);
    if (type === "boolean") return (a) => (/^(?:true|yes|ja|1)$/i.test(v) ? holds(a.fields, { [key]: true }) : /^(?:false|no|nei|0)$/i.test(v) ? holds(a.fields, { [key]: false }) : nothing());
    if (type === "number") return (a) => (v.trim() && Number.isFinite(Number(v)) ? holds(a.fields, { [key]: Number(v) }) : nothing());
    return (a) => saysMatch(a.fields, key, v);
  };
  const has = (v: unknown): Assets => (a) => or(holds(a.fields, { [key]: v }), holds(a.fields, { [key]: [v] }));
  return [...(said.yes.length || other.length ? [anyOf(...said.yes.map(is), ...other.map(has))] : []), ...said.no.map((v) => except(is(v)))];
}
/** What stands in `fields`. Nothing that can be read means no filter, as with an old address. */
function fieldsIn(raw: string | undefined): Record<string, unknown[]> {
  try {
    const v: unknown = raw && JSON.parse(raw);
    if (!v || typeof v !== "object" || Array.isArray(v)) return {};
    const given = Object.entries(v).map(([k, x]) => [k, [x].flat().filter((y) => ["string", "number", "boolean"].includes(typeof y)).slice(0, 20)] as const);
    return Object.fromEntries(given.filter(([, x]) => x.length).slice(0, 10));
  } catch {
    return {};
  }
}

/** An address, a network, the beginning of an address, or a part of a name. */
function searched(word: string): Assets {
  const ip = parseIp(word);
  if (ip) return (a) => or(a.key.eq(ip.text), and(a.type.eq("network"), a.ipKey.lte(ip.key), a.ipLast.gte(ip.key)));
  const net = word.includes("/") ? parseNetwork(word) : null;
  if (net) return within(net);
  // Digits alone can be a part of a name as well: 1073 is in web-1073.
  if (/^[\d.]*\.[\d.]*$/.test(word) || /^[\da-f]*:[\da-f:]*$/i.test(word)) return (a) => startsWith(a.key, word.toLowerCase());
  // All that it is called stands there in small letters: its key, its name, its hostname and the names that lead to it.
  return word.includes("*") ? (a) => and(...word.toLowerCase().split("*").filter(Boolean).map((part) => contains(a.names, part))) : (a) => contains(a.names, word.toLowerCase());
}
