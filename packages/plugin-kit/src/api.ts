import type { z } from "zod";
import type { PluginEventName } from "./events.ts";
import type { InventoryAsset, InventoryLookup, InventoryReference, InventoryReported, InventorySource, InventoryTarget } from "./inventory.ts";
import type { actionResult, checkResult, exportResult, hookResult, importResult, panelResult, PluginEvidence, PluginIssue, PluginReport, reviewResult, widgetResult } from "./results.ts";
import type { Target } from "./scope.ts";
import type { SettingValue } from "./settings.ts";
import type { RequestState, ToolInput } from "./tools.ts";

// The types plugin authors work with. `definePlugin` gives every handler its
// types; the second argument is always `flawtrail`, the way back into Flawtrail.

export type * from "./inventory.ts";

// api.ts is the complete runtime module bundled into plugins. Keep imports type-only.
export const INVENTORY_RELATIONS = ["resolves_to", "runs_on", "published_by", "part_of", "uses", "authenticates_with", "stores_in", "communicates_with"] as const;
export type InventoryRelationKind = (typeof INVENTORY_RELATIONS)[number];

/**
 * One directed dependency for inventory.report. A relationship on its own
 * doesn't establish when the application was last running. For several links
 * from one asset you can put them together in its relations array.
 */
export function inventoryLink(from: InventoryReference & { network?: string }, kind: InventoryRelationKind, to: InventoryReference, observedAt?: string): InventoryAsset {
  return {
    type: from.type, value: from.value, ...(from.network && { network: from.network }), seen: false,
    relations: [{ kind, to: { type: to.type, value: to.value }, ...(observedAt && { observedAt }) }],
  };
}

type Severity = "critical" | "high" | "medium" | "low" | "info";
export type RemediationStatus = "open" | "in_progress" | "ready_for_retest" | "resolved" | "risk_accepted" | "false_positive";

