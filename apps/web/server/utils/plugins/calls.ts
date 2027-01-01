import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import type { H3Event } from "h3";
import { AWAY_KEPT_DAYS, AWAY_KIND_KEYS, AWAY_MAX, AWAY_NAME_MAX, ENGAGEMENT_TYPES, NARRATIVE_KEYS, awayProblem, docToMarkdown, findingRef, isAway, isPlannerRole, isSeverity, isTesterRole, joinAway, languageSchema, markdownToDoc, storedEnding, type DocNode, type Severity, type TokenRight } from "@flawtrail/core";
import { ImportError, issueFingerprint, issuesToImport } from "@flawtrail/core/imports";
import { SOURCE, text as textIn } from "@flawtrail/i18n";
import { json, addAll, allOf, always, and, type CollectionRowOf, count, dayOf, everything, type JsonValue, nothing, type On, or, OutboundError, queuePluginSchedules, requestOutbound, type Row, sql, startsWith, there, type Where } from "@flawtrail/db";
import { countScope, formatKeys, formatProblem, hostAllowed, isPluginMethod, isSecret, evidenceInput, heldBytes, inboxInput, MAX_FORMATS, missingPermissions, readFormat, refusedAt, refusedInKind, REPORT_VALUE_MAX, REQUEST_STATES, scopeDiff, scopeInput, secretHosts, triageInput, type AwayRecord, type EngagementDetail, type EngagementSummary, type EvidenceItem, type FindingDetail, type FindingSummary, type InboxReport, type PersonRecord, type PluginMethod, type PluginRunKind, type ScopeDiff, type SystemRecord, type Target, type TeamMember, type ToolInput, type ToolLevel, type ToolRequest } from "@flawtrail/plugin-kit";
import { BYTES_CALLS, CallError, MAX_FETCHED_BYTES, type RunBytes } from "@flawtrail/plugin-kit/bytes";
import { KEYS_CALLS } from "@flawtrail/plugin-kit/keys";
import { z } from "zod";
import { lockWords, type EngagementAccess, type FindingAccess } from "../access";
import type { SessionUser } from "../auth";
import { ownerList, ownersSelect } from "../parties";
import { webLink } from "../validate";
import type { ActivePlugin } from "./active";
import { attachFromPlugin, dismissFromPlugin, issueOf, markOf, reportFromPlugin } from "./inbox";
import { ringOf } from "./keys";
import type { ScanFiles } from "./scan-files";

// Everything a plugin can ask Flawtrail for. Each call has to pass three checks:
//
// 1. the plugin was given the permission (the kit's PLUGIN_METHODS);
// 2. whoever started it may do it: the person behind a button never reaches
//    more through a plugin than without one. Runs that Flawtrail starts itself
//    (events, schedules, incoming calls) have only the plugin's permissions;
// 3. the engagement isn't one that is kept away from plugins.
//
// A tool for agents is also held to its level: one that reads changes nothing.
//
// Without read:drafts a plugin sees released findings only, whoever asks.

export interface CallScope {
  plugin: ActivePlugin;
  /** Who started the run; null for Flawtrail itself. */
  person: SessionUser | null;
  event: H3Event | null;
  /** An agent uses one of the plugin's tools: how far that goes. */
  level?: ToolLevel;
  kind: PluginRunKind;
  /** The run is over: nobody waits for what is still under way. */
  over: AbortSignal;
  fetches: number;
  /** What it holds that isn't text: files, encrypted messages. */
  bytes: RunBytes;
  /** What the person is importing, for an importer that reads its files itself. */
  files?: ScanFiles;
}

const MAX_FETCHES = 200;
const MAX_RESPONSE = 5 * 1024 * 1024;
const MAX_VALUE = 64 * 1024;
const MAX_VALUES = 20_000;

export class Refusal extends Error {
  constructor(
    readonly code: "forbidden" | "not_found" | "invalid" | "conflict" | "limit" | "network",
    message: string,
  ) {
    super(message);
  }
}
const CODES: Record<number, Refusal["code"]> = { 400: "invalid", 403: "forbidden", 404: "not_found", 409: "conflict", 429: "limit" };

/** The address in links that leave Flawtrail. */
export const publicOrigin = () => URL.parse(String(useRuntimeConfig().public.origin || ""))?.origin ?? "http://localhost:3000";
const link = (path: string) => publicOrigin() + path;
const iso = (d: Date | null | undefined) => d?.toISOString() ?? null;

// ── What may be seen ──

const drafts = (s: CallScope) => s.plugin.package.manifest.permissions.includes("read:drafts");
const notExcluded: Where<"Engagement"> = (e) => e.pluginsExcluded.eq(false);
const LOCKED_AWAY = "This engagement is locked.";

/** The engagement and, for a person, what they may do in it. */
async function engagementOf(s: CallScope, id: string): Promise<{ engagement: Row<"Engagement">; access: EngagementAccess | null }> {
  const engagement = await db.Engagement.where((e) => and(e.id.eq(id), notExcluded(e))).first();
  const access = engagement && s.person ? await engagementAccessFor(s.person, engagement) : null;
  if (!engagement || (s.person && !access)) throw new Refusal("not_found", "That engagement doesn't exist, or can't be reached from here.");
  if (isAway(engagement.lock)) throw new Refusal("conflict", LOCKED_AWAY);
  return { engagement, access };
}

async function findingOf(s: CallScope, id: string): Promise<{ finding: Row<"Finding">; access: FindingAccess | null; full: boolean }> {
  const finding = await db.Finding.where((f) => and(f.id.eq(id), f.engagement.some(notExcluded))).first();
  const access = finding && s.person ? await findingAccessFor(s.person, finding) : null;
  if (!finding && (await count(db.LockedFinding.where((l) => and(l.id.eq(id), l.engagement.some(notExcluded))).where(s.person ? await lockedFindingScope(s.person) : everything).where(drafts(s) ? everything : (l) => l.releasedAt.isNotNull())))) throw new Refusal("conflict", LOCKED_AWAY);
  const full = drafts(s) && (!s.person || access?.view === "full");
  if (!finding || (s.person && !access) || (!finding.releasedAt && !full)) throw new Refusal("not_found", "That finding doesn't exist, or can't be reached from here.");
  return { finding, access, full };
}

/** The findings the plugin may read, as far as the person may too. None at all without the permission for released ones. */
async function readable(s: CallScope): Promise<Where<"Finding">> {
  if (!s.plugin.package.manifest.permissions.includes("read:findings")) return nothing;
  return allOf(s.person ? await findingScope(s.person) : everything, drafts(s) ? everything : (f) => f.releasedAt.isNotNull(), (f) => f.engagement.some(notExcluded));
}

/** Records what the plugin changed: by the person who started it, or by the plugin's own account. */
const record = (s: CallScope, a: Omit<Parameters<typeof recordActivity>[1], "actor">) => recordActivity(s.event, { ...a, actor: s.person ?? s.plugin.accountId, metadata: { ...a.metadata, plugin: s.plugin.id } });

// ── Shapes ──

const FINDING_COLUMNS = ["id", "number", "title", "severity", "cvssVector", "cvssScore", "cwe", "tags", "state", "releasedAt", "status", "dueAt", "riskUntil", "ticket", "affected", "updatedAt"] as const;
const findingSelect = db.Finding.fragment((f) => f.select(...FINDING_COLUMNS).include("engagement", (e) => always(e.select("id", "code", "title"))).include("system", (s) => s.select("id", "key", "name")));

function findingSummary(f: CollectionRowOf<ReturnType<typeof findingSelect>>, full: boolean): FindingSummary {
  return {
    id: f.id,
    ref: f.number ? findingRef(f.number, f.engagement.code) : null,
    title: f.title,
    severity: isSeverity(f.severity) ? f.severity : "info",
    cvss: f.cvssVector && f.cvssScore !== null ? { vector: f.cvssVector, score: f.cvssScore } : null,
    cwe: f.cwe,
    tags: f.tags,
    state: full ? f.state : null,
    released: !!f.releasedAt,
    releasedAt: iso(f.releasedAt),
    status: f.status as FindingSummary["status"],
    dueAt: iso(f.dueAt),
    riskUntil: iso(f.riskUntil),
    ticket: f.ticket,
    affected: f.affected,
    engagement: f.engagement,
    system: f.system,
    updatedAt: f.updatedAt.toISOString(),
    url: link(`/findings/${f.id}`),
  };
}

const teamSelect = db.EngagementMember.fragment((m) => m.orderBy((m) => m.addedAt.asc()).select("role").include("user", (u) => always(u.select("id", "name"))));
const teamOf = (members: readonly CollectionRowOf<ReturnType<typeof teamSelect>>[]): TeamMember[] => members.map((m) => ({ id: m.user.id, name: m.user.name, role: m.role }));

