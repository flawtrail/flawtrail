import type { CleanUp } from "@flawtrail/core";
import type { ModelName } from "../client";

// What happens to every table when an engagement is locked away. A new table, or a new
// column that points at an engagement, a finding, a report version or an upload, has to
// get its line here: apps/worker/test/lock-tables.test.ts reads the schema and fails until it has.
//
// `rows` is what belongs to one engagement, as a condition in SQL with :id for that
// engagement. The tables are in an order in which nothing points at something further down,
// apart from itself. They are filled in that order and emptied in the opposite one.

export type Fate =
  /** Its rows go into the locked file and are deleted. */
  | { fate: "file"; rows: string; points?: string[]; cleanUp?: Exclude<CleanUp, "engagement" | "remind">; onlySome?: string; without?: "leave out" }
  /** Its rows go into the file and stay, without what is in these columns: the column, and what is there instead. */
  | { fate: "cut"; rows: string; points?: string[]; empty: Record<string, string>; cleanUp?: Exclude<CleanUp, "engagement" | "remind"> }
  /** Deleted, and not in the file: it doesn't come back. */
  | { fate: "deleted"; rows: string; points?: string[]; why: string }
  /** It stays as it is, although it is about an engagement or can be. */
  | { fate: "stays"; points?: string[]; why: string }
  /** Nothing in it is about an engagement. */
  | { fate: "other" };

const FINDINGS = `SELECT id FROM "Finding" WHERE "engagementId" = :id`;
const REPORTS = `SELECT id FROM "InboxItem" WHERE "findingId" IN (${FINDINGS})`;
const ASKS = `SELECT id FROM "TestRequest" WHERE "engagementId" = :id`;

/** What locking and deleting write down themselves: counts, and never anything secret. It stays readable. */
export const OWN_ACTIONS = ["asked_to_lock", "locked_engagement", "lock_failed", "asked_to_unlock", "opened_locked", "unlocked_engagement", "unlock_failed", "wrong_passphrase", "announced_clean_up", "cleaned_up", "kept_longer"] as const;