export interface EngagementSummary {
  id: string;
  code: string;
  title: string;
  type: string;
  status: string;
  /** The name of the customer it is for; null for the organisation's own. */
  customer: string | null;
  startDate: string | null;
  endDate: string | null;
  deliveredAt: string | null;
  updatedAt: string;
  url: string;
}
export interface EngagementDetail extends EngagementSummary {
  summary: string;
  language: string;
  scope: Target[];
  systems: { id: string; key: string; name: string }[];
  team: TeamMember[];
  /** Whoever started this may change its team and dates. false when Flawtrail started it. */
  canManage: boolean;
  /** They may add findings to it. false when Flawtrail started it. */
  canWrite: boolean;
}
export interface TeamMember {
  /** The same person has the same id in every engagement. */
  id: string;
  name: string;
  role: string;
}
export interface PersonRecord {
  /** The same id as in a team. */
  id: string;
  name: string;
  /** What their role is called. An organisation can have roles of its own, so go by what they can do. */
  role: string;
  /** The consultancy they work for; null for the organisation's own people. */
  vendor: string | null;
  /** Can write findings on the engagements they are on, so they can be booked for a test. */
  canTest: boolean;
  /** Can plan engagements. */
  canPlan: boolean;
}
/** Something that may be tested, or must not be. */
export interface ScopeTarget {
  kind: "url" | "domain" | "host" | "ip_range" | "api" | "mobile_app" | "repository" | "cloud_account" | "other";
  /** "https://shop.example.com", "*.example.com", or what it is called when it has no address. */
  value: string;
  /** What to know about it, in a line or two. */
  notes?: string;
  /** false: nobody may test it. */
  inScope?: boolean;
}
/** What keeps somebody from testing. Flawtrail may get more of these, never sick leave. */
export type AwayKind = "holiday" | "conference" | "training";
/** Whole days, "2027-08-05" to "2027-08-08", the last one included. */
export interface TimeAway {
  kind: AwayKind;
  /** Which conference or training: "DEF CON". A holiday has none. */
  name?: string;
  startDate: string;
  endDate: string;
}
export interface AwayRecord extends TimeAway {
  id: string;
  personId: string;
  /** "" when nobody said which. */
  name: string;
}
/** Somebody, or a group of people. */
export interface Party {
  kind: "person" | "group";
  name: string;
}
export interface SystemRecord {
  id: string;
  key: string;
  name: string;
  description: string;
  kind: string;
  criticality: string;
  environment: string;
  url: string;
  tags: string[];
  owners: (Party & { role: "owner" | "technical" })[];
}
export interface FindingSummary {
  id: string;
  /** PT-26-014-F07, or null while it is in triage. */
  ref: string | null;
  title: string;
  severity: Severity;
  cvss: { vector: string; score: number } | null;
  /** Only the number, like 639, or "". */
  cwe: string;
  tags: string[];
  /** Where it is in QA; null when the person or plugin may only see released findings. */
  state: string | null;
  released: boolean;
  releasedAt: string | null;
  status: RemediationStatus | null;
  dueAt: string | null;
  /** When an accepted risk ends. */
  riskUntil: string | null;
  ticket: string;
  affected: string[];
  engagement: { id: string; code: string; title: string };
  system: { id: string; key: string; name: string } | null;
  updatedAt: string;
  url: string;
}
export interface FindingDetail extends FindingSummary {
  /** The write-up, as Markdown. */
  description: string;
  impact: string;
  steps: string;
  recommendation: string;
  references: string[];
  owasp: string;
  /** Who was asked to fix it. */
  fixers: Party[];
  riskReason: string;
  /** Whoever started this may change the write-up. false when Flawtrail started it. */
  canEdit: boolean;
  /** They may follow the fix: set its status and ticket, and ask for a retest. */
  canRemediate: boolean;
}
export interface EvidenceItem {
  id: string;
  /** `text` is tool output, `note` is plain text that somebody wrote. */
  kind: "image" | "http" | "text" | "note" | "file";
  caption: string;
  request: string;
  response: string;
  text: string;
  /** For images and files: what to call it in an export. */
  fileName: string | null;
  /** Only for the team. Comes along only with read:drafts. */
  internal: boolean;
  createdAt: string;
}
/** A file that Flawtrail couldn't keep, and why. */
export interface RefusedFile {
  name: string;
  why: string;
}
/** What became of something the plugin reported to the shared inbox. */
export interface InboxReport {
  id: string;
  /** As the plugin gave them. */
  rule: string;
  group: string;
  state: "waiting" | "accepted" | "dismissed";
  /** The finding it became, or was added to. null when there is none, or when the plugin or whoever started it can't read that one. */
  finding: string | null;
}
/** Something an agent asked one of the plugin's tools for that waits for a person, that a person decided about, or that the agent took back. */
export interface ToolRequest {
  id: string;
  /** As in plugin.json. */
  tool: string;
  input: ToolInput;
  state: RequestState;
  /** The agent that asked. */
  askedBy: string;
  askedAt: string;
  /** Why somebody refused it or the agent took it back, or what the plugin answered. */
  answer: string;
  finding: string | null;
  engagement: string | null;
}
export interface Page<T> {
  items: T[];
  /** Pass it back to get the next page; null at the end. */
  next: string | null;
}
interface Paging {
  limit?: number;
  after?: string;
}

/** What stored values belong to. They go away with it, and only people who can open it reach them. */
export type StorageScope = { finding: string } | { engagement: string };