/** Flawtrail's own runs have nobody behind them who could change it. */
const mayManage = (s: CallScope, e: Row<"Engagement">, role?: string | null) => !e.lock && !!s.person && managesEngagement(s.person, e.status, role);

const engagementSummary = (e: Row<"Engagement"> & { customer: { name: string } | null }): EngagementSummary => ({ id: e.id, code: e.code, title: e.title, type: e.type, status: e.status, customer: e.customer?.name ?? null, startDate: iso(e.startDate), endDate: iso(e.endDate), deliveredAt: iso(e.deliveredAt), updatedAt: e.updatedAt.toISOString(), url: link(`/engagements/${e.id}`) });

/** People who work here. Those who work at a customer are nobody to book for a test. */
const colleagues = (s: CallScope): Where<"User"> => (u) => and(s.person ? peopleScope(s.person)(u) : and(u.isActive.eq(true), u.kind.eq("human")), u.customerId.isNull());

const systemRecord = (s: CollectionRowOf<ReturnType<typeof ownersSelect>>): SystemRecord => ({
  id: s.id, key: s.key, name: s.name, description: s.description, kind: s.kind, criticality: s.criticality, environment: s.environment, url: s.url, tags: s.tags,
  owners: ownerList(s).map(({ kind, name, role }) => ({ kind, name, role })),
});

const markdown = (v: unknown) => docToMarkdown(v as DocNode | null);

// ── Paging: by id, so a page stays a page while records change ──

const id = z.string().min(1).max(64);
const paging = { limit: z.number().int().min(1).max(200).default(50), after: id.nullish() };
const options = <T extends z.ZodRawShape>(shape: T) => z.object(shape).nullish().transform((v) => v ?? z.object(shape).parse({}));
const page = async <T extends { id: string }, R>(o: { limit: number }, rows: PromiseLike<T[]>, show: (row: T) => R) => {
  const all = await rows;
  const items = all.slice(0, o.limit);
  return { items: items.map(show), next: all.length > o.limit ? items.at(-1)!.id : null };
};
type WithId = Pick<On<"Finding">, "id">;
/** What comes after the page before. A page asks for one more than it shows, which tells whether there is another. */
const after = (o: { after?: string | null }) => (row: WithId) => (o.after ? row.id.gt(o.after) : everything());
const byId = (row: WithId) => row.id.asc();

// ── Storage ──

const storageScope = z.object({ finding: id.optional(), engagement: id.optional() }).nullish();
async function place(s: CallScope, scope: { finding?: string; engagement?: string } | null | undefined) {
  if (scope?.finding) {
    const { finding } = await findingOf(s, scope.finding);
    return { scope: `finding:${finding.id}`, findingId: finding.id };
  }
  if (scope?.engagement) {
    const { engagement } = await engagementOf(s, scope.engagement);
    return { scope: `engagement:${engagement.id}`, engagementId: engagement.id };
  }
  return { scope: "" };
}
const storageKey = z.string().min(1).max(200);
const toStore = z.tuple([storageKey, z.json(), z.object({ finding: id.optional(), engagement: id.optional(), ttl: z.number().min(1).max(10 * 365 * 86_400).optional() }).nullish()]);
async function storing(s: CallScope, value: unknown, o: { finding?: string; engagement?: string; ttl?: number } | null | undefined) {
  if (JSON.stringify(value).length > MAX_VALUE) throw new Refusal("limit", "A stored value can be at most 64 kB.");
  return { at: await place(s, o), data: { value: value as JsonValue, expiresAt: o?.ttl ? new Date(Date.now() + o.ttl * 1000) : null } };
}
type StorageScope = z.infer<typeof storageScope>;
/**
 * What reports show takes more than being able to open the finding or the
 * engagement: only whoever may write there changes it, and the audit log tells
 * of it. So it does of formats for importing. Null for everything else a plugin
 * stores.
 */
async function forReport(s: CallScope, key: string, value: unknown, o: StorageScope): Promise<{ changed: () => Promise<void> } | null> {
  const shown = s.plugin.package.manifest.report.find((r) => r.key === key);
  if (!shown) return forImports(s, key, value, o);
  if (!o?.finding && !o?.engagement) throw new Refusal("invalid", `Reports show "${key}", so store it with a finding or an engagement.`);
  if (JSON.stringify(value).length > REPORT_VALUE_MAX) throw new Refusal("limit", `What reports show can be at most ${REPORT_VALUE_MAX / 1024} kB.`);
  const f = o.finding ? (await findingOf(s, o.finding)).finding : null;
  const { engagement } = await writable(s, f?.engagementId ?? o.engagement!);
  if (f && s.person?.kind === "agent") await agentFinding(s.person, f.id);
  const about = f ? ({ entityType: "finding", entityId: f.id, findingId: f.id, systemId: f.systemId } as const) : ({ entityType: "engagement", entityId: engagement.id } as const);
  return { changed: () => record(s, { action: "changed_plugin_report", ...about, engagementId: engagement.id, metadata: { name: s.plugin.package.manifest.name, used: shown.label, ...(f && { number: f.number, title: f.title }) } }) };
}
/** A format that people made decides how everybody's files are read: whoever manages plugins changes it, and the audit log tells of it. */
async function forImports(s: CallScope, key: string, value: unknown, o: StorageScope): Promise<{ changed: () => Promise<void> } | null> {
  const start = formatKeys(s.plugin.package.manifest).find((k) => key.startsWith(k));
  if (!start) return null;
  if (o?.finding || o?.engagement) throw new Refusal("invalid", "A format is for everyone, so store it without a finding or an engagement.");
  if (s.person && !can(s.person, "plugins.manage")) throw new Refusal("forbidden", "Only people who manage plugins can change this.");
  const problem = value === null ? "" : formatProblem(key, value);
  if (problem) throw new Refusal("invalid", problem);
  const pluginId = s.plugin.id;
  const before = await db.PluginStore.where({ pluginId, scope: "", key }).select("value").first();
  if (value !== null && !before && (await count(db.PluginStore.where((p) => and(p.pluginId.eq(pluginId), p.scope.eq(""), startsWith(p.key, start))))) >= MAX_FORMATS) throw new Refusal("limit", `A plugin can have ${MAX_FORMATS} formats.`);
  const format = readFormat(key, value ?? before?.value)?.label ?? key.slice(start.length);
  const change = value === null ? "removed" : before ? "changed" : "added";
  return { changed: () => record(s, { action: "changed_plugin_format", entityType: "plugin", entityId: pluginId, metadata: { name: s.plugin.package.manifest.name, format, change } }) };
}
async function roomToStore(pluginId: string) {
  if ((await count(db.PluginStore.where({ pluginId }))) >= MAX_VALUES) throw new Refusal("limit", `A plugin can store ${MAX_VALUES} values.`);
}
const alive: Where<"PluginStore"> = (p) => or(p.expiresAt.isNull(), p.expiresAt.gt(new Date()));

// ── Secrets and requests ──

function secretOf(s: CallScope, key: string, kind?: "secret" | "secretUrl"): string {
  const setting = s.plugin.package.manifest.settings.find((x) => x.key === key);
  if (!setting || !isSecret(setting) || (kind && setting.type !== kind)) throw new Refusal("invalid", `The plugin has no secret "${key}".`);
  const stored = s.plugin.secrets[key];
  if (!stored) throw new Refusal("invalid", `${setting.label} isn't set. An administrator can set it in Settings → Plugins.`);
  try {
    return decryptSecret(stored);
  } catch {
    throw new Refusal("invalid", `${setting.label} can't be read any more. An administrator has to enter it again.`);
  }
}

const headerName = z.string().regex(/^[A-Za-z0-9-]{1,60}$/, "That isn't a header name.");
const headerValue = z.string().max(4000).regex(/^[\t\x20-\x7e\x80-\xff]*$/, "A header can't have line breaks.");
/** What the connection itself needs, or what would say more about Flawtrail than the plugin was given. */
/** One of its own reports in the inbox, by the names it gave it. */
const whichReport = z.object({ rule: z.string().min(1).max(200), group: z.string().max(500).optional() });
const OWN_HEADERS = new Set(["host", "content-length", "connection", "transfer-encoding", "upgrade", "te", "trailer", "expect", "cookie", "proxy-authorization", "accept-encoding"]);
const fetchInput = z.tuple([
  z.union([z.string().max(4000), z.object({ secret: z.string().max(40) })]),
  z.object({
    method: z.enum(["GET", "POST", "PUT", "PATCH", "DELETE"]).default("GET"),
    headers: z.record(headerName, headerValue).default({}),
    body: z.union([z.string().max(MAX_RESPONSE), heldBytes]).nullish(),
    /** Bytes stay here, so an answer can be a file. */
    as: z.enum(["text", "bytes"]).default("text"),
    json: z.boolean().default(false),
    auth: z.union([z.object({ bearer: z.string().max(40) }), z.object({ basic: z.tuple([z.string().max(300), z.string().max(40)]) }), z.object({ header: z.tuple([headerName.refine((name) => !OWN_HEADERS.has(name.toLowerCase()), "Flawtrail sets that header itself."), z.string().max(40), headerValue.optional()]) })]).optional(),
    timeout: z.number().min(1).max(100).optional(),
  }),
]);

