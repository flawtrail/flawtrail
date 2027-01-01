import { createHmac } from "node:crypto";
import type { AwayRecord, EngagementDetail, EvidenceItem, FindingDetail, InboxReport, PersonRecord, RefusedFile, SystemRecord, TimeAway, ToolRequest } from "./api.ts";
import { buildPlugin } from "./build.ts";
import { BYTES_CALLS, MAX_FETCHED_BYTES, RunBytes, type SharedCalls } from "./bytes.ts";
import { formatKeys, formatProblem, MAX_FORMATS } from "./formats.ts";
import { MAX_INVENTORY, type InventoryAsset, type InventoryReported, type InventorySource, type InventoryTarget } from "./inventory.ts";
import { KEYS_CALLS, makeKeys, type KeyRing, type KeysScope } from "./keys.ts";
import { REPORT_VALUE_MAX } from "./manifest.ts";
import { readPackage } from "./package.ts";
import { isPluginMethod, missingPermissions } from "./permissions.ts";
import { actionResult, evidenceInput, inboxInput, PLUGIN_RESULTS, scopeInput, type PluginEvidence, type PluginIssue, type PluginReport, type PluginRunKind } from "./results.ts";
import { RUN_LIMITS, Sandbox } from "./sandbox/index.ts";
import { countScope, scopeDiff, type Target } from "./scope.ts";
import { hostAllowed, isSecret, keySettings, readSettings, secretHosts, type SettingValues } from "./settings.ts";
import { refusedAt, refusedInKind, toolInputSchema, toolPlace, type ToolInput, type ToolLevel } from "./tools.ts";

// Tests a plugin the way Flawtrail runs it: built, in the real sandbox, with the
// permissions and hosts from its manifest enforced. Only Flawtrail's data and
// the internet are made up, by the test.

export interface FakeRequest {
  url: string;
  method: string;
  headers: Record<string, string>;
  body: string | null;
  /** Only when it was sent as bytes. */
  bytes?: Uint8Array;
  /** The secrets Flawtrail would have filled in. */
  secrets: string[];
}
export interface FakeResponse {
  status?: number;
  headers?: Record<string, string>;
  /** Text, bytes, or anything else to answer as JSON. */
  body?: unknown;
}

export interface TestOptions {
  /** Override an inventory receipt to simulate review or partial acceptance. */
  inventoryReceipt?: Partial<InventoryReported>;
  serviceStates?: { customer: string; externalId: string; transport: string; port: number; state: string }[];
  documents?: { collection: string; engagement?: string; finding?: string; id: string; title: string; revision: number }[];
  settings?: Record<string, unknown>;
  secrets?: Record<string, string>;
  /** For settings of type "keys". Without them, new ones are made. */
  keys?: Record<string, KeyRing>;
  /** Who started it; null for Flawtrail itself (the default), which starts events, schedules and incoming calls in any case. */
  person?: { id: string; name: string; agent?: boolean; canPlan?: boolean; canTriage?: boolean; managesPlugins?: boolean } | null;
  /** `canEdit`: the person may change it, and with it what reports show. */
  findings?: (Partial<FindingDetail> & { id: string })[];
  /** The scope they start with is what people wrote. `canManage`: the person may change it, and with it what a plugin keeps there. */
  engagements?: (Partial<EngagementDetail> & { id: string })[];
  people?: (Partial<PersonRecord> & { id: string })[];
  away?: AwayRecord[];
  systems?: (Partial<SystemRecord> & { id: string })[];
  evidence?: Record<string, (Partial<EvidenceItem> & { id: string })[]>;
  reports?: Record<string, { title: string; subtitle?: string; sections: { title: string; markdown: string }[] }>;
  /**
   * The asset inventory. `customers` are those that an administrator chose for the plugin, and `targets` is what
   * Flawtrail would let it look up for them: public addresses and domain names.
   */
  inventory?: Partial<InventorySource> & { targets?: InventoryTarget[] };
  /** Stands in for the internet. Without it every request fails. */
  fetch?: (request: FakeRequest) => FakeResponse | Promise<FakeResponse>;
}