export interface FetchOptions {
  method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  headers?: Record<string, string>;
  /** Text, bytes, or anything else to send as JSON. */
  body?: unknown;
  /** "bytes": the answer stays with Flawtrail and is in `bytes`, up to 64 MB. As text it can be 5 MB. */
  as?: "text" | "bytes";
  /**
   * How to sign in, by the keys of secrets in the plugin's settings. Flawtrail
   * fills them in; the plugin never sees them. `before` is what the header has
   * in front of the secret, for "Authorization: Token …" and the like.
   * `query` puts it in the address, for a system that takes its key nowhere
   * else. Such an address ends up in more logs on their side, so use one of the
   * others where there is a choice.
   */
  auth?: { bearer: string } | { basic: [user: string, secret: string] } | { header: [name: string, secret: string, before?: string] } | { query: [name: string, secret: string] };
  /** Seconds to wait, up to 30, or 100 for bytes. */
  timeout?: number;
}
export interface FetchResponse {
  status: number;
  ok: boolean;
  headers: Record<string, string>;
  /** Empty when it was fetched as bytes. */
  text: string;
  bytes: Bytes | null;
  json<T = unknown>(): T;
}

/**
 * A file, an encrypted message or anything else that isn't text. The plugin
 * never holds it: this is what to call it by while the plugin runs, and
 * afterwards it is gone.
 */
export interface Bytes {
  readonly bytes: string;
  readonly size: number;
  /** Hex. */
  readonly sha256: string;
}
/** How bytes are written as text. */
export type BytesForm = "text" | "hex" | "base64";

export interface Flawtrail {
  readonly api: number;
  readonly plugin: { id: string; version: string };
  /** What an administrator filled in. Secrets aren't here. */
  readonly settings: Record<string, SettingValue>;
  /** Who started this, or null when Flawtrail did. `agent`: an AI agent, by using one of the plugin's tools. `canPlan`: they can make engagements. `canTriage`: they triage the shared inbox. `managesPlugins`: they may change the plugin's settings. */
  readonly person: { id: string; name: string; agent: boolean; canPlan: boolean; canTriage: boolean; managesPlugins: boolean } | null;
  readonly organisation: string;
  /** A full address of a page in Flawtrail, for messages that leave it. */
  url(path: string): string;