/** Nor in what comes back as a file. Its length stays, because other places in it can count on that. */
function blackOut(body: Buffer, secrets: string[]): Buffer {
  for (const secret of secrets) {
    if (secret.length <= 3) continue;
    for (let at = body.indexOf(secret); at >= 0; at = body.indexOf(secret, at + 1)) body.fill("*", at, at + Buffer.byteLength(secret));
  }
  return body;
}

async function httpFetch(s: CallScope, [target, o]: z.infer<typeof fetchInput>) {
  if (++s.fetches > MAX_FETCHES) throw new Refusal("limit", `A plugin can send ${MAX_FETCHES} requests in one run.`);
  const { manifest } = s.plugin.package;
  const used: string[] = [];
  /** A secret, for this host only. */
  const secretFor = (key: string, url: URL, kind: "secret" | "secretUrl") => {
    const value = secretOf(s, key, kind);
    if (!hostAllowed(secretHosts(manifest, key), s.plugin.settings, url)) throw new Refusal("forbidden", `The secret "${key}" may not be sent to ${url.host}.`);
    used.push(value);
    return value;
  };

  let url: URL | null;
  if (typeof target === "string") url = URL.parse(target);
  else {
    url = URL.parse(secretOf(s, target.secret, "secretUrl"));
    if (url) secretFor(target.secret, url, "secretUrl");
  }
  if (!url) throw new Refusal("invalid", "That isn't a full URL.");
  if (!hostAllowed(manifest.hosts, s.plugin.settings, url)) throw new Refusal("forbidden", `The plugin may not contact ${url.host}.`);

  const headers: Record<string, string> = { "user-agent": "Flawtrail-Plugin/1" };
  for (const [k, v] of Object.entries(o.headers)) if (!OWN_HEADERS.has(k.toLowerCase())) headers[k.toLowerCase()] = v;
  if (o.json) headers["content-type"] ??= "application/json";
  if (o.auth) {
    if ("bearer" in o.auth) headers.authorization = `Bearer ${secretFor(o.auth.bearer, url, "secret")}`;
    else if ("header" in o.auth) headers[o.auth.header[0].toLowerCase()] = (o.auth.header[2] ?? "") + secretFor(o.auth.header[1], url, "secret");
    else {
      const encoded = Buffer.from(`${o.auth.basic[0]}:${secretFor(o.auth.basic[1], url, "secret")}`).toString("base64");
      used.push(encoded);
      headers.authorization = `Basic ${encoded}`;
    }
  }
  const asBytes = o.as === "bytes";
  const sent = o.body && typeof o.body !== "string" ? s.bytes.get(o.body) : (o.body ?? null);
  // Files take longer. Text doesn't, and somebody may be waiting for it.
  const longest = asBytes || sent instanceof Uint8Array ? 100 : 30;
  const r = await requestOutbound(url.href, { method: o.method, headers, body: o.method === "GET" ? null : sent, timeoutMs: Math.min(o.timeout ?? longest / 2, longest) * 1000, maxBytes: asBytes ? MAX_FETCHED_BYTES : MAX_RESPONSE, signal: s.over, allowed: process.env.PLUGIN_ALLOWED_HOSTS ?? "", setting: "PLUGIN_ALLOWED_HOSTS" });
  // An echo service would otherwise hand the plugin what it isn't given.
  const hide = (text: string) => used.reduce((t, secret) => (secret.length > 3 ? t.replaceAll(secret, "[secret]") : t), text);
  return { status: r.status, headers: Object.fromEntries(Object.entries(r.headers).filter(([k]) => k !== "set-cookie").map(([k, v]) => [k, hide(v)])), text: asBytes ? "" : hide(r.body.toString("utf8")), ...(asBytes && { bytes: await s.bytes.hold(blackOut(r.body, used)) }) };
}

// ── The calls ──

const call = <S extends z.ZodType>(input: S, work: (s: CallScope, args: z.infer<S>) => Promise<unknown>) => ({ input, work });
const text = (max: number) => z.string().trim().min(1).max(max);
const CLOSED = new Set(["closed", "cancelled"]);
/** The list that people keep comes first. */
const AFTER_PEOPLE = 1_000;
const scopeCount = (targets: Target[]) => ({ inScope: targets.filter((t) => t.inScope).length, outOfScope: targets.filter((t) => !t.inScope).length });
/** For the activity of the engagement: what is on which side now and wasn't before, and what isn't there any more. */
function scopeNews({ added, removed, change }: Pick<ScopeDiff<Target>, "added" | "removed" | "change">) {
  const all = Object.entries({ nowOutOfScope: added.filter((t) => !t.inScope), noLongerInScope: removed.filter((t) => t.inScope), nowInScope: added.filter((t) => t.inScope), noLongerOutOfScope: removed.filter((t) => !t.inScope) }).filter(([, targets]) => targets.length);
  if (!all.length) return { otherNotes: change.length };
  const andMore = all.reduce((n, [, targets]) => n + Math.max(0, targets.length - SCOPE_TOLD), 0);
  return { ...Object.fromEntries(all.map(([name, targets]) => [name, targets.slice(0, SCOPE_TOLD).map((t) => t.value.slice(0, 200))])), ...(andMore && { andMore }) };
}
const SCOPE_TOLD = 20;
const outsideName = z.string().trim().min(1).max(200);
const commentOptions = z.object({ visibility: z.enum(["internal", "shared"]).default("internal"), thread: outsideName.optional(), key: outsideName.optional(), from: z.string().trim().max(120).transform((v) => v.replace(/\s+/g, " ")).optional(), at: z.iso.datetime({ offset: true }).optional() }).nullish();

// The kit answers these, here as in the test harness.
type Shared = Record<string, { input: z.ZodType; work: (s: never, args: never) => unknown }>;
type Calls<K> = Record<keyof K, { input: z.ZodType; work: (s: CallScope, args: never) => Promise<unknown> }>;
const handing = <K extends Shared>(calls: K, scope: (s: CallScope) => unknown) => Object.fromEntries(Object.entries(calls).map(([name, { input, work }]) => [name, { input, work: async (s: CallScope, args: never) => work(scope(s) as never, args) }])) as Calls<K>;
const forBytes = <K extends Shared>(calls: K) => handing(calls, (s) => s.bytes);
const forKeys = <K extends Shared>(calls: K) => handing(calls, (s) => ({ bytes: s.bytes, keys: (name: string) => ringOf(s.plugin, name) }));

// A managed collection is opt-in. Only the server handler can open its single
// record. The caller supplies an engagement, never a document or customer ID.
const collectionName = z.string().min(1).max(40);
async function managed(s: CallScope, collection: string, engagementId: string, write = false) {
  const config = s.plugin.package.manifest.collections?.find(c => c.id === collection && c.managed);
  const user = s.person;
  const denied = () => new Refusal("forbidden", "Document collection unavailable.");
  if (!config || !user || user.outside || (s.kind !== "call" && s.kind !== "tool")) throw denied();
  const { engagement, access } = write ? await writable(s, engagementId) : await engagementOf(s, engagementId);
  if (access?.view !== "full" || engagement.lock) throw denied();
  const customer = config.owners[0] === "customer";
  let maySave = access.canWrite && s.plugin.package.manifest.permissions.includes("write:documents");
  if (customer) {
    // Customer defaults can only be opened by a person in the customer scope.
    const c = user.kind === "human" && !user.tokenId && !user.vendorId && engagement.customerId
      ? await db.Customer.where(customerScope(user)).first({ id: engagement.customerId }) : null;
    if (!c) {
      if (write) throw denied();
      return null;
    }
    maySave = maySave && !c.archived && mayManageCustomers(user);
    if (write && !maySave) throw denied();
  }
  const owner = customer ? { customerId: engagement.customerId } : { engagementId };
  const pluginId = s.plugin.id;
  const key = JSON.stringify([pluginId, collection, owner]);
  const id = "m" + createHash("sha256").update(key).digest("hex").slice(0, 40);
  return { config, where: { id, pluginId, collection, ...owner }, maySave, user };
}
const managedEdit = z.strictObject({ revision: z.int().min(0), title: z.string().trim().min(1).max(120), content: z.record(z.string(), z.unknown()) });
const managedMeta = (v: { revision: number; title: string; author: string; createdAt: Date; updatedAt?: Date }) =>
  ({ revision: v.revision, title: v.title, author: v.author, updatedAt: (v.updatedAt ?? v.createdAt).toISOString() });