export const TABLES: Record<ModelName, Fate> = {
  // ── What goes into the file ──
  Engagement: {
    fate: "cut",
    points: ["earlierId"],
    rows: `id = :id`,
    empty: { summary: "''", subtitle: "''", fields: "'{}'", reportYjs: "NULL", letter: "NULL" },
  },
  // Which uploads these are is worked out from everything else (rows.ts): some are only named in a text.
  Asset: { fate: "file", points: ["engagementId"], rows: `"engagementId" = :id AND kind <> 'locked'` },
  PdfPassword: { fate: "file", points: ["engagementId"], rows: `"engagementId" = :id` },
  ScopeItem: { fate: "file", points: ["engagementId"], rows: `"engagementId" = :id` },
  ReportSection: { fate: "file", points: ["engagementId"], rows: `"engagementId" = :id` },
  ReportSectionVersion: { fate: "file", rows: `"sectionId" IN (SELECT id FROM "ReportSection" WHERE "engagementId" = :id)`, cleanUp: "comments" },
  ImportBatch: { fate: "file", points: ["engagementId"], rows: `"engagementId" = :id` },
  Finding: { fate: "file", points: ["engagementId", "duplicateOfId"], rows: `"engagementId" = :id` },
  FindingFixer: { fate: "file", points: ["findingId"], rows: `"findingId" IN (${FINDINGS})`, without: "leave out" },
  FindingFixerGroup: { fate: "file", points: ["findingId"], rows: `"findingId" IN (${FINDINGS})`, without: "leave out" },
  FindingVersion: { fate: "file", points: ["findingId"], rows: `"findingId" IN (${FINDINGS})`, cleanUp: "comments" },
  Retest: { fate: "file", points: ["findingId", "engagementId"], rows: `"findingId" IN (${FINDINGS})` },
  Evidence: { fate: "file", points: ["findingId", "assetId"], rows: `"findingId" IN (${FINDINGS})`, cleanUp: "evidence" },
  // What was reported before it became one of these findings says the same thing.
  InboxItem: { fate: "file", points: ["findingId"], rows: `"findingId" IN (${FINDINGS})` },
  InboxEvidence: { fate: "file", points: ["assetId"], rows: `"itemId" IN (${REPORTS})`, cleanUp: "evidence" },
  AttackPath: { fate: "file", points: ["engagementId"], rows: `"engagementId" = :id` },
  AttackStep: { fate: "file", points: ["findingId"], rows: `"pathId" IN (SELECT id FROM "AttackPath" WHERE "engagementId" = :id)` },
  LogEntry: { fate: "file", points: ["engagementId", "findingId"], rows: `"engagementId" = :id`, cleanUp: "log" },
  EngagementNote: { fate: "file", points: ["engagementId", "findingId"], rows: `"engagementId" = :id`, cleanUp: "comments" },
  EngagementChecklist: { fate: "file", points: ["engagementId"], rows: `"engagementId" = :id` },
  ChecklistItem: { fate: "file", points: ["findingId"], rows: `"checklistId" IN (SELECT id FROM "EngagementChecklist" WHERE "engagementId" = :id)` },
  CommentThread: { fate: "file", points: ["engagementId", "findingId"], rows: `"engagementId" = :id`, cleanUp: "comments" },
  Comment: { fate: "file", rows: `"threadId" IN (SELECT id FROM "CommentThread" WHERE "engagementId" = :id)`, cleanUp: "comments" },
  ReportVersion: { fate: "file", points: ["engagementId", "pdfAssetId"], rows: `"engagementId" = :id` },
  // What somebody wrote when they asked for this test: what worries them, and their answers.
  TestRequest: { fate: "file", points: ["earlierId", "engagementId"], rows: `"engagementId" = :id` },
  // Only ids and dates, but it also remembers that somebody was told about a deadline. What says that
  // a system should be tested again stays, or its owners would hear it twice.
  Email: { fate: "file", points: ["findingId", "engagementId"], rows: `("engagementId" = :id OR "findingId" IN (${FINDINGS})) AND kind NOT IN ('clean_up', 'test_due')`, without: "leave out" },
  // What a plugin stored without saying what it is about can't be found.
  PluginStore: { fate: "file", points: ["findingId", "engagementId"], rows: `"engagementId" = :id OR "findingId" IN (${FINDINGS})`, without: "leave out" },
  PluginDocument: { fate: "file", points: ["findingId", "engagementId"], rows: `"engagementId" = :id OR "findingId" IN (${FINDINGS})`, without: "leave out" },
  PluginDocumentRevision: { fate: "file", rows: `"documentId" IN (SELECT id FROM "PluginDocument" WHERE "engagementId" = :id OR "findingId" IN (${FINDINGS}))`, without: "leave out" },
  PluginRequest: { fate: "file", points: ["findingId", "engagementId"], rows: `"engagementId" = :id OR "findingId" IN (${FINDINGS})`, without: "leave out" },
  // The assets stay: they belong to the customer. What ties them to this engagement goes with it.
  InventoryFinding: { fate: "file", points: ["findingId"], rows: `"findingId" IN (${FINDINGS})`, without: "leave out" },
  InventorySnapshot: { fate: "file", points: ["engagementId"], rows: `"engagementId" = :id` },
  InventoryProposal: { fate: "file", points: ["engagementId", "findingId"], rows: `"engagementId" = :id OR "findingId" IN (${FINDINGS})`, without: "leave out" },
  // The audit log keeps who did what kind of thing and when.
  ActivityEvent: {
    fate: "cut",
    points: ["engagementId", "findingId"],
    rows: `("engagementId" = :id OR "findingId" IN (${FINDINGS}) OR ("entityType" = 'inbox' AND "entityId" IN (${REPORTS})) OR ("entityType" = 'test_request' AND "entityId" IN (${ASKS}))) AND action NOT IN (${OWN_ACTIONS.map((a) => `'${a}'`).join(", ")})`,
    empty: { metadata: "'{}'", findingId: "NULL" },
    cleanUp: "activity",
  },

  // ── What is deleted ──
  ReportLink: { fate: "deleted", points: ["versionId"], rows: `"versionId" IN (SELECT id FROM "ReportVersion" WHERE "engagementId" = :id)`, why: "a link somebody has forgotten about must not work again after unlocking" },
  Job: {
    fate: "deleted",
    rows: `type NOT IN ('lock', 'unlock') AND (payload->>'engagementId' = :id OR payload->'input'->>'engagementId' = :id OR payload->'input'->>'findingId' IN (${FINDINGS}))`,
    why: "what was still to do is about something that isn't there any more",
  },

  // ── What stays ──
  EngagementMember: { fate: "stays", points: ["engagementId"], why: "who tested is readable, and decides who may unlock" },
  EngagementSystem: { fate: "stays", points: ["engagementId"], why: "which systems were tested is readable" },
  EngagementView: { fate: "stays", points: ["engagementId"], why: "who opened it last, and pinned it" },
  EngagementLock: { fate: "stays", points: ["engagementId"], why: "says who locked it and why, and where the file is" },
  LockedFinding: { fate: "stays", points: ["engagementId"], why: "is what stays of a finding: numbers, dates and severity" },
  EngagementCleanUp: { fate: "stays", points: ["engagementId"], why: "says what is going to be deleted" },
  WebhookDelivery: { fate: "stays", why: "has the engagement's code and title and the finding's number, and never a text; it goes after a month" },
  AgentConnection: { fate: "stays", points: ["engagementIds"], why: "says which engagements somebody chose for an app" },
  ApiToken: { fate: "stays", points: ["engagementIds"], why: "says which engagements somebody chose for a token" },
  PluginRun: { fate: "stays", why: "a plugin's own log can't say what it was about; it goes after two weeks" },
  LiveTicket: { fate: "stays", points: ["room"], why: "counts for a minute" },
  LiveMessage: { fate: "stays", why: "what web servers told each other goes after a minute" },
  LightCopy: { fate: "stays", why: "has the paths of pictures, and goes with their files" },
  RemovedFile: { fate: "stays", why: "has the paths of files that are to be deleted" },
  InventoryImage: { fate: "stays", points: ["evidenceId", "fileId", "redactedId"], why: "is a picture of an asset of the customer, with a file of its own" },

  // ── What is about something else ──
  User: { fate: "other" },
  Dashboard: { fate: "other" },
  TimeAway: { fate: "other" },
  Role: { fate: "other" },
  Customer: { fate: "other" },
  CustomerStaff: { fate: "other" },
  Group: { fate: "other" },
  GroupMember: { fate: "other" },
  Vendor: { fate: "other" },
  AgentConnectionToken: { fate: "other" },
  OAuthIdentity: { fate: "other" },
  UserSession: { fate: "other" },
  RecoveryCode: { fate: "other" },
  Passkey: { fate: "other" },
  PasskeyChallenge: { fate: "other" },
  AuthProvider: { fate: "other" },
  OrgSettings: { fate: "other" },
  System: { fate: "other" },
  SystemOwner: { fate: "other" },
  SystemOwnerGroup: { fate: "other" },
  FindingTemplate: { fate: "other" },
  ChecklistTemplate: { fate: "other" },
  Snippet: { fate: "other" },
  ComponentDefinition: { fate: "other" },
  FieldDefinition: { fate: "other" },
  Theme: { fate: "other" },
  ThemeVersion: { fate: "other" },
  Webhook: { fate: "other" },
  SynonymGroup: { fate: "other" },
  Demo: { fate: "other" },
  ServiceCheck: { fate: "other" },
  Backup: { fate: "other" },
  BackupPlan: { fate: "other" },
  Plugin: { fate: "other" },
  PluginVersion: { fate: "other" },
  PluginSchedule: { fate: "other" },
  PluginRepository: { fate: "other" },
  PluginCatalog: { fate: "other" },
  Counter: { fate: "other" },
  InventorySpace: { fate: "other" },
  InventoryAsset: { fate: "other" },
  InventorySource: { fate: "other" },
  InventoryRun: { fate: "other" },
  InventoryExternal: { fate: "other" },
  InventorySignal: { fate: "other" },
  InventorySignalEvent: { fate: "other" },
  InventoryFact: { fate: "other" },
  InventoryContact: { fate: "other" },
  InventoryService: { fate: "other" },
  InventoryEndpoint: { fate: "other" },
  InventoryRouteRevision: { fate: "other" },
  InventoryApi: { fate: "other" },
  InventoryApiVersion: { fate: "other" },
  InventoryObservation: { fate: "other" },
  InventoryRecord: { fate: "other" },
  InventoryRelation: { fate: "other" },
  InventoryDns: { fate: "other" },
  InventoryCertificate: { fate: "other" },
  InventoryCertificateUse: { fate: "other" },
  InventoryExposure: { fate: "other" },
  InventoryChange: { fate: "other" },
  InventoryMerge: { fate: "other" },
  InventoryNote: { fate: "other" },
  InventoryView: { fate: "other" },
  InventoryPolicy: { fate: "other" },
};

type Of<F extends Fate["fate"]> = Extract<Fate, { fate: F }> & { name: ModelName };
const all = Object.entries(TABLES).map(([name, fate]) => ({ name, ...fate })) as (Fate & { name: ModelName })[];
/** The tables whose rows are in the file, in the order in which they are filled. */
export const inFile = all.filter((t): t is Of<"file"> | Of<"cut"> => t.fate === "file" || t.fate === "cut");
export const deleted = all.filter((t): t is Of<"deleted"> => t.fate === "deleted");