  readonly engagements: {
    /**
     * `team: true` brings the people along, so a list needs no `get` for each
     * one. `canManage`: whoever started this may change its team and dates.
     * `canWrite`: they may add findings to it.
     */
    list(o: { status?: string[]; updatedAfter?: string; team: true } & Paging): Promise<Page<EngagementSummary & { team: TeamMember[]; canManage: boolean; canWrite: boolean }>>;
    list(o?: { status?: string[]; updatedAfter?: string; team?: false } & Paging): Promise<Page<EngagementSummary>>;
    get(id: string): Promise<EngagementDetail>;
    /**
     * Makes one, with whoever pressed the button as its lead. Only for people
     * who can plan engagements (`person.canPlan`), so an event, a schedule or an
     * agent can't. `type` is one as in `list`, such as "bug_bounty". `active`
     * when the work goes on already; else it is planned.
     */
    create(e: { title: string; type: string; summary?: string; status?: "planned" | "active" }): Promise<{ id: string; code: string }>;
    /**
     * Keeps the scope up to date from somewhere else. Give everything each
     * time, up to 1,000: it takes the place of what this plugin gave for the
     * engagement before, and an empty list takes it all away. What people wrote
     * themselves stays, and a target they have already isn't added again.
     * People can't change what a plugin brought. A person has to be able to
     * change the scope themselves, an agent can't, and in an engagement that is
     * delivered or closed nobody can.
     */
    syncScope(engagementId: string, targets: ScopeTarget[]): Promise<{
      /** Targets that are on this side of the scope now, and weren't before. */
      added: number;
      /** Targets that aren't in it any more. */
      removed: number;
      /** Targets that are where they were, with another kind or other notes. */
      changed: number;
    }>;
    /**
     * Stops keeping it up to date. What this plugin brought stays, and people
     * can change it from then on. What they left as it was is the plugin's
     * again with the next `syncScope`.
     */
    leaveScope(engagementId: string): Promise<void>;
  };
  /** Active people, no agents. Somebody who can't look people up in Flawtrail gets only themselves. */
  readonly people: {
    list(o?: Paging): Promise<Page<PersonRecord>>;
    /** When people are away. Empty while the organisation doesn't use it. */
    away(o?: Paging): Promise<Page<AwayRecord>>;
    /**
     * Brings time away from another system, 200 people at a time. What is
     * given takes the place of what this plugin gave for these people before;
     * an empty list takes it all away. What people added themselves stays.
     * Leave out sick leave and anything else that isn't one of the kinds.
     */
    syncAway(people: { email: string; away: TimeAway[] }[]): Promise<{
      /** People with something else than before. */
      changed: number;
      /** The addresses of whoever doesn't work here, or isn't booked for tests. */
      skipped: string[];
    }>;
  };
  readonly systems: { list(o?: Paging): Promise<Page<SystemRecord>>; get(id: string): Promise<SystemRecord> };
  readonly findings: {
    /** `ids`: only these, up to 200. Ones that can't be read are left out. */
    list(o?: { ids?: string[]; engagementId?: string; status?: RemediationStatus[]; updatedAfter?: string; ticket?: boolean } & Paging): Promise<Page<FindingSummary>>;
    get(id: string): Promise<FindingDetail>;
    update(id: string, change: { ticket?: string; status?: "open" | "in_progress" }): Promise<void>;
    requestRetest(id: string, note?: string): Promise<void>;
  };
  readonly evidence: { list(findingId: string): Promise<EvidenceItem[]> };
  readonly report: { get(engagementId: string): Promise<{ title: string; subtitle: string; sections: { title: string; markdown: string }[] }> };
  readonly comments: {
    /**
     * A comment under the plugin's name. The rest is for bringing a discussion
     * along from somewhere else: `thread` keeps what belongs together in one
     * discussion, `key` makes sure that a comment comes in once (with another
     * text it is changed), `from` is who wrote it there and `at` when. People
     * always see that it came through the plugin.
     */
    add(findingId: string, text: string, o?: { visibility?: "internal" | "shared"; thread?: string; key?: string; from?: string; at?: string }): Promise<{ added: boolean }>;
  };
  /** What agents asked the plugin's tools for that a person has to say yes to. The newest 200, as far as whoever started this can see them. */
  readonly requests: { list(o?: { finding?: string; state?: ToolRequest["state"][] }): Promise<ToolRequest[]> };
  /**
   * Runs one of the plugin's own schedules now, in the background: for a button
   * that fetches at once. Flawtrail starts it, as always, so it sees everything
   * the plugin may, and not only what whoever pressed the button may. `false`
   * when it is running already, or began less than a minute ago: then it runs
   * once more as soon as that minute is over.
   */
  readonly schedules: { start(id: string): Promise<{ started: boolean }> };
  readonly notes: { add(engagementId: string, text: string): Promise<void> };
  readonly triage: {
    add(engagementId: string, issues: PluginIssue[], o?: { source?: string }): Promise<{
      created: number;
      updated: number;
      unchanged: number;
      /** The finding of each issue, in the same order. null for one the plugin can't read: without read:drafts it can't read what is in triage. */
      findings: (string | null)[];
    }>;
    /**
     * Takes findings out of triage, up to 100 at a time: they become drafts and
     * get their numbers in this order. For what was checked elsewhere already,
     * and where somebody said that it may. Ones that aren't in triage, or that an
     * agent changed there, are left as they are. Not for agents: their findings wait for a person.
     */
    accept(findingIds: string[]): Promise<{ accepted: number }>;
  };
  /** The shared inbox, for findings whose engagement nobody knows yet. People put each one where it belongs, or dismiss it. */
  readonly inbox: {
    /**
     * Up to 100 at a time, all of them or none. The same rule and group is one
     * report for good: `known` ones are left as they are, also when somebody
     * dismissed them. Throws `limit` while 200 of the plugin's reports wait.
     * Evidence can be a file of any kind, up to 25 MB: what Flawtrail doesn't
     * know is only ever downloaded. `refused` are the files it couldn't keep.
     */
    add(reports: PluginReport[]): Promise<{ added: number; known: number; refused: (RefusedFile & { rule: string; group: string })[] }>;
    /**
     * More evidence for one of the plugin's reports. It goes to the finding that
     * the report became, for the team only, or to the report itself while it
     * waits, or when that finding is released or can't be changed any more.
     */
    attach(report: { rule: string; group?: string }, evidence: PluginEvidence[]): Promise<{ to: "report" | "finding"; refused: RefusedFile[] }>;
    /**
     * Dismisses one of the plugin's reports, for whoever started this: they need
     * the right to triage the inbox (`person.canTriage`), so an event, a schedule
     * or an agent can't. For a button that also tells the other system. `false`
     * when somebody has decided about it already.
     */
    dismiss(report: { rule: string; group?: string }, reason?: string): Promise<{ dismissed: boolean }>;
    /** The plugin's own reports. With `finding`, the ones that became that finding or were added to it. With `report`, only that one. */
    list(o?: { finding?: string; report?: { rule: string; group?: string } } & Paging): Promise<Page<InboxReport>>;
  };
  /** The asset inventory, as far as an administrator let the plugin in under Settings, Asset inventory. */
  readonly inventory: {
    /** Scheduled comparisons for records previously mapped by this source. Omissions never resolve an observation. */
    observe(input: { customer: string; items: InventoryComparison[] }): Promise<{ accepted: number }>;
    /** What an administrator decided about it. The customers are those that whoever started this can see too. */
    source(): Promise<InventorySource>;
    /** Schedules only. Observations by other sources for up to 100 of this source’s own external IDs. */
    serviceStates(o: { customer: string; externalIds: string[] }): Promise<{ externalId: string; transport: string; port: number; state: string }[]>;
    /**
     * What it may look up elsewhere: public addresses and domain names of its customers, up to 1,000 at a time. What is
     * private never comes along, and neither does anything else that Flawtrail knows about it. `asset`: only this one.
     */
    targets(o?: { customer?: string; asset?: string; types?: InventoryLookup[]; limit?: number; after?: string }): Promise<Page<InventoryTarget>>;
    /**
     * Tells the inventory of one customer about up to 1,000 assets. The source is always this plugin, and what it may
     * change and what waits for a yes is for an administrator to say. `run`: what you call this delivery. The same one
     * again changes nothing, so a turn that was cut off can be repeated.
     */
    report(r: { customer: string; run: string; assets: InventoryAsset[] }): Promise<InventoryReported>;
  };
  readonly templates: {
    add(
      templates: { title: string; category?: string; severity?: Severity; cvss?: string; cwe?: string; description?: string; impact?: string; steps?: string; recommendation?: string; references?: string[]; tags?: string[]; language?: string }[],
    ): Promise<{ created: number; skipped: number }>;
  };