const CALLS: Record<PluginMethod, { input: z.ZodType; work: (s: CallScope, args: never) => Promise<unknown> }> = {
  "engagements.list": call(z.tuple([options({ ...paging, status: z.array(z.string().max(40)).max(10).optional(), updatedAfter: z.iso.datetime().optional(), team: z.boolean().optional() })]), async (s, [o]) => {
    const rows = db.Engagement.where(s.person ? await engagementScope(s.person) : everything)
      .where(notExcluded)
      .where(after(o))
      .where((e) => and(o.status ? e.status.in(o.status) : everything(), o.updatedAfter ? e.updatedAt.gt(new Date(o.updatedAfter)) : everything()))
      .orderBy(byId)
      .limit(o.limit + 1)
      .include("customer", (c) => c.select("name"));
    if (o.team) {
      const all = await rows.include("members", (m) => m.with(teamSelect)).all();
      const writes = new Set(s.person ? (await db.Engagement.where((e) => e.id.in(all.map((x) => x.id))).where(editScope(s.person)).select("id").all()).map((e) => e.id) : []);
      return page(o, Promise.resolve(all), (e) => ({ ...engagementSummary(e), team: teamOf(e.members), canManage: mayManage(s, e, e.members.find((m) => m.user.id === s.person?.id)?.role), canWrite: writes.has(e.id) }));
    }
    return page(o, rows.all(), engagementSummary);
  }),

  "engagements.get": call(z.tuple([id]), async (s, [engagementId]): Promise<EngagementDetail> => {
    const { engagement: e, access } = await engagementOf(s, engagementId);
    const [customer, scope, systems, members] = await Promise.all([
      e.customerId ? db.Customer.where({ id: e.customerId }).select("name").first() : null,
      db.ScopeItem.where({ engagementId }).orderBy([(s) => s.order.asc(), (s) => s.createdAt.asc()]).all(),
      db.EngagementSystem.where((x) => and(x.engagementId.eq(engagementId), access?.systemIds ? x.systemId.in(access.systemIds) : everything())).select("systemId").include("system", (s) => always(s.select("id", "key", "name"))).all(),
      db.EngagementMember.where({ engagementId }).with(teamSelect).all(),
    ]);
    return {
      ...engagementSummary({ ...e, customer }),
      summary: e.summary,
      language: e.language,
      scope: scope.map((x) => ({ kind: x.kind, value: x.value, notes: x.notes, inScope: x.inScope })),
      systems: systems.map((x) => x.system),
      team: teamOf(members),
      canManage: mayManage(s, e, access?.role),
      canWrite: !!access?.canWrite,
    };
  }),
  "engagements.create": call(z.tuple([z.strictObject({ title: z.string().trim().min(1).max(200), type: z.enum(ENGAGEMENT_TYPES), summary: z.string().trim().max(4000).optional(), status: z.enum(["planned", "active"]).default("planned") })]), async (s, [{ status, ...e }]) => {
    if (!s.person || s.person.kind === "agent" || !can(s.person, "engagements.manage")) throw new Refusal("forbidden", "Only people who can plan engagements can create one.");
    const { id, code, audit } = await createEngagement(s.person, newEngagementSchema.parse(e), { status });
    await record(s, audit);
    return { id, code };
  }),
  "engagements.syncScope": call(z.tuple([id, scopeInput]), async (s, [engagementId, given]) => {
    await scopeAt(s, engagementId);
    const pluginId = s.plugin.id;
    const { first, ...plan } = await db.transaction(async (tx) => {
      // One after the other, also with whoever saves the list just now.
      await tx.run(sql`SELECT 1 FROM "Engagement" WHERE id = ${engagementId} FOR UPDATE`);
      const rows = await tx.ScopeItem.where({ engagementId }).orderBy([(i) => i.order.asc(), (i) => i.createdAt.asc()]).all();
      const mine = rows.filter((i) => i.pluginId === pluginId);
      const plan = scopeDiff(rows.filter((i) => i.pluginId !== pluginId), mine, given);
      await tx.ScopeItem.where((i) => i.id.in(plan.remove.map((r) => r.id))).deleteAndCount();
      for (const { row, target } of plan.change) await tx.ScopeItem.where({ id: row.id }).updateAndCount(target);
      await addAll(tx, "ScopeItem", plan.add.map(({ target, at }) => ({ ...target, engagementId, pluginId, order: AFTER_PEOPLE + at })));
      if (mine.some((i) => i.letGo)) await tx.ScopeItem.where({ engagementId, pluginId }).updateAndCount({ letGo: false });
      return { ...plan, first: !mine.length && plan.add.length === given.length };
    });
    if (plan.add.length || plan.change.length || plan.removed.length) await record(s, { action: "updated_scope", entityType: "engagement", entityId: engagementId, engagementId, metadata: first ? scopeCount(plan.added) : scopeNews(plan) });
    return countScope(plan);
  }),
  "engagements.leaveScope": call(z.tuple([id]), async (s, [engagementId]) => {
    await scopeAt(s, engagementId);
    await db.ScopeItem.where({ engagementId, pluginId: s.plugin.id }).updateAndCount({ letGo: true });
  }),

  "people.list": call(z.tuple([options(paging)]), async (s, [o]) => {
    return page(
      o,
      db.User.where(colleagues(s))
        .where(after(o))
        .orderBy(byId)
        .limit(o.limit + 1)
        .select("id", "name")
        .include("role", (r) => always(r.select("name", "permissions")))
        .include("vendor", (v) => v.select("name"))
        .all(),
      (u): PersonRecord => ({ id: u.id, name: u.name, role: u.role.name, vendor: u.vendor?.name ?? null, canTest: isTesterRole(u.role), canPlan: isPlannerRole(u.role) }),
    );
  }),

  "people.away": call(z.tuple([options(paging)]), async (s, [o]) => {
    if (!(await orgSettings()).timeAway) return { items: [], next: null };
    const rows = db.TimeAway.where((a) => a.user.some(colleagues(s))).where(after(o)).orderBy(byId).limit(o.limit + 1);
    return page(o, rows.all(), (a): AwayRecord => ({ id: a.id, personId: a.userId, kind: a.kind as AwayRecord["kind"], name: a.name, startDate: a.startDate, endDate: a.endDate }));
  }),
  "people.syncAway": call(
    z.tuple([
      z
        .array(
          z.strictObject({
            email: z.string().trim().toLowerCase().min(1).max(320),
            // Strict, so a plugin that passes on another kind or a reason hears that there is no place for it.
            away: z.array(z.strictObject({ kind: z.enum(AWAY_KIND_KEYS), name: z.string().trim().max(AWAY_NAME_MAX).default(""), startDate: z.iso.date(), endDate: z.iso.date() })).max(AWAY_MAX),
          }),
        )
        .min(1)
        .max(200),
    ]),
    async (s, [given]) => {
      if (s.person && !can(s.person, "users.manage")) throw new Refusal("forbidden", "Your role doesn't allow changing other people's time away.");
      if (!(await orgSettings()).timeAway) throw new Refusal("conflict", "Time away is turned off. An administrator can turn it on under Settings → Organisation and SLAs.");
      const oldest = dayOf(new Date(Date.now() - AWAY_KEPT_DAYS * 86_400_000));
      const byEmail = new Map(
        given.map((p) => {
          const away = p.away.map(({ startDate, endDate, ...a }) => ({ ...a, start: startDate, end: endDate }));
          const problem = away.map(awayProblem).find(Boolean);
          if (problem) throw new Refusal("invalid", textIn(SOURCE, `errors.away.${problem}`));
          return [p.email, joinAway(away).filter((a) => a.end >= oldest)] as const;
        }),
      );
      if (byEmail.size < given.length) throw new Refusal("invalid", "Someone is on the list twice.");
      const found = await db.User.where((u) => and(u.email.in([...byEmail.keys()]), u.isActive.eq(true), u.kind.eq("human"), u.customerId.isNull())).select("id", "email").include("role", (r) => always(r.select("permissions"))).all();
      const people = found.filter((p) => isTesterRole(p.role));
      const pluginId = s.plugin.id;
      const changed = await db.transaction(async (tx) => {
        const before = await tx.TimeAway.where((t) => and(t.pluginId.eq(pluginId), t.userId.in(people.map((p) => p.id)))).all();
        const key = (a: { userId: string; kind: string; name: string; startDate: string; endDate: string }) => JSON.stringify([a.userId, a.kind, a.name, a.startDate, a.endDate]);
        const wanted = new Map(
          people.flatMap((p) => byEmail.get(p.email)!.map((a) => ({ userId: p.id, pluginId, kind: a.kind, name: a.name, startDate: a.start, endDate: a.end }))).map((a) => [key(a), a]),
        );
        const gone = before.filter((a) => !wanted.delete(key(a)));
        await tx.TimeAway.where((t) => t.id.in(gone.map((a) => a.id))).deleteAndCount();
        await addAll(tx, "TimeAway", [...wanted.values()], { skip: true });
        return new Set([...gone, ...wanted.values()].map((a) => a.userId)).size;
      });
      if (changed) await record(s, { action: "synced_time_away", entityType: "plugin", entityId: pluginId, metadata: { name: s.plugin.package.manifest.name, people: changed } });
      const known = new Set(people.map((p) => p.email));
      return { changed, skipped: [...byEmail.keys()].filter((email) => !known.has(email)) };
    },
  ),

  "systems.list": call(z.tuple([options(paging)]), async (s, [o]) => {
    const rows = db.System.with(ownersSelect).where(s.person ? systemScope(s.person) : everything).where({ archived: false }).where(after(o)).orderBy(byId).limit(o.limit + 1);
    return page(o, rows.all(), systemRecord);
  }),
  "systems.get": call(z.tuple([id]), async (s, [systemId]) => {
    const row = await db.System.with(ownersSelect).where(s.person ? systemScope(s.person) : everything).where({ id: systemId }).first();
    if (!row) throw new Refusal("not_found", "That system doesn't exist, or can't be reached from here.");
    return systemRecord(row);
  }),

  "findings.list": call(
    z.tuple([options({ ...paging, ids: z.array(id).max(200).optional(), engagementId: id.optional(), status: z.array(z.string().max(40)).max(10).optional(), updatedAfter: z.iso.datetime().optional(), ticket: z.boolean().optional() })]),
    async (s, [o]) => {
      const asked: Where<"Finding"> = (f) =>
        and(
          drafts(s) ? f.state.neq("dismissed") : everything(),
          o.ids ? f.id.in(o.ids) : everything(),
          o.engagementId ? f.engagementId.eq(o.engagementId) : everything(),
          o.status ? f.status.in(o.status) : everything(),
          o.updatedAfter ? f.updatedAt.gt(new Date(o.updatedAfter)) : everything(),
          o.ticket === undefined ? everything() : o.ticket ? f.ticket.neq("") : f.ticket.eq(""),
        );
      // What a connected app can read at all, it reads in full.
      const team = !s.person || !!s.person.actsFor || can(s.person, "engagements.view_all");
      const mine = team ? null : new Set((await db.EngagementMember.where({ userId: s.person!.id }).select("engagementId").all()).map((m) => m.engagementId));
      const rows = db.Finding.with(findingSelect).where(await readable(s)).where(asked).where(after(o)).orderBy(byId).limit(o.limit + 1);
      return page(o, rows.all(), (f) => findingSummary(f, drafts(s) && (!mine || mine.has(f.engagement.id))));
    },
  ),
  "findings.get": call(z.tuple([id]), async (s, [findingId]): Promise<FindingDetail> => {
    const { finding: f, access, full } = await findingOf(s, findingId);
    // Someone may be typing in it right now.
    if (full) await collabRooms.flush(`finding:${findingId}`);
    const row = there(
      await db.Finding.with(fixersSelect)
        .where({ id: findingId })
        .select(...FINDING_COLUMNS, ...NARRATIVE_KEYS, "references", "owasp")
        .include("engagement", (e) => always(e.select("id", "code", "title")))
        .include("system", (s) => s.select("id", "key", "name"))
        .first(),
    );
    return {
      ...findingSummary(row, full),
      description: markdown(row.description),
      impact: markdown(row.impact),
      steps: markdown(row.steps),
      recommendation: markdown(row.recommendation),
      references: row.references,
      owasp: row.owasp,
      fixers: fixerList(row).map(({ kind, name }) => ({ kind, name })),
      riskReason: f.riskReason,
      canEdit: !!access?.canEdit,
      canRemediate: !!access?.canRemediate,
    };
  }),
  "findings.update": call(z.tuple([id, z.object({ ticket: z.string().trim().max(300).optional(), status: z.enum(["open", "in_progress"]).optional() })]), async (s, [findingId, change]) => {
    const f = await remediable(s, findingId);
    const ticket = change.ticket !== undefined && change.ticket !== f.ticket ? change.ticket : undefined;
    const status = change.status && change.status !== f.status ? change.status : undefined;
    // Accepting a risk was a person's decision; only a person ends it early.
    if (status && f.status === "risk_accepted") throw new Refusal("conflict", "The risk of this finding is accepted.");
    if (ticket === undefined && !status) return null;
    for (const a of await changeRemediation(f, { ticket, status }, s.person?.id ?? s.plugin.accountId)) await record(s, a);
    return null;
  }),
  "findings.requestRetest": call(z.tuple([id, z.string().trim().max(4000).nullish()]), async (s, [findingId, note]) => {
    const f = await remediable(s, findingId);
    const { audit } = await requestRetest(f, note ?? "", s.person?.id ?? s.plugin.accountId);
    await record(s, audit);
    return null;
  }),

  "evidence.list": call(z.tuple([id]), async (s, [findingId]): Promise<EvidenceItem[]> => {
    const { full } = await findingOf(s, findingId);
    const rows = await db.Evidence.where((e) => and(e.findingId.eq(findingId), full ? everything() : e.internal.eq(false)))
      .orderBy([(e) => e.order.asc(), (e) => e.createdAt.asc()])
      .include("asset", (a) => a.select("mime", "originalName"))
      .all();
    return rows.map((e, i) => ({
      id: e.id,
      kind: e.kind as EvidenceItem["kind"],
      caption: e.caption,
      request: e.request,
      response: e.response,
      text: e.body,
      fileName: e.asset ? `evidence-${i + 1}.${storedEnding(e.asset.mime, e.asset.originalName)}` : null,
      internal: e.internal,
      createdAt: e.createdAt.toISOString(),
    }));
  }),

  "report.get": call(z.tuple([id]), async (s, [engagementId]) => {
    const { access } = await engagementOf(s, engagementId);
    let report: { content: DocNode; meta: { title: string; subtitle: string } };
    if (drafts(s) && (!s.person || access?.view === "full")) report = await liveReport(engagementId);
    else {
      const v = await db.ReportVersion.where({ engagementId, kind: "delivery" }).orderBy((r) => r.number.desc()).first();
      if (!v) throw new Refusal("not_found", "The report isn't delivered yet.");
      report = { content: v.content as unknown as DocNode, meta: v.meta as { title: string; subtitle: string } };
    }
    // One section for every main heading.
    const sections: { title: string; blocks: DocNode[] }[] = [];
    for (const block of report.content.content ?? []) {
      if (block.type === "heading" && Number(block.attrs?.level ?? 1) === 1) sections.push({ title: docToMarkdown({ type: "doc", content: [block] }).replace(/^#\s+/, ""), blocks: [] });
      else {
        if (!sections.length) sections.push({ title: "", blocks: [] });
        sections.at(-1)!.blocks.push(block);
      }
    }
    return { title: report.meta.title, subtitle: report.meta.subtitle, sections: sections.map((x) => ({ title: x.title, markdown: docToMarkdown({ type: "doc", content: x.blocks }) })) };
  }),

  "comments.add": call(z.tuple([id, text(10_000), commentOptions]), async (s, [findingId, body, o]) => {
    const { finding: f, access } = await findingOf(s, findingId);
    await stillOpen(f.engagementId);
    const visibility = o?.visibility ?? "internal";
    if (s.person?.kind === "agent") {
      await agentEngagement(s.person, f.engagementId, "findings");
      if (visibility === "shared") throw new Refusal("forbidden", "An agent can't write to the owners. Only the team sees what it leaves.");
    } else if (access && !access.canComment) throw new Refusal("forbidden", "You can't comment on this finding.");
    if (visibility === "shared" && !f.releasedAt) throw new Refusal("conflict", "Shared comments open when the finding is released.");
    const { thread, comment, added } = await saveComment(s, f, body, { ...o, visibility });
    // What is brought along from a while ago isn't news.
    if (added && !(o?.at && Date.parse(o.at) < Date.now() - 86_400_000)) await record(s, { action: "commented", entityType: "finding", entityId: findingId, engagementId: f.engagementId, findingId, systemId: f.systemId, metadata: { number: f.number, title: f.title, visibility, thread, comment } });
    return { added };
  }),
  "requests.list": call(z.tuple([options({ finding: id.optional(), state: z.array(z.enum(REQUEST_STATES)).max(REQUEST_STATES.length).optional() })]), async (s, [o]): Promise<ToolRequest[]> => {
    const { person } = s;
    const theirs: Where<"PluginRequest"> = person ? (p) => or(p.engagement.some(fullScope(person)), p.askedById.eq(person.id), and(p.engagementId.isNull(), p.askedBy.some({ ownerId: person.id }))) : everything;
    const states = o.state?.flatMap((x) => (x === "waiting" ? ["waiting", "running"] : [x]));
    const rows = await db.PluginRequest.where({ pluginId: s.plugin.id })
      .where((p) => and(o.finding ? p.findingId.eq(o.finding) : everything(), states ? p.state.in(states) : everything()))
      .where(theirs)
      .where((p) => or(p.engagementId.isNull(), p.engagement.some(notExcluded)))
      .where(drafts(s) ? everything : (p) => or(p.findingId.isNull(), p.finding.some((f) => f.releasedAt.isNotNull())))
      .orderBy((p) => p.createdAt.desc())
      .limit(200)
      .include("askedBy", (u) => always(u.select("name")))
      .all();
    return rows.map((r) => ({ id: r.id, tool: r.tool, input: r.input as ToolInput, state: r.state === "running" ? "waiting" : (r.state as ToolRequest["state"]), askedBy: r.askedBy.name, askedAt: r.createdAt.toISOString(), answer: r.answer, finding: r.findingId, engagement: r.engagementId }));
  }),
  "schedules.start": call(z.tuple([z.string().max(40)]), async (s, [name]) => {
    if (!s.plugin.package.manifest.schedules.some((x) => x.id === name)) throw new Refusal("invalid", `plugin.json has no schedule "${name}".`);
    return { started: (await queuePluginSchedules(db, { pluginId: s.plugin.id, name })) > 0 };
  }),
  "notes.add": call(z.tuple([id, text(20_000)]), async (s, [engagementId, body]) => {
    const { engagement } = await writable(s, engagementId, "log");
    await db.EngagementNote.create({ engagementId: engagement.id, authorId: s.plugin.accountId, kind: "note", body });
    await record(s, { action: "added_note", entityType: "engagement", entityId: engagementId, engagementId, metadata: { chars: body.length } });
    return null;
  }),
  "triage.add": call(z.tuple([id, z.array(z.unknown()), z.object({ source: z.string().max(80).optional() }).nullish()]), async (s, [engagementId, issues, o]) => {
    await writable(s, engagementId, "imports");
    if (s.person && !can(s.person, "imports.run")) throw new Refusal("forbidden", "Your role doesn't allow importing.");
    const input = triageInput.parse({ engagementId, issues, source: o?.source });
    const { manifest } = s.plugin.package;
    const r = await saveImport({ ...issuesToImport(s.plugin.id, input.issues), engagementId, userId: s.person?.id ?? s.plugin.accountId, toolLabel: input.source || manifest.name, fileName: "" });
    if (r.audit) await record(s, r.audit);
    const marks = input.issues.map((i) => issueFingerprint(s.plugin.id, i.rule, i.group));
    const rows = await db.Finding.where((f) => and(f.engagementId.eq(engagementId), f.fingerprint.in(marks))).where(await readable(s)).orderBy((f) => f.createdAt.asc()).select("id", "fingerprint").all();
    // The newest, when an earlier one was dismissed or released.
    const at = new Map(rows.map((f) => [f.fingerprint, f.id]));
    return { created: r.created, updated: r.updated, unchanged: r.unchanged, findings: marks.map((m) => at.get(m) ?? null) };
  }),
  "triage.accept": call(z.tuple([z.array(id).min(1).max(100)]), async (s, [ids]) => {
    if (s.person?.kind === "agent") throw new Refusal("forbidden", "Findings wait in triage for a person.");
    const waiting = await db.Finding.where((f) => and(f.id.in(ids), f.state.eq("triage"), f.releasedAt.isNull())).where(await readable(s)).all();
    for (const engagementId of new Set(waiting.map((f) => f.engagementId))) await writable(s, engagementId);
    let accepted = 0;
    // One after the other, so the numbers follow the order they were given in.
    for (const f of waiting.sort((a, b) => ids.indexOf(a.id) - ids.indexOf(b.id))) {
      await collabRooms.flush(`finding:${f.id}`);
      const number = await acceptFinding(f, s.person?.id ?? null);
      if (number === null) continue;
      accepted++;
      await record(s, { action: "accepted_triage", entityType: "finding", entityId: f.id, engagementId: f.engagementId, findingId: f.id, systemId: f.systemId, metadata: { number, title: f.title, from: "triage", to: "draft" } });
    }
    return { accepted };
  }),
  "inbox.add": call(z.tuple([inboxInput]), async (s, [reports]) => {
    if (s.person && !mayReport(s.person)) throw new Refusal("forbidden", "Your role doesn't allow reporting findings.");
    const { room, ...done } = await reportFromPlugin(s.plugin, reports, s.bytes, (r) => record(s, { action: "reported_finding", entityType: "inbox", entityId: r.id, metadata: { title: r.title, severity: r.severity } }));
    if (!room) throw new Refusal("limit", `${INBOX_WAITING_MAX} of the plugin's reports are already waiting in the inbox. Triage some of them first.`);
    return done;
  }),
  "inbox.attach": call(z.tuple([whichReport, evidenceInput]), async (s, [which, evidence]) => {
    if (s.person && !mayReport(s.person)) throw new Refusal("forbidden", "Your role doesn't allow reporting findings.");
    const r = await attachFromPlugin(s.plugin, which, evidence, s.bytes, async (findingId) => {
      const finding = await db.Finding.where({ id: findingId }).include("engagement", (e) => always(e.select("status", "lock", "pluginsExcluded"))).first();
      if (!finding || finding.releasedAt || finding.engagement.pluginsExcluded || finding.engagement.lock || CLOSED.has(finding.engagement.status)) return false;
      if (s.person) await writable(s, finding.engagementId);
      return true;
    });
    if (!r) throw new Refusal("not_found", "The plugin has no such report in the inbox.");
    if (r.finding && r.kinds.length) {
      const { id: findingId, engagementId, systemId, number, title } = r.finding;
      for (const kind of r.kinds) await record(s, { action: "added_evidence", entityType: "finding", entityId: findingId, engagementId, findingId, systemId, metadata: { number, title, kind, internal: true, retest: false } });
    }
    return { to: r.finding ? "finding" : "report", refused: r.refused };
  }),
  "inbox.dismiss": call(z.tuple([whichReport, z.string().trim().max(2000).default("")]), async (s, [which, reason]) => {
    if (!s.person || s.person.kind === "agent" || !maySortInbox(s.person)) throw new Refusal("forbidden", "Only people who triage the inbox can dismiss a report.");
    const r = await dismissFromPlugin(s.plugin, which, s.person.id, reason);
    if (!r) throw new Refusal("not_found", "The plugin has no such report in the inbox.");
    if (r.dismissed) await record(s, { action: "dismissed_report", entityType: "inbox", entityId: r.id, metadata: { title: r.title } });
    return { dismissed: r.dismissed };
  }),
  "inbox.list": call(z.tuple([options({ ...paging, finding: id.optional(), report: whichReport.optional() })]), async (s, [o]) => {
    const mayRead = await readable(s);
    // What waits is for those who sort the inbox. Anyone else learns only about findings they can open.
    const some: Where<"InboxItem"> = o.finding ? (i) => i.finding.some((f) => and(f.id.eq(o.finding!), mayRead(f))) : s.person && !maySortInbox(s.person) ? (i) => i.finding.some(mayRead) : everything;
    const rows = db.InboxItem.where({ reporterId: s.plugin.accountId, source: "plugin", ...(o.report && { fingerprint: markOf(s.plugin.id, o.report) }) })
      .where(some)
      .where(after(o))
      .orderBy(byId)
      .limit(o.limit + 1)
      .select("id", "fingerprint", "state", "findingId");
    const { items, next } = await page(o, rows.all(), (r) => r);
    const open = new Set((await db.Finding.where((f) => f.id.in(items.flatMap((r) => r.findingId ?? []))).where(mayRead).select("id").all()).map((f) => f.id));
    return { items: items.map((r): InboxReport => ({ id: r.id, ...issueOf(r.fingerprint!), state: r.state as InboxReport["state"], finding: r.findingId && open.has(r.findingId) ? r.findingId : null })), next };
  }),
  "templates.add": call(
    z.tuple([
      z
        .array(
          z.object({
            title: text(300),
            category: text(60).default("Web"),
            severity: z.string().refine(isSeverity, "Not a severity.").default("medium"),
            cvss: z.string().max(200).default(""),
            cwe: z.string().regex(/^(CWE-)?\d{0,6}$/i, "Use a CWE number like 639.").default(""),
            references: z.array(webLink).max(50).default([]),
            tags: z.array(text(40)).max(30).default([]),
            language: languageSchema.refine((l) => reportLanguages().includes(l), "Reports can't be in this language.").default("en"),
            ...(Object.fromEntries(NARRATIVE_KEYS.map((k) => [k, z.string().max(60_000).default("")])) as Record<(typeof NARRATIVE_KEYS)[number], z.ZodDefault<z.ZodString>>),
          }),
        )
        .min(1)
        .max(200),
    ]),
    async (s, [templates]) => {
      if (s.person && !can(s.person, "library.manage")) throw new Refusal("forbidden", "Your role doesn't allow changing the library.");
      const known = new Set((await db.FindingTemplate.where((f) => f.title.in(templates.map((t) => t.title))).select("title", "language").all()).map((t) => `${t.language} ${t.title}`));
      const fresh = templates.filter((t) => !known.has(`${t.language} ${t.title}`) && known.add(`${t.language} ${t.title}`));
      for (const t of fresh) {
        const row = await db.FindingTemplate.create({
          title: t.title, category: t.category, severity: t.severity as Severity, cvssVector: validCvss(t.cvss) ?? "", cwe: t.cwe.replace(/^CWE-/i, ""), references: httpUrls(t.references), tags: t.tags.map((x) => x.toLowerCase()), language: t.language,
          ...(narrativeData(Object.fromEntries(NARRATIVE_KEYS.filter((k) => t[k].trim()).map((k) => [k, markdownToDoc(t[k])]))) as Record<string, object>),
          createdById: s.person?.id ?? null,
        });
        await record(s, { action: "created_template", entityType: "template", entityId: row.id, metadata: { title: row.title, severity: row.severity } });
      }
      return { created: fresh.length, skipped: templates.length - fresh.length };
    },
  ),

  "documents.read": call(z.union([z.tuple([collectionName, id]), z.tuple([collectionName, id, z.int().positive()])]),
    async (s, [collection, engagement, revision]) => {
      const ctx = await managed(s, collection, engagement);
      if (!ctx) return { item: null, writable: false };
      const current = await db.PluginDocument.first(ctx.where);
      const row = !revision || current?.revision === revision ? current :
        current && ctx.config.history ? await db.PluginDocumentRevision.first({ documentId: current.id, revision }) : null;
      if (revision && !row) throw new Refusal("not_found", "This version is no longer available.");
      return { item: row ? { ...managedMeta(row), content: row.content } : null, writable: ctx.maySave };
    }),
  "documents.history": call(z.tuple([collectionName, id]), async (s, [collection, engagement]) => {
    const ctx = await managed(s, collection, engagement);
    if (!ctx?.config.history) return [];
    const row = await db.PluginDocument.where(ctx.where).select("id", "title", "revision", "author", "createdAt", "updatedAt").first();
    if (!row) return [];
    const older = await db.PluginDocumentRevision.where({ documentId: row.id }).select("revision", "title", "author", "createdAt")
      .orderBy(v => v.revision.desc()).limit(30).all();
    return [managedMeta(row), ...older.map(managedMeta)];
  }),
  "documents.save": call(z.tuple([collectionName, id, managedEdit]), async (s, [collection, engagement, input]) => {
    const ctx = await managed(s, collection, engagement, true);
    if (!ctx) throw new Refusal("forbidden", "Document unavailable.");
    const { config, where, user } = ctx;
    if (Buffer.byteLength(JSON.stringify(input.content)) > 256 * 1024) throw new Refusal("limit", "Managed documents can be at most 256 kB.");
    const data = { content: json(checkDocument({ config }, input.content)), title: input.title, author: user.name, revision: input.revision + 1 };
    const saved = await db.transaction(async tx => {
      if (input.revision === 0) {
        if (!await addAll(tx, "PluginDocument", [{ ...where, ...data }], { skip: true })) return null;
      } else {
        const before = await tx.PluginDocument.first({ ...where, revision: input.revision });
        if (!before || !await tx.PluginDocument.where({ ...where, revision: input.revision }).updateAndCount(data)) return null;
        if (config.history) {
          await tx.PluginDocumentRevision.create({ documentId: before.id, title: before.title, revision: before.revision,
            author: before.author, createdAt: before.updatedAt, content: before.content });
          await tx.PluginDocumentRevision.where({ documentId: before.id }).where(v => v.revision.lt(data.revision - 30)).deleteAndCount();
        }
      }
      return managedMeta(there(await tx.PluginDocument.where(where).select("revision", "title", "author", "createdAt", "updatedAt").first()));
    });
    if (saved) await record(s, { entityType: "plugin", entityId: s.plugin.id, action: "used_plugin", engagementId: engagement,
      metadata: { name: s.plugin.package.manifest.name, collection, documentId: where.id, revision: saved.revision, operation: input.revision ? "edited" : "created" } });
    return saved;
  }),
  // Ordinary collections expose metadata only.
  "documents.list": call(z.tuple([z.string().max(40), z.union([z.strictObject({ engagement: id }), z.strictObject({ finding: id })])]), async (s, [collection, at]) => {
    const cfg = s.plugin.package.manifest.collections?.find(c => c.id === collection);
    const denied = () => new Refusal("forbidden", "Document collection unavailable.");
    if (!s.person || s.person.outside || !cfg) throw denied();
    if ("finding" in at) {
      if (!cfg.owners.includes("finding")) throw denied();
      const { access, finding } = await findingOf(s, at.finding);
      if (access?.view !== "full") throw denied();
      const parent = await engagementOf(s, finding.engagementId);
      if (parent.access?.view !== "full" || parent.engagement.lock) throw denied();
    } else {
      if (!cfg.owners.includes("engagement")) throw denied();
      const parent = await engagementOf(s, at.engagement);
      if (parent.access?.view !== "full" || parent.engagement.lock) throw denied();
    }
    return db.PluginDocument.where({ pluginId: s.plugin.id, collection })
      .where("finding" in at ? { findingId: at.finding } : { engagementId: at.engagement })
      .select("id", "title", "revision").orderBy(d => d.updatedAt.desc()).limit(100).all();
  }),
  "storage.get": call(z.tuple([storageKey, storageScope]), async (s, [key, at]) => {
    const { scope } = await place(s, at);
    return (await db.PluginStore.where((p) => and(p.pluginId.eq(s.plugin.id), p.scope.eq(scope), p.key.eq(key), alive(p))).first())?.value ?? null;
  }),
  "storage.set": call(toStore, async (s, [key, value, o]) => {
    const { at, data } = await storing(s, value, o);
    const report = await forReport(s, key, value, o);
    const pluginId = s.plugin.id;
    const before = await db.PluginStore.where({ pluginId, scope: at.scope, key }).select("value").first();
    // Reading something that isn't there gives null too.
    if (value === null) await db.PluginStore.where({ pluginId, scope: at.scope, key }).deleteAndCount();
    else {
      if (!before) await roomToStore(pluginId);
      await db.PluginStore.upsert({ create: { pluginId, key, ...at, ...data }, update: data, conflictOn: ["pluginId", "scope", "key"] });
    }
    if (report && !isDeepStrictEqual(before?.value ?? null, value)) await report.changed();
    return null;
  }),
  "storage.add": call(toStore, async (s, [key, value, o]) => {
    if (value === null) throw new Refusal("invalid", "Null can't be stored.");
    const { at, data } = await storing(s, value, o);
    const report = await forReport(s, key, value, o);
    const pluginId = s.plugin.id;
    await db.PluginStore.where((p) => and(p.pluginId.eq(pluginId), p.scope.eq(at.scope), p.key.eq(key), p.expiresAt.lte(new Date()))).deleteAndCount();
    await roomToStore(pluginId);
    // The database lets one of them through, however many try at once.
    const added = (await addAll(db, "PluginStore", [{ pluginId, key, ...at, ...data }], { skip: true })) === 1;
    if (added) await report?.changed();
    return added;
  }),
  "storage.delete": call(z.tuple([storageKey, storageScope]), async (s, [key, at]) => {
    const { scope } = await place(s, at);
    const report = await forReport(s, key, null, at);
    const count = await db.PluginStore.where({ pluginId: s.plugin.id, scope, key }).deleteAndCount();
    if (count) await report?.changed();
    return null;
  }),
  "storage.list": call(z.tuple([z.string().max(200).nullish(), z.union([storageScope, z.literal("shared")])]), async (s, [prefix, at]) => {
    if (at === "shared") {
      const rows = await db.PluginStore.where((p) => and(p.pluginId.eq(s.plugin.id), p.scope.eq(""), startsWith(p.key, prefix ?? ""))).where(alive).orderBy((p) => p.id.desc()).limit(5000).all();
      return rows.map((r) => ({ key: r.key, value: r.value, finding: null, engagement: null }));
    }
    const { scope } = await place(s, at);
    // Somebody gets what is about the findings and engagements they can open, and of what is about neither only the formats for importing.
    const formats = formatKeys(s.plugin.package.manifest);
    let theirs: Where<"PluginStore"> = everything;
    if (s.person && !scope) {
      const [findings, engagements] = await Promise.all([readable(s), engagementScope(s.person)]);
      theirs = (p) => or(p.finding.some(findings), p.engagement.some(engagements), and(p.scope.eq(""), or(...formats.map((start) => startsWith(p.key, start)))));
    }
    const rows = await db.PluginStore.where((p) => and(p.pluginId.eq(s.plugin.id), scope ? p.scope.eq(scope) : everything(), startsWith(p.key, prefix ?? "")))
      .where(theirs)
      .where(alive)
      .where((p) => and(or(p.findingId.isNull(), p.finding.some((f) => f.engagement.some(notExcluded))), or(p.engagementId.isNull(), p.engagement.some(notExcluded))))
      .orderBy((p) => p.id.desc())
      .limit(5000)
      .all();
    return rows.map((r) => ({ key: r.key, value: r.value, finding: r.findingId, engagement: r.engagementId }));
  }),

  "secrets.has": call(z.tuple([z.string().max(40)]), async (s, [key]) => !!s.plugin.secrets[key]),
  "secrets.matches": call(z.tuple([z.string().max(40), z.string().max(MAX_RESPONSE)]), async (s, [key, given]) => {
    // Of the same length, whatever was given.
    const digest = (text: string) => createHash("sha256").update(text).digest();
    return timingSafeEqual(digest(secretOf(s, key, "secret")), digest(given));
  }),
  "secrets.sign": call(z.tuple([z.string().max(40), z.string().max(MAX_RESPONSE)]), async (s, [key, message]) => createHmac("sha256", secretOf(s, key, "secret")).update(message).digest("hex")),
  "secrets.verify": call(z.tuple([z.string().max(40), z.string().max(MAX_RESPONSE), z.string().max(200)]), async (s, [key, message, given]) => {
    const expected = createHmac("sha256", secretOf(s, key, "secret")).update(message).digest();
    const got = Buffer.from(given.replace(/^sha256=/, ""), "hex");
    return got.length === expected.length && timingSafeEqual(got, expected);
  }),

  // What flawtrail.files.text() is put together from.
  "files.part": call(z.tuple([z.string().max(1000), z.int().min(0)]), async (s, [name, from]) => {
    const part = await s.files?.part(name, from).catch((e: Error) => Promise.reject(e instanceof ImportError ? new Refusal("invalid", e.message) : e));
    if (!part) throw new Refusal("not_found", "That file isn't part of the import.");
    return part;
  }),

  ...forBytes(BYTES_CALLS),
  ...forKeys(KEYS_CALLS),

  "http.fetch": call(fetchInput, httpFetch),
};

/** A comment always stands under the plugin's name, also when somebody else wrote it elsewhere. One with a key comes in once. */
async function saveComment(s: CallScope, f: Row<"Finding">, body: string, o: { visibility: string; thread?: string; key?: string; from?: string; at?: string }): Promise<{ thread: string; comment: string; added: boolean }> {
  const by = s.plugin.accountId;
  const outsideKey = o.thread ?? o.key ?? null;
  const row = { authorId: by, body, from: o.from ?? "", outsideKey: o.key ?? null, ...(o.at && { createdAt: new Date(Math.min(Date.parse(o.at), Date.now())) }) };
  if (!outsideKey) {
    const t = await db.CommentThread.select("id").include("comments", (c) => c.select("id")).create({ engagementId: f.engagementId, findingId: f.id, visibility: o.visibility, createdById: by, comments: (c) => c.create(row) });
    return { thread: t.id, comment: t.comments[0]!.id, added: true };
  }
  return db.transaction(async (tx) => {
    // Two runs can bring the same one at the same time: the second waits here.
    const t = await tx.CommentThread.upsert({
      create: { engagementId: f.engagementId, findingId: f.id, visibility: o.visibility, createdById: by, outsideKey },
      update: { updatedAt: new Date() },
      conflictOn: ["findingId", "createdById", "outsideKey"],
    });
    const known = o.key ? await tx.Comment.first({ threadId: t.id, outsideKey: o.key }) : null;
    if (known) {
      if (known.body !== body) there(await tx.Comment.where({ id: known.id }).updateFirst({ body, editedAt: new Date() }));
      return { thread: t.id, comment: known.id, added: false };
    }
    const { id: comment } = await tx.Comment.select("id").create({ ...row, threadId: t.id });
    // Something new in a discussion that was finished.
    if (t.resolved) there(await tx.CommentThread.where({ id: t.id }).updateFirst({ resolved: false, resolvedAt: null, resolvedById: null }));
    return { thread: t.id, comment, added: true };
  });
}

/** Its own runs have no access that says so: nothing changes in one that is on its way out, or open for reading. */
async function stillOpen(engagementId: string) {
  const e = await db.Engagement.where({ id: engagementId }).select("lock").first();
  if (e?.lock) throw new Refusal("conflict", lockWords(e.lock)!);
}

async function remediable(s: CallScope, findingId: string): Promise<Row<"Finding">> {
  const { finding, access } = await findingOf(s, findingId);
  if (!finding.releasedAt) throw new Refusal("conflict", "The finding isn't released yet.");
  await stillOpen(finding.engagementId);
  if (access && !access.canRemediate) throw new Refusal("forbidden", "Only the system's owners can change this.");
  return finding;
}

/** `right`: what the token of an agent needs for it. */
async function writable(s: CallScope, engagementId: string, right: TokenRight = "findings") {
  const e = await engagementOf(s, engagementId);
  if (CLOSED.has(e.engagement.status)) throw new Refusal("conflict", "This engagement is closed.");
  if (e.engagement.lock) throw new Refusal("conflict", lockWords(e.engagement.lock)!);
  if (s.person?.kind === "agent") await agentEngagement(s.person, engagementId, right);
  else if (e.access && !e.access.canWrite) throw new Refusal("forbidden", "Only the engagement's testers can change this.");
  return e;
}

/** The scope is for whoever may change it on its page, and for Flawtrail by itself. */
async function scopeAt(s: CallScope, engagementId: string): Promise<void> {
  const { engagement, access } = await writable(s, engagementId);
  if (s.person?.kind === "agent" || (access && !access.canManage)) throw new Refusal("forbidden", "Only somebody who can change the scope of the engagement can do this.");
  if (engagement.status === "delivered") throw new Refusal("conflict", "This engagement is delivered, so its scope stays as it is.");
}

/** Answers one call, as the JSON the sandbox reads: { value } or { error }. */
export async function answerCall(s: CallScope, method: string, args: string): Promise<string> {
  try {
    if (method === "sleep") {
      const [ms] = z.tuple([z.number().min(0).max(10_000)]).parse(JSON.parse(args));
      await new Promise((r) => setTimeout(r, ms));
      return '{"value":null}';
    }
    if (!isPluginMethod(method)) throw new Refusal("invalid", `Flawtrail has no ${method.slice(0, 40)}.`);
    const missing = missingPermissions(method, s.plugin.package.manifest.permissions);
    if (missing.length) throw new Refusal("forbidden", `The plugin doesn't have the permission ${missing.join(" and ")}.`);
    const given = readArgs(method, args);
    const refused = refusedInKind(s.kind, method) ?? refusedAt(s.level, method, given, s.plugin.package.manifest.report.map((r) => r.key));
    if (refused) throw new Refusal("forbidden", refused);
    const { input, work } = CALLS[method];
    return JSON.stringify({ value: (await work(s, input.parse(given) as never)) ?? null });
  } catch (e) {
    return JSON.stringify({ error: explain(e, `${s.plugin.id} ${method}`) });
  }
}

/** The database takes no NUL and no half characters, and a stranger's text can have them. In bytes and signatures they count. */
function readArgs(method: string, args: string): unknown {
  if (/^(bytes|keys|http|secrets)\./.test(method) || !/\\u(0000|d[89a-f])/i.test(args)) return JSON.parse(args);
  return JSON.parse(args, (_, v: unknown) => (typeof v === "string" ? v.replaceAll("\0", "").toWellFormed() : v));
}

function explain(e: unknown, what: string): { message: string; code: string } {
  if (e instanceof Refusal || e instanceof CallError) return { message: e.message, code: e.code };
  if (e instanceof OutboundError) return { message: e.message, code: "network" };
  if (e instanceof z.ZodError) return { message: `${e.issues[0]?.path.slice(1).join(".") || "The input"}: ${e.issues[0]?.message ?? "isn't right"}`, code: "invalid" };
  const { statusCode, statusMessage } = e as { statusCode?: number; statusMessage?: string };
  if (statusCode && statusCode < 500) return { message: statusMessage ?? "Refused.", code: CODES[statusCode] ?? "failed" };
  console.error("[plugins]", what, e);
  return { message: "Something went wrong. See the server log for details.", code: "failed" };
}
