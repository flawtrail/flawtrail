// The words of the asset inventory: what is kept about the technical side of a
// customer. An "asset" here is never an uploaded file, which is what Asset means
// in the database.

/** What has a row of its own in the inventory. */
export const ASSET_TYPES = ["ip", "host", "domain", "application", "device", "network"] as const;
export type AssetType = (typeof ASSET_TYPES)[number];
export const isAssetType = (v: unknown): v is AssetType => (ASSET_TYPES as readonly unknown[]).includes(v);
/** What a field can be for. Services and endpoints are parts of an asset. */
export const THING_TYPES = [...ASSET_TYPES, "service", "endpoint"] as const;
export type ThingType = (typeof THING_TYPES)[number];

/** From where it can be reached. Unknown is what it is until somebody or something says otherwise: nobody having looked is no proof. */
export const EXPOSURES = ["exposed", "restricted", "internal", "unknown"] as const;
export type Exposure = (typeof EXPOSURES)[number];
export const EXPOSED_HOW = ["direct", "gateway", "vpn", "other"] as const;

export const SOURCE_KINDS = ["manual", "agent", "import", "plugin", "finding", "engagement"] as const;
export type SourceKind = (typeof SOURCE_KINDS)[number];

/** How two assets belong together, read from the first to the second. */
export const RELATIONS = ["resolves_to", "runs_on", "published_by", "part_of", "uses", "authenticates_with", "stores_in", "communicates_with"] as const;
export type RelationKind = (typeof RELATIONS)[number];

export const TRANSPORTS = ["tcp", "udp", "sctp"] as const;
export type Transport = (typeof TRANSPORTS)[number];
/** Closed: a source looked, and it was. Missing: a scan of all ports doesn't have it any more. */
export const SERVICE_STATES = ["open", "filtered", "closed", "missing"] as const;
export type ServiceState = (typeof SERVICE_STATES)[number];

export const ASSET_STATES = ["active", "retired", "archived"] as const;
export type AssetState = (typeof ASSET_STATES)[number];

/** filled: there was nothing before. That isn't a change for somebody who asks what changed. */
export const CHANGES = ["created", "filled", "changed", "service", "name", "relation", "certificate", "exposure", "tag", "image", "note", "finding", "merged", "separated", "state"] as const;
export type ChangeKind = (typeof CHANGES)[number];
/** What people look for in a history. */
export const CHANGE_GROUPS = {
  fields: ["changed", "filled"], exposure: ["exposure"], ports: ["service"], names: ["name", "relation"], certificates: ["certificate"], tags: ["tag"], findings: ["finding"], notes: ["note", "image"], asset: ["created", "merged", "separated", "state"],
} as const satisfies Record<string, readonly ChangeKind[]>;
export type ChangeGroup = keyof typeof CHANGE_GROUPS;

export const PROPOSALS = ["new", "value", "service", "relation", "exposure", "merge", "retire"] as const;
export type ProposalKind = (typeof PROPOSALS)[number];
export const PROPOSAL_REASONS = ["not_trusted", "conflict", "ambiguous", "person_unknown", "incomplete", "retired", "unsupported"] as const;
export type ProposalReason = (typeof PROPOSAL_REASONS)[number];
export const PROPOSAL_STATES = ["open", "accepted", "kept", "corrected", "dismissed", "outdated"] as const;

/** Whose inventory it is when it isn't a customer's. */
export const OWN_INVENTORY = "own";
/** For keys and sources that reach every customer. */
export const ANY_INVENTORY = "*";
/** Whether a list of customers, as keys and sources have it, has this one. */
export const reaches = (of: readonly string[], customerId: string | null): boolean => of.includes(ANY_INVENTORY) || of.includes(customerId ?? OWN_INVENTORY);

/** The fields every asset has, that are columns of their own. The others are FieldDefinitions. */
export const FACTS = ["name", "hostname", "system", "environment", "provider", "region", "asn", "asnName", "country", "os"] as const;
export type FactKey = (typeof FACTS)[number];
/** The fields for people and groups that come with Flawtrail. */
export const OWNER_FIELD = "asset_owner";
export const TEAM_FIELD = "support_team";
export const ENVIRONMENT_FIELD = "environment";
/** What the source is called that people's own changes come from. The app shows its own words for it. */
export const BY_HAND = "Entered by hand";