  /** Metadata only. The calling person needs full access to the exact owner. */
  readonly documents: {
    list(collection: string, owner: { engagement: string } | { finding: string }): Promise<{ id: string; title: string; revision: number }[]>;
  };
  readonly storage: {
    get<T = unknown>(key: string, scope?: StorageScope): Promise<T | null>;
    /** `ttl`: seconds to keep it. A key in `report` in plugin.json is for whoever may write in the engagement. */
    set(key: string, value: unknown, o?: Partial<{ finding: string; engagement: string; ttl: number }>): Promise<void>;
    /**
     * Like set, but only when nothing is stored there; says whether it was
     * stored. For what may happen only once, also when two runs start together.
     */
    add(key: string, value: unknown, o?: Partial<{ finding: string; engagement: string; ttl: number }>): Promise<boolean>;
    delete(key: string, scope?: StorageScope): Promise<void>;
    /**
     * What is stored with one finding or engagement. Without a scope, everything
     * the plugin stored; when a person started the run, only what is stored with
     * the findings and engagements they can open, and the formats of importers.
     * `"shared"`: only what belongs to no finding or engagement, for anybody who
     * started the run. Decide yourself what they may see of it.
     * The newest 5,000 first.
     */
    list<T = unknown>(prefix?: string, scope?: StorageScope | "shared"): Promise<{ key: string; value: T; finding: string | null; engagement: string | null }[]>;
  };
  readonly secrets: {
    has(key: string): Promise<boolean>;
    /** Whether this is the secret, for a system that sends the secret itself instead of a signature. */
    matches(key: string, given: string): Promise<boolean>;
    /** HMAC-SHA256 with a secret, as hex. */
    sign(key: string, text: string): Promise<string>;
    verify(key: string, text: string, hexSignature: string): Promise<boolean>;
  };
  /**
   * A setting of type "keys": Flawtrail makes the keys and keeps them, and the
   * plugin uses them by the name of the setting. `content` is bytes, or text to
   * use as UTF-8. Encryption is the format of age (age-encryption.org), and a
   * signature is Ed25519, as hex.
   */
  readonly keys: {
    /** `encryption` (age1pq1…) and `signing` (flawtrail1…) are for others to know. `made`: the day of the first one. It can be replaced, `signing` never is. */
    public(key: string): Promise<{ encryption: string; signing: string; made: string }>;
    sign(key: string, content: Bytes | string): Promise<string>;
    /** `signer`: somebody's public key for signing, flawtrail1…. */
    verify(signer: string, content: Bytes | string, signature: string): Promise<boolean>;
    /** For whoever has this public key. */
    encrypt(recipient: string, content: Bytes | string): Promise<Bytes>;
    /** `recipient`: which of its own public keys it was encrypted for. Older ones still work. Throws `invalid` when none does. */
    decrypt(key: string, bytes: Bytes): Promise<{ content: Bytes; recipient: string }>;
  };
  /** Up to 256 MB at the same time. */
  readonly bytes: {
    from(text: string, as?: BytesForm): Promise<Bytes>;
    /** One after the other. Text goes in as UTF-8. */
    join(parts: (Bytes | string)[]): Promise<Bytes>;
    /** From one place up to, and not including, another. */
    slice(b: Bytes, from: number, to?: number): Promise<Bytes>;
    read(b: Bytes, as?: BytesForm, from?: number, to?: number): Promise<string>;
    /** Lets go of them before the run ends. */
    drop(b: Bytes): Promise<void>;
  };
  /** What someone is importing, for an importer with `archive`. Read one, keep what you need of it, then read the next. */
  readonly files: { text(name: string): Promise<string> };
  fetch(url: string | { secret: string }, options?: FetchOptions): Promise<FetchResponse>;