const finding = (f: Partial<FindingDetail> & { id: string }): FindingDetail => ({
  ref: "PT-26-001-F01", title: "A finding", severity: "medium", cvss: null, cwe: "", owasp: "", tags: [], state: "ready", released: true, releasedAt: "2026-01-02T09:00:00.000Z", status: "open", dueAt: null, ticket: "", affected: [],
  engagement: { id: "e1", code: "PT-26-001", title: "Customer portal" }, system: null, updatedAt: "2026-01-02T09:00:00.000Z", url: `https://flawtrail.test/findings/${f.id}`, description: "", impact: "", steps: "", recommendation: "", references: [], fixers: [], riskReason: "", riskUntil: null, canEdit: false, canRemediate: false,
  ...f,
});
const engagement = (e: Partial<EngagementDetail> & { id: string }): EngagementDetail => ({
  code: "PT-26-001", title: "Customer portal", type: "web_app", status: "active", customer: null, startDate: null, endDate: null, deliveredAt: null, updatedAt: "2026-01-02T09:00:00.000Z", url: `https://flawtrail.test/engagements/${e.id}`, summary: "", language: "en", scope: [], systems: [], team: [], canManage: false, canWrite: true,
  ...e,
});
const human = (p: Partial<PersonRecord> & { id: string }): PersonRecord => ({ name: "Ada", role: "Pentester", vendor: null, canTest: true, canPlan: false, ...p });
const system = (s: Partial<SystemRecord> & { id: string }): SystemRecord => ({ key: "PORTAL", name: "Portal", description: "", kind: "web_app", criticality: "medium", environment: "production", url: "", tags: [], owners: [], ...s });
const evidence = (e: Partial<EvidenceItem> & { id: string }): EvidenceItem => ({ kind: "text", caption: "", request: "", response: "", text: "", fileName: null, internal: false, createdAt: "2026-01-02T09:00:00.000Z", ...e });

/** Nobody is behind these. */
const OWN_RUNS = new Set<PluginRunKind>(["event", "schedule", "hook"]);

const refuse = (message: string, code: string) => Object.assign(new Error(message), { code });
const sandboxes = new Set<Sandbox>();
/** Call it in afterAll, so the test process can end. */
export const closeSandboxes = () => Promise.all([...sandboxes].map((s) => s.close()));