  /** Reads XML. Elements are always lists; attributes start with "@"; see xmlText and xmlAttr. */
  xml(text: string): Record<string, XmlNode[]>;
  sha256(text: string): string;
  /** A new random one. */
  uuid(): string;
  /** What a vector amounts to, as Flawtrail counts it. Null unless it is CVSS 3.1 or 4.0 with every base value. */
  cvss(vector: string): { vector: string; score: number; severity: Severity } | null;
  sleep(ms: number): Promise<void>;
  readonly log: Record<"info" | "warn" | "error", (message: string, details?: unknown) => void>;
}

export type XmlNode = string | { [key: string]: string | XmlNode[] };

export interface PluginEvent {
  id: string;
  event: PluginEventName;
  time: string;
  actor: { name: string; kind: "human" | "agent" | "plugin" } | null;
  engagementId: string | null;
  findingId: string | null;
  systemId: string | null;
  /** States and numbers, such as { from: "open", to: "in_progress" }. */
  details: Record<string, string | number>;
}
/** Where a button, panel or screen was used. */
export interface PlaceInput {
  engagementId: string | null;
  findingId: string | null;
  /** An asset in the inventory, one of those that `inventory.targets` gives. */
  assetId: string | null;
}

export interface ImportInput {
  /** What the person chose. */
  fileName: string;
  /** What is in it. Empty for an importer with `archive`: that one reads `files`. */
  text: string;
  /** With `archive`: the files in the ZIP, or the one file when it wasn't a ZIP. Read them with flawtrail.files.text(name). */
  files: { name: string; size: number }[];
  includeInformational: boolean;
  /** For an importer with `formats`: which one it is, by the id it is stored under. */
  format: string | null;
}

type Awaitable<T> = T | Promise<T>;
type Handler<I, O> = (input: I, flawtrail: Flawtrail) => Awaitable<O>;

/** What a handler of `widgets` returns. */
export type WidgetAnswer = z.input<typeof widgetResult>;

export interface PluginDefinition {
  events?: Partial<Record<PluginEventName, Handler<PluginEvent, unknown>>>;
  schedules?: Record<string, Handler<{ last: string | null }, unknown>>;
  actions?: Record<string, Handler<PlaceInput, z.input<typeof actionResult>>>;
  panels?: Record<string, Handler<PlaceInput, z.input<typeof panelResult>>>;
  /** On the home page of whoever is looking: flawtrail.person. */
  widgets?: Record<string, Handler<Record<string, never>, WidgetAnswer>>;
  /**
   * For AI agents: flawtrail.person. The input is checked against plugin.json,
   * and the answer is any JSON. A tool that asks first runs after a person has
   * said yes, with what they read and maybe changed, and as them; it answers
   * like a button.
   */
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  tools?: Record<string, Handler<any, unknown>>;
  /**
   * The form of a tool: what is filled in, and what people should know before
   * they say yes. Runs when an agent uses a tool that asks first, and every
   * time people open the form. Throw to tell the agent, or the person, why it
   * can't be done. Changes nothing.
   */
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  reviews?: Record<string, Handler<any, z.input<typeof reviewResult>>>;
  /** The ones of `settingsCalls` too. The input is whatever the plugin's own screen sends. Check it. */
  calls?: Record<string, Handler<{ input: unknown } & PlaceInput, unknown>>;
  checks?: Record<string, Handler<{ engagementId: string; findingId: string | null }, z.input<typeof checkResult>>>;
  importers?: Record<string, Handler<ImportInput, z.input<typeof importResult>>>;
  exporters?: Record<string, Handler<{ engagementId: string }, z.input<typeof exportResult>>>;
  hooks?: Record<string, Handler<{ method: string; query: Record<string, string>; headers: Record<string, string>; body: string }, z.input<typeof hookResult>>>;
}

/** Declares a plugin's backend. Every id in here also has to be in plugin.json. */
export function definePlugin(plugin: PluginDefinition): PluginDefinition {
  return plugin;
}

/** Thrown by calls to Flawtrail. `code` says why, for code that wants to react. */
export interface FlawtrailError extends Error {
  code: "forbidden" | "not_found" | "invalid" | "conflict" | "limit" | "network" | "failed";
}

/**
 * Text from elsewhere for a field that takes Markdown, so "*.example.com" stays
 * what it is. Lists and paragraphs still work.
 */