export async function testPlugin(folder: string, options: TestOptions = {}) {
  const { text } = await buildPlugin(folder);
  const { package: pkg } = readPackage(text);
  const { manifest } = pkg;
  const sandbox = new Sandbox({ spare: 1, max: 2 });
  sandboxes.add(sandbox);
  const settings: SettingValues = readSettings(manifest, options.settings ?? {});
  const secrets = options.secrets ?? {};
  const keys = new Map(await Promise.all(keySettings(manifest).map(async (s) => [s.key, options.keys?.[s.key] ?? (await makeKeys())] as const)));
  const ringOf = (name: string) => {
    const ring = keys.get(name);
    if (!ring) throw refuse(`The plugin has no keys "${name}".`, "invalid");
    return ring;
  };

  /** Everything the plugin did, for the test to look at. */
  const seen = {
    requests: [] as FakeRequest[],
    logs: [] as string[],
    updates: [] as { id: string; ticket?: string; status?: string }[],
    retests: [] as { id: string; note: string }[],
    comments: [] as { findingId: string; text: string; visibility: string; thread?: string; key?: string; from?: string; at?: string }[],
    /** What agents asked for. The test can put one here, or decide about one. */
    asked: [] as ToolRequest[],
    /** Schedules it wants to run now. The test runs them itself, with `schedule`. */
    started: [] as string[],
    notes: [] as { engagementId: string; text: string }[],
    triage: [] as { engagementId: string; issues: Record<string, unknown>[]; source: string }[],
    templates: [] as Record<string, unknown>[],
    /** What it told the asset inventory. */
    comparisons: [] as { customer: string; items: import("./api.ts").InventoryComparison[] }[],
    inventory: [] as { customer: string; run: string; assets: InventoryAsset[] }[],
    /** The plugin's reports in the shared inbox. Change `state` and `finding` to sort one. */
    inbox: [] as (InboxReport & { report: PluginReport; reason?: string })[],
    /** Files that came with those reports, and evidence that was added to them later. */
    files: [] as { report: string; name: string; caption: string; data: Uint8Array }[],
    attached: [] as { report: string; to: "report" | "finding"; evidence: PluginEvidence[] }[],
    /** By email address, as the last sync left them. */
    away: new Map<string, TimeAway[]>(),
    storage: new Map<string, { value: unknown; finding: string | null; engagement: string | null; key: string; until: number }>(),
    slept: 0,
  };
  const findings = new Map((options.findings ?? []).map((f) => [f.id, finding(f)]));
  const engagements = new Map((options.engagements ?? []).map((e) => [e.id, engagement(e)]));
  /** What the plugin brought into a scope, and what of it it doesn't keep up to date any more. The rest is what people wrote. */
  const brought = new Set<Target>();
  const letGo = new Set<Target>();
  const scopeAt = (person: TestOptions["person"], id: string) => {
    const e = openEngagement(id);
    if (person && (person.agent || !e.canManage)) throw refuse("Only somebody who can change the scope of the engagement can do this.", "forbidden");
    if (e.status === "delivered") throw refuse("This engagement is delivered, so its scope stays as it is.", "conflict");
    return e;
  };
  const systems = new Map((options.systems ?? []).map((s) => [s.id, system(s)]));
  const one = <T>(map: ReadonlyMap<string, T>, id: unknown, what: string): T => {
    const v = map.get(String(id));
    if (v === undefined) throw refuse(`${what} doesn't exist or was deleted.`, "not_found");
    return v;
  };
  /** Like Flawtrail: nothing is added to an engagement that is over. */
  const openEngagement = (id: unknown) => {
    const e = one(engagements, id, "That engagement");
    if (e.status === "closed" || e.status === "cancelled") throw refuse("This engagement is closed.", "conflict");
    return e;
  };
  const page = <T>(all: T[], o: { limit?: number; after?: string } = {}, most = 200) => {
    const from = Number(o.after ?? 0);
    const to = from + Math.min(o.limit ?? 50, most);
    return { items: all.slice(from, to), next: to < all.length ? String(to) : null };
  };
  /** Without what has run out by now. */
  const stored = (at: string) => {
    const s = seen.storage.get(at);
    return s && s.until > Date.now() ? s : undefined;
  };
  const store = (key: string, value: unknown, o: { finding?: string; engagement?: string; ttl?: number } = {}) =>
    void seen.storage.set(place(key, o), { key, value, finding: o.finding ?? null, engagement: o.engagement ?? null, until: o.ttl ? Date.now() + o.ttl * 1000 : Infinity });
  const place = (key: unknown, s: { finding?: string; engagement?: string } = {}) => `${s.finding ?? ""}|${s.engagement ?? ""}|${String(key)}`;
  const forReports = manifest.report.map((r) => r.key);
  /** Like Flawtrail: only whoever may write there changes what reports show. */
  const reportable = (person: TestOptions["person"], key: string, value: unknown, o: { finding?: string; engagement?: string } | null = {}) => {
    if (isFormat(key)) return formatting(person, key, value, o);
    if (!forReports.includes(key)) return;
    if (!o?.finding && !o?.engagement) throw refuse(`Reports show "${key}", so store it with a finding or an engagement.`, "invalid");
    if (JSON.stringify(value).length > REPORT_VALUE_MAX) throw refuse(`What reports show can be at most ${REPORT_VALUE_MAX / 1024} kB.`, "limit");
    const f = o.finding ? mayRead(one(findings, o.finding, "That finding")) : null;
    const e = engagements.get(f?.engagement.id ?? o.engagement!);
    if (e) openEngagement(e.id);
    if (f && person && !f.canEdit) throw refuse("Only the engagement's testers can change this.", "forbidden");
  };
  const isFormat = (key: string) => formatKeys(manifest).some((start) => key.startsWith(start));
  /** Like Flawtrail: whoever manages plugins changes the formats that everybody imports with. */
  const formatting = (person: TestOptions["person"], key: string, value: unknown, o: { finding?: string; engagement?: string } | null = {}) => {
    if (o?.finding || o?.engagement) throw refuse("A format is for everyone, so store it without a finding or an engagement.", "invalid");
    if (person && !person.managesPlugins) throw refuse("Only people who manage plugins can change this.", "forbidden");
    const problem = value === null ? "" : formatProblem(key, value);
    if (problem) throw refuse(problem, "invalid");
    if (value !== null && !seen.storage.has(place(key)) && [...seen.storage.values()].filter((s) => isFormat(s.key)).length >= MAX_FORMATS) throw refuse(`A plugin can have ${MAX_FORMATS} formats.`, "limit");
  };
  const isReadable = (f: FindingDetail) => f.released || manifest.permissions.includes("read:drafts");
  const mayRead = (f: FindingDetail) => {
    if (!isReadable(f)) throw refuse("That finding doesn't exist or was deleted.", "not_found");
    return f;
  };
  /** The id, when the plugin can read that finding. */
  const shown = (id: string | null) => {
    const f = id && manifest.permissions.includes("read:findings") ? findings.get(id) : undefined;
    return f && isReadable(f) ? f.id : null;
  };
  const sameIssue = (a: { rule: string; group?: string }, b: { rule: string; group?: string }) => a.rule === b.rule && (a.group ?? "") === (b.group ?? "");
  /** What was put in triage, by the finding it became. */
  const triaged: { id: string; engagementId: string; issue: PluginIssue }[] = [];
  const secret = (key: string) => {
    if (!manifest.settings.some((s) => s.key === key && isSecret(s))) throw refuse(`The plugin has no secret "${key}".`, "invalid");
    if (!secrets[key]) throw refuse(`The secret "${key}" isn't filled in.`, "invalid");
    return secrets[key];
  };

  /** An administrator can change it while a test goes on. */
  const inventory: InventorySource & { targets: InventoryTarget[] } = { state: "active", everyMinutes: 0, customers: [], hidden: 0, fields: [], problem: "", targets: [], ...options.inventory };
  const reaches = (customer: string) => inventory.state === "active" && inventory.customers.some((c) => c.id === customer);

  async function http(held: RunBytes, target: string | { secret: string }, o: { method?: string; headers?: Record<string, string>; body?: string | { bytes: string } | null; as?: "text" | "bytes"; json?: boolean; auth?: { bearer?: string; basic?: [string, string]; header?: [string, string, string?]; query?: [string, string] } }) {
    const url = new URL(typeof target === "string" ? target : secret(target.secret));
    if (!hostAllowed(manifest.hosts, settings, url)) throw refuse(`The plugin may not contact ${url.host}. Add it to "hosts" in plugin.json.`, "forbidden");
    const used = [typeof target === "object" ? target.secret : null, o.auth?.bearer, o.auth?.basic?.[1], o.auth?.header?.[1], o.auth?.query?.[1]].filter((k): k is string => !!k);
    for (const k of used) {
      secret(k);
      if (!hostAllowed(secretHosts(manifest, k), settings, url)) throw refuse(`The secret "${k}" may not be sent to ${url.host}.`, "forbidden");
    }
    if (o.auth?.query && url.searchParams.has(o.auth.query[0])) throw refuse(`The address has "${o.auth.query[0]}" in it already. Leave it out: Flawtrail adds it.`, "invalid");
    const headers = Object.fromEntries(Object.entries(o.headers ?? {}).map(([k, v]) => [k.toLowerCase(), v]));
    if (o.json) headers["content-type"] ??= "application/json";
    const sent = o.body ?? null;
    const request: FakeRequest = { url: url.href, method: o.method ?? "GET", headers, body: typeof sent === "string" ? sent : null, ...(sent && typeof sent !== "string" && { bytes: held.get(sent) }), secrets: used };
    seen.requests.push(request);
    if (!options.fetch) throw refuse("The host couldn't be found.", "network");
    const r = await options.fetch(request);
    const answer = r.body instanceof Uint8Array ? r.body : Buffer.from(typeof r.body === "string" ? r.body : r.body === undefined ? "" : JSON.stringify(r.body));
    if (o.as !== "bytes") return { status: r.status ?? 200, headers: r.headers ?? {}, text: Buffer.from(answer).toString("utf8") };
    if (answer.length > MAX_FETCHED_BYTES) throw refuse("The answer is larger than 64 MB.", "network");
    return { status: r.status ?? 200, headers: r.headers ?? {}, text: "", bytes: await held.hold(answer) };
  }

  /** Like Flawtrail: a file that is too large is said no to, and the rest goes on. */
  const keepFiles = (held: RunBytes, report: string, evidence: PluginEvidence[]): RefusedFile[] =>
    evidence.flatMap((e) => {
      if (!e.file) return [];
      const data = Uint8Array.from(held.get(e.file));
      if (data.length > 25 * 1024 * 1024) return [{ name: e.name!, why: "That file is too large (max 25 MB)." }];
      seen.files.push({ report, name: e.name!, caption: e.caption ?? "", data });
      return [];
    });

  /** `imported`: the files of this run, by name. */
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const methods = (person: TestOptions["person"], imported: ReadonlyMap<string, string>, held: RunBytes): Record<string, (...args: any[]) => unknown> => ({
    sleep: (ms: number) => void (seen.slept += ms),
    "http.fetch": (target, o) => http(held, target, o),
    "engagements.list": (o = {}) => page([...engagements.values()].filter((e) => !o.status || o.status.includes(e.status)).map(({ team, canManage, canWrite, summary: _s, language: _l, scope: _c, systems: _y, ...e }) => (o.team ? { ...e, team, canManage, canWrite } : e)), o),
    "engagements.get": (id) => one(engagements, id, "That engagement"),
    "engagements.create": ({ title, type, summary = "", status = "planned" }) => {
      if (!person || person.agent || !person.canPlan) throw refuse("Only somebody who can plan engagements can have one made.", "forbidden");
      const e = engagement({ id: `engagement-${engagements.size + 1}`, code: `PT-26-${String(engagements.size + 1).padStart(3, "0")}`, title, type, summary, status, team: [{ id: person.id, name: person.name, role: "lead" }], canManage: true });
      engagements.set(e.id, e);
      return { id: e.id, code: e.code };
    },
    "engagements.syncScope": (id, targets) => {
      const e = scopeAt(person, id);
      const mine = e.scope.filter((t) => brought.has(t));
      const given = scopeInput.safeParse(targets);
      if (!given.success) throw refuse(`${given.error.issues[0]!.path.join(".") || "The targets"}: ${given.error.issues[0]!.message}`, "invalid");
      const plan = scopeDiff(e.scope.filter((t) => !brought.has(t)), mine, given.data);
      const done = countScope(plan);
      const added = plan.add.map(({ target }) => ({ ...target }));
      for (const t of added) brought.add(t);
      for (const t of mine) letGo.delete(t);
      for (const { row, target } of plan.change) Object.assign(row, target);
      e.scope = [...e.scope.filter((t) => !plan.remove.includes(t)), ...added];
      return done;
    },
    "engagements.leaveScope": (id) => {
      for (const t of scopeAt(person, id).scope) if (brought.has(t)) letGo.add(t);
    },
    "people.list": (o) => page((options.people ?? []).map(human), o),
    "people.away": (o) => page(options.away ?? [], o),
    "people.syncAway": (people: { email: string; away: TimeAway[] }[]) => {
      if (!people.length || people.length > 200) throw refuse("Give 1 to 200 people at a time.", "invalid");
      if (new Set(people.map((p) => p.email.trim().toLowerCase())).size < people.length) throw refuse("Someone is on the list twice.", "invalid");
      // Like Flawtrail: another kind or a reason isn't left out quietly, it is refused.
      const wrong = (a: TimeAway) => !["holiday", "conference", "training"].includes(a.kind) || (a.kind === "holiday" && !!a.name) || a.endDate < a.startDate || Object.keys(a).some((k) => !["kind", "name", "startDate", "endDate"].includes(k));
      if (people.some((p) => p.away.some(wrong))) throw refuse("Time away has a kind (holiday, conference or training), a startDate and an endDate, and a name when it isn't a holiday.", "invalid");
      const changed = people.filter((p) => JSON.stringify(seen.away.get(p.email) ?? []) !== JSON.stringify(p.away));
      for (const p of changed) seen.away.set(p.email, p.away);
      return { changed: changed.length, skipped: [] };
    },
    "systems.list": (o) => page([...systems.values()], o),
    "systems.get": (id) => one(systems, id, "That system"),
    "findings.list": (o = {}) =>
      page(
        [...findings.values()].filter((f) => (f.released || manifest.permissions.includes("read:drafts")) && (!o.ids || o.ids.includes(f.id)) && (!o.engagementId || f.engagement.id === o.engagementId) && (!o.status || o.status.includes(f.status)) && (o.ticket === undefined || !!f.ticket === o.ticket) && (!o.updatedAfter || f.updatedAt > o.updatedAfter)),
        o,
      ),
    "findings.get": (id) => mayRead(one(findings, id, "That finding")),
    "findings.update": (id, change) => {
      const f = mayRead(one(findings, id, "That finding"));
      if (!f.released) throw refuse("The finding isn't released yet.", "conflict");
      seen.updates.push({ id, ...change });
      Object.assign(f, change);
    },
    "findings.requestRetest": (id, note = "") => {
      const f = mayRead(one(findings, id, "That finding"));
      if (f.status === "ready_for_retest") throw refuse("A retest is already waiting.", "conflict");
      seen.retests.push({ id, note });
      f.status = "ready_for_retest";
    },
    "evidence.list": (id) => (mayRead(one(findings, id, "That finding")), (options.evidence?.[id] ?? []).map(evidence).filter((e) => !e.internal || manifest.permissions.includes("read:drafts"))),
    "report.get": (id) => ({ subtitle: "", ...one(new Map(Object.entries(options.reports ?? {})), id, "That report") }),
    "comments.add": (findingId, message, { visibility = "internal", ...o }: { visibility?: string; thread?: string; key?: string; from?: string; at?: string } = {}) => {
      mayRead(one(findings, findingId, "That finding"));
      const known = o.key ? seen.comments.find((c) => c.findingId === findingId && c.key === o.key && c.thread === o.thread) : undefined;
      if (known) known.text = message;
      else seen.comments.push({ findingId, text: message, visibility, ...o });
      return { added: !known };
    },
    "requests.list": (o = {}) => seen.asked.filter((r) => (!o.finding || r.finding === o.finding) && (!o.state || o.state.includes(r.state))),
    "schedules.start": (id) => {
      if (!manifest.schedules.some((s) => s.id === id)) throw refuse(`plugin.json has no schedule "${id}".`, "invalid");
      seen.started.push(id);
      return { started: true };
    },
    "notes.add": (engagementId, message) => (openEngagement(engagementId), void seen.notes.push({ engagementId, text: message })),
    "triage.add": (engagementId, issues: PluginIssue[], o = {}) => {
      const { code, title } = openEngagement(engagementId);
      seen.triage.push({ engagementId, issues, source: o.source ?? manifest.name });
      const before = triaged.length;
      const ids = issues.map((issue) => {
        const known = triaged.find((t) => t.engagementId === engagementId && sameIssue(t.issue, issue));
        if (known) return known.id;
        const f = finding({ id: `triage-${triaged.length + 1}`, ref: null, title: issue.title, severity: issue.severity, affected: issue.affected ?? [], description: issue.description ?? "", state: "triage", released: false, releasedAt: null, status: null, engagement: { id: engagementId, code, title } });
        findings.set(f.id, f);
        triaged.push({ id: f.id, engagementId, issue });
        return f.id;
      });
      const created = triaged.length - before;
      return { created, updated: 0, unchanged: issues.length - created, findings: ids.map(shown) };
    },
    "triage.accept": (ids: string[]) => {
      if (person?.agent) throw refuse("Findings wait in triage for a person.", "forbidden");
      const waiting = ids.flatMap((id) => findings.get(id) ?? []).filter((f) => f.state === "triage");
      for (const f of waiting) {
        const { code } = openEngagement(f.engagement.id);
        const numbers = [...findings.values()].filter((x) => x.engagement.id === f.engagement.id && x.ref).length;
        Object.assign(f, { state: "draft", ref: `${code}-F${String(numbers + 1).padStart(2, "0")}` });
      }
      return { accepted: waiting.length };
    },
    "inbox.add": (given) => {
      const read = inboxInput.safeParse(given);
      if (!read.success) throw refuse(read.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join(" "), "invalid");
      const reports: PluginReport[] = read.data;
      const fresh = reports.filter((r, i) => !seen.inbox.some((x) => sameIssue(x, r)) && reports.findIndex((x) => sameIssue(x, r)) === i);
      if (fresh.length + seen.inbox.filter((r) => r.state === "waiting").length > 200) throw refuse("200 of its reports are already waiting in the inbox.", "limit");
      const refused = fresh.flatMap((report) => {
        const id = `report-${seen.inbox.length + 1}`;
        const { rule, group = "" } = report;
        seen.inbox.push({ id, rule, group, state: "waiting", finding: null, report });
        return keepFiles(held, id, report.evidence ?? []).map((f) => ({ ...f, rule, group }));
      });
      return { added: fresh.length, known: reports.length - fresh.length, refused };
    },
    "inbox.attach": (which: { rule: string; group?: string }, given) => {
      const read = evidenceInput.safeParse(given);
      if (!read.success) throw refuse(read.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join(" "), "invalid");
      const report = seen.inbox.find((r) => sameIssue(r, which));
      if (!report) throw refuse("The plugin has no such report in the inbox.", "not_found");
      const f = report.finding ? findings.get(report.finding) : undefined;
      const to = f && !f.released ? "finding" : "report";
      seen.attached.push({ report: report.id, to, evidence: read.data });
      return { to, refused: keepFiles(held, report.id, read.data) };
    },
    "inbox.dismiss": (which: { rule: string; group?: string }, reason = "") => {
      const report = seen.inbox.find((r) => sameIssue(r, which));
      if (!report) throw refuse("The plugin has no such report in the inbox.", "not_found");
      if (!options.person?.canTriage || options.person.agent) throw refuse("Only people who triage the inbox can dismiss a report.", "forbidden");
      if (report.state !== "waiting") return { dismissed: false };
      Object.assign(report, { state: "dismissed", reason: String(reason) });
      return { dismissed: true };
    },
    "inbox.list": (o = {}) => page(seen.inbox.map(({ report: _report, reason: _reason, ...r }) => ({ ...r, finding: shown(r.finding) })).filter((r) => (!o.finding || r.finding === o.finding) && (!o.report || sameIssue(r, o.report)) && (!person || person.canTriage || !!r.finding)), o),
    "inventory.observe": (input: { customer: string; items: import("./api.ts").InventoryComparison[] }) => {
      if (!reaches(input.customer)) throw refuse("This source cannot report observations here.", "forbidden");
      seen.comparisons.push(input);
      return { accepted: input.items.length };
    },
    "inventory.serviceStates": ({ customer, externalIds }: { customer: string; externalIds: string[] }) => {
      if (inventory.state !== "active" || !inventory.customers.some(c => c.id === customer)) throw refuse("This source cannot compare services here.", "forbidden");
      const observations = (options.serviceStates ?? []).filter(s => s.customer === customer && externalIds.includes(s.externalId));
      if (observations.length > 2000) throw refuse("Too many services to compare in one batch.", "conflict");
      return observations.map(({ externalId, transport, port, state }) => ({ externalId, transport, port, state }));
    },
    "inventory.source": () => {
      const { targets: _, ...source } = inventory;
      return source;
    },
    "inventory.targets": (o = {}) =>
      page(inventory.targets.filter((t) => reaches(t.customer) && (!o.customer || t.customer === o.customer) && (!o.asset || t.id === o.asset) && (!o.types || o.types.includes(t.type))), o, MAX_INVENTORY),
    "inventory.report": ({ customer, run, assets }: { customer: string; run: string; assets: InventoryAsset[] }): InventoryReported => {
      if (inventory.state !== "active") throw refuse("An administrator paused this source of the asset inventory.", "forbidden");
      if (!reaches(customer)) throw refuse("An administrator hasn't given the plugin this customer's inventory.", "forbidden");
      if (!assets.length || assets.length > MAX_INVENTORY) throw refuse(`Report 1 to ${MAX_INVENTORY} assets at a time.`, "invalid");
      const again = seen.inventory.some((r) => r.run === run && r.customer === customer);
      if (!again) seen.inventory.push({ customer, run, assets });
      inventory.problem = "";
      const linked = assets.reduce((n, a) => n + (a.relations?.length ?? 0), 0);
      return { again, created: 0, enriched: again ? 0 : assets.length, unchanged: 0, review: 0, rejected: 0, problems: [],
        ...(linked ? { linked } : {}), ...options.inventoryReceipt };
    },
    "templates.add": (list) => (seen.templates.push(...list), { created: list.length, skipped: 0 }),
    "documents.list": (collection: string, at: { finding?: string; engagement?: string }) => (options.documents ?? [])
      .filter(d => d.collection === collection && (at.finding ? d.finding === at.finding : !!at.engagement && d.engagement === at.engagement))
      .map(({ id, title, revision }) => ({ id, title, revision })),
    "storage.get": (key, scope) => stored(place(key, scope))?.value ?? null,
    "storage.set": (key, value, o) => {
      reportable(person, key, value, o);
      // Reading something that isn't there gives null too.
      if (value === null) seen.storage.delete(place(key, o));
      else store(key, value, o);
    },
    "storage.add": (key, value, o) => {
      reportable(person, key, value, o);
      if (stored(place(key, o))) return false;
      store(key, value, o);
      return true;
    },
    "storage.delete": (key, scope) => {
      reportable(person, key, null, scope);
      seen.storage.delete(place(key, scope));
    },
    "storage.list": (prefix, scope) => {
      const shared = scope === "shared";
      const { finding, engagement } = shared ? {} : (scope ?? {});
      const theirs = (s: { key: string; finding: string | null; engagement: string | null }) => (shared ? !s.finding && !s.engagement : !person || (s.finding ? !!shown(s.finding) : !!s.engagement || isFormat(s.key)));
      return [...seen.storage.values()]
        .filter(theirs)
        .filter((s) => s.key.startsWith(prefix ?? "") && s.until > Date.now() && (!finding || s.finding === finding) && (finding || !engagement || s.engagement === engagement)).map(({ until: _until, ...s }) => s).reverse();
    },
    "secrets.has": (key) => !!secrets[key],
    "secrets.matches": (key, given) => secret(key) === given,
    "secrets.sign": (key, message) => createHmac("sha256", secret(key)).update(message).digest("hex"),
    "secrets.verify": (key, message, given) => createHmac("sha256", secret(key)).update(message).digest("hex") === given.replace(/^sha256=/, ""),
    "files.part": (name) => ({ text: one(imported, name, "That file"), next: null }),
  });

  const shared: SharedCalls<KeysScope> = { ...KEYS_CALLS, ...Object.fromEntries(Object.entries(BYTES_CALLS).map(([name, { input, work }]) => [name, { input, work: (s: KeysScope, args: never) => work(s.bytes, args) }])) };
  async function answer(kind: PluginRunKind, person: TestOptions["person"], imported: ReadonlyMap<string, string>, held: RunBytes, level: ToolLevel | undefined, method: string, args: string): Promise<string> {
    try {
      if (method !== "sleep") {
        if (!isPluginMethod(method)) throw refuse(`There is no ${method}.`, "invalid");
        const missing = missingPermissions(method, manifest.permissions);
        if (missing.length) throw refuse(`This needs the permission ${missing.join(" and ")} in plugin.json.`, "forbidden");
        const refused = refusedInKind(kind, method) ?? refusedAt(level, method, JSON.parse(args), forReports);
        if (refused) throw refuse(refused, "forbidden");
        const same = shared[method];
        if (same) return JSON.stringify({ value: (await same.work({ bytes: held, keys: ringOf }, same.input.parse(JSON.parse(args)) as never)) ?? null });
      }
      return JSON.stringify({ value: (await methods(person, imported, held)[method]!(...(JSON.parse(args) as unknown[]).map((a) => a ?? undefined))) ?? null });
    } catch (e) {
      return JSON.stringify({ error: { message: (e as Error).message, code: (e as { code?: string }).code ?? "failed" } });
    }
  }

  /** Runs a handler and returns its checked answer. Throws when it fails, as Flawtrail would report it. */
  async function run<K extends PluginRunKind>(kind: K, name: string, input: unknown, level?: ToolLevel, imported: ReadonlyMap<string, string> = new Map()): Promise<unknown> {
    const given = OWN_RUNS.has(kind) ? null : options.person;
    const person = given ? { agent: level === "read" || level === "write", canPlan: false, canTriage: false, managesPlugins: false, ...given } : null;
    const held = new RunBytes();
    const outcome = await sandbox.run(
      { code: pkg.server, kind, name, input: JSON.stringify(input), limits: RUN_LIMITS[kind]!, context: { plugin: { id: manifest.id, version: manifest.version }, settings, person, organisation: "Nordlys", origin: "https://flawtrail.test" } },
      { answer: (method, args) => answer(kind, person, imported, held, level, method, args), log: (level, message) => seen.logs.push(`${level}: ${message}`) },
    );
    if (!outcome.ok) throw new Error(outcome.stack ? `${outcome.message}\n${outcome.stack}` : outcome.message);
    return PLUGIN_RESULTS[kind].parse(JSON.parse(outcome.result));
  }

  function toolCall(id: string, input: ToolInput, asked = false) {
    const tool = manifest.tools.find((t) => t.id === id);
    if (!tool) throw new Error(`plugin.json has no tool "${id}".`);
    const read = toolInputSchema(tool, asked).parse(input) as ToolInput;
    const place = toolPlace(tool, read);
    if (place.findingId) mayRead(one(findings, place.findingId, "That finding"));
    if (place.engagementId) one(engagements, place.engagementId, "That engagement");
    return { tool, read };
  }
  const review = (id: string, input: ToolInput) =>
    run("review", id, input, "read").catch((e: Error) => {
      // A tool without one just asks.
      if (e.message.startsWith("The plugin has no review ")) return null;
      throw e;
    }) as Result<"review">;
  type Result<K extends PluginRunKind> = Promise<ReturnType<(typeof PLUGIN_RESULTS)[K]["parse"]>>;
  type At = { findingId?: string; engagementId?: string; assetId?: string };
  const at = (p: At = {}) => ({ findingId: p.findingId ?? null, engagementId: p.engagementId ?? (p.findingId ? (findings.get(p.findingId)?.engagement.id ?? null) : null), assetId: p.assetId ?? null });
  return {
    manifest,
    /** The keys of its settings, for a test that plays the other side. */
    keys,
    /** The records as the plugin left them. */
    findings,
    engagements,
    /** The targets it keeps in the scope of an engagement, without what people wrote there. */
    scopeOf: (id: string): Target[] => one(engagements, id, "That engagement").scope.filter((t) => brought.has(t) && !letGo.has(t)),
    seen,
    /** What an administrator decided about it as a source. Change it to pause it, or to give it a customer. */
    inventory,
    event: (event: string, e: { findingId?: string; engagementId?: string; systemId?: string; details?: Record<string, string | number> } = {}) => {
      const { assetId: _, ...about } = at(e);
      return run("event", event, { id: "a1", event, time: "2026-01-02T09:00:00.000Z", actor: { name: "Ada", kind: "human" }, systemId: e.systemId ?? null, details: e.details ?? {}, ...about });
    },
    schedule: (id: string, last: string | null = null) =>
      run("schedule", id, { last }).catch((e: Error) => {
        inventory.problem = e.message;
        throw e;
      }),
    action: (id: string, p?: At) => run("action", id, at(p)) as Result<"action">,
    panel: (id: string, p?: { findingId?: string; engagementId?: string }) => run("panel", id, at(p)) as Result<"panel">,
    widget: (id: string) => run("widget", id, {}) as Result<"widget">,
    /**
     * Uses a tool as an agent would. One that asks first makes a request
     * (seen.asked); `approve` then runs it, as after a person's yes.
     */
    async tool(id: string, input: ToolInput = {}) {
      const { tool, read: given } = toolCall(id, input, true);
      if (tool.level !== "ask") return run("tool", id, given, tool.level);
      const { read } = toolCall(id, { ...given, ...(await review(id, given))?.input });
      const place = toolPlace(tool, read);
      const request: ToolRequest = { id: `request-${seen.asked.length + 1}`, tool: id, input: read, state: "waiting", askedBy: options.person?.name ?? "Scout", askedAt: "2026-01-02T09:00:00.000Z", answer: "", finding: place.findingId, engagement: place.engagementId };
      seen.asked.push(request);
      return request;
    },
    /** What people see before they say yes. Fields can be missing, as when they start it themselves. */
    review: (id: string, input: ToolInput = {}) => review(id, input),
    /** A person says yes, to what an agent asked for or to what they filled in themselves. */
    async approve(id: string, input: ToolInput = {}) {
      const { tool, read } = toolCall(id, input);
      return actionResult.parse(await run("tool", id, read, tool.level));
    },
    call: (name: string, input?: unknown, p?: { findingId?: string; engagementId?: string }) => run("call", name, { input: input ?? null, ...at(p) }),
    check: (id: string, p: { engagementId: string; findingId?: string }) => run("check", id, at(p)) as Result<"check">,
    /** `content`: the file, or for an importer with `archive` also the files of a ZIP by name. `format`: the id of one that people made. */
    import: (id: string, fileName: string, content: string | Record<string, string>, includeInformational = false, format: string | null = null) => {
      const archive = manifest.importers.find((i) => i.id === id)?.archive;
      if (!archive && typeof content !== "string") throw new Error(`The importer "${id}" doesn't take several files. Set "archive": true in plugin.json.`);
      const imported = new Map(typeof content === "string" ? [[fileName, content]] : Object.entries(content));
      const files = archive ? [...imported].map(([name, text]) => ({ name, size: Buffer.byteLength(text) })) : [];
      return run("importer", id, { fileName, text: archive ? "" : content, files, includeInformational, format }, undefined, imported) as Result<"importer">;
    },
    export: (id: string, engagementId: string) => run("exporter", id, { engagementId }) as Result<"exporter">,
    hook: (id: string, r: { method?: string; query?: Record<string, string>; headers?: Record<string, string>; body?: string } = {}) => run("hook", id, { method: "POST", query: {}, headers: {}, body: "", ...r }) as Result<"hook">,
  };
}