export const escapeMarkdown = (text: string): string => text.replace(/[\\`*_]/g, "\\$&");

/** The text of an XML element, or "". */
export function xmlText(node: XmlNode | XmlNode[] | undefined): string {
  if (node === undefined) return "";
  if (typeof node === "string") return node;
  if (Array.isArray(node)) return node.map(xmlText).join("");
  return typeof node["#text"] === "string" ? node["#text"] : "";
}
/** An attribute of an XML element, or "". */
export function xmlAttr(node: XmlNode | undefined, name: string): string {
  const v = node && typeof node === "object" ? node[`@${name}`] : undefined;
  return typeof v === "string" ? v : "";
}
/** The child elements with this name. */
export function xmlChildren(node: XmlNode | undefined, name: string): XmlNode[] {
  const v = node && typeof node === "object" ? node[name] : undefined;
  return Array.isArray(v) ? v : [];
}

/**
 * The rows of a CSV file, one at a time, so that a large one isn't in memory
 * twice. A cell in quotes can have line breaks and the separator in it, and a
 * quote is written twice. Empty lines are left out. `cut` hears that the text
 * ended inside quotes: one that never closes takes the rest of the file.
 */
export function* csvRows(text: string, separator: string, from = 0, cut?: () => void): Generator<string[]> {
  const between = separator.charCodeAt(0);
  let row: string[] = [];
  let at = from;
  while (at < text.length) {
    let cell = "";
    if (text[at] === '"') {
      for (at++; ; ) {
        const quote = text.indexOf('"', at);
        const end = quote < 0 ? text.length : quote;
        cell += text.slice(at, end);
        at = end + 1;
        if (quote < 0) cut?.();
        if (quote < 0 || text[at] !== '"') break;
        cell += '"';
        at++;
      }
    }
    const start = at;
    for (; at < text.length; at++) {
      const c = text.charCodeAt(at);
      if (c === between || c === 10 || c === 13) break;
    }
    row.push(cell + text.slice(start, at));
    if (text.charCodeAt(at) === between) {
      if (++at < text.length) continue;
      row.push("");
    }
    if (text[at] === "\r" && text[at + 1] === "\n") at++;
    at++;
    if (row.length > 1 || row[0]!.trim()) yield row;
    row = [];
  }
}

/** The name of a column, whatever its capitals and spaces. */
export const csvName = (cell: string): string => cell.trim().replace(/\s+/g, " ").toLowerCase();

/**
 * Where the names of the columns are: the first of the first 20 rows that has
 * all of these, in any order. Null when the file has no such row. Works for
 * semicolons, commas, tabs and |.
 */
export function csvHeader(text: string, columns: string[]): { separator: string; row: number } | null {
  const wanted = columns.map(csvName);
  const head = text.slice(0, 64 * 1024);
  for (const separator of [";", ",", "\t", "|"]) {
    let row = 0;
    for (const cells of csvRows(head, separator)) {
      const names = new Set(cells.map(csvName));
      if (wanted.length && wanted.every((name) => names.has(name))) return { separator, row };
      if (++row === 20) break;
    }
  }
  return null;
}

/**
 * The text of a file, as Flawtrail reads it for an importer: UTF-8, UTF-16, or
 * for a table the Windows-1252 that Excel still writes. For a screen where
 * somebody chooses a file; the backend has no bytes to read.
 */
export function decodeText(bytes: Uint8Array): string {
  const as = (encoding: string, from = 0) => new TextDecoder(encoding).decode(from ? bytes.subarray(from) : bytes);
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return as("utf-16le", 2);
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return as("utf-16be", 2);
  // Without its mark: every other byte of ordinary letters is zero.
  const start = bytes.subarray(0, 400);
  const zeros = [0, 1].map((odd) => start.filter((b, i) => !b && i % 2 === odd).length);
  if (zeros[1]! > start.length / 4 && !zeros[0]) return as("utf-16le");
  if (zeros[0]! > start.length / 4 && !zeros[1]) return as("utf-16be");
  const text = as("utf-8");
  // What scanners write is UTF-8, with a broken byte in it now and then. In a table where most letters are broken, it is something else.
  if (/^\s*[<{[]/.test(text)) return text;
  let broken = 0;
  let whole = 0;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    if (c === 0xfffd) broken++;
    else if (c > 0x7f) whole++;
  }
  return broken > whole ? as("windows-1252") : text;
}

export interface InventoryComparison {
  externalId: string;
  key: string;
  kind: string;
  title: string;
  expected: string;
  observed: string;
  port?: number;
  transport?: "tcp" | "udp" | "sctp";
  status: "open" | "resolved" | "recorded";
}
