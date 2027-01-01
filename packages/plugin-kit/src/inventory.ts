// The asset inventory as plugins meet it. What an asset can say is written down
// in docs/INVENTORY-FORMAT.md; the types are the same thing for an editor.
// Flawtrail reads every asset again when it comes in.

/** What a plugin can look up elsewhere: only what everybody on the internet can reach anyway. */
export const INVENTORY_LOOKUPS = ["ip", "domain"] as const;
export type InventoryLookup = (typeof INVENTORY_LOOKUPS)[number];
/** What stands for the organisation's own inventory where a customer's id would. */
export const OWN = "own";
/** Assets in one report, and targets in one answer. */
export const MAX_INVENTORY = 1_000;

/** How far the plugin may go, as an administrator set it under Settings, Asset inventory. */
export interface InventorySource {
  /** paused and disconnected: look nothing up. Flawtrail gives no targets and takes no report then. */
  state: "active" | "paused" | "disconnected";
  /** How often it should look by itself. 0: only when somebody asks. */
  everyMinutes: number;
  /** Whose inventory it reaches; `id` is "own" for the organisation's. Nobody's until an administrator has said so. */
  customers: { id: string; name: string }[];
  /** How many more it reaches that whoever is asking can't open. Only for people who manage plugins, so that no number they read is too low. */
  hidden: number;
  /** The names of the source's own fields that somebody gave a place here, such as support_group. */
  fields: string[];
  /**
   * What the last turn that failed said. Empty after one that worked, and when somebody asked to try again: whoever waits
   * a while after trouble needn't any more then.
   */
  problem: string;
}
export interface InventoryTarget {
  id: string;
  type: InventoryLookup;
  /** The address or the name. */
  value: string;
  customer: string;
}

type Who = string | { person?: string; group?: string };
type Transport = "tcp" | "udp" | "sctp";
export interface InventorySoftware {
  vendor?: string;
  product?: string;
  version?: string;
  /** a (application), o (operating system) or h (hardware), as CPE has it. */
  part?: string;
  cpe?: string;
  confidence?: string;
  source?: string;
  evidence?: { path?: string; value?: string | null; negative?: boolean; match?: string | null }[];
}
export interface InventoryCertificate {
  sha256: string;
  subject?: string;
  issuer?: string;
  names?: string[];
  serial?: string;
  notBefore?: string;
  notAfter?: string;
  chain?: string[];
}
export interface InventoryEndpoint {
  routeState?: "observed" | "removed" | "missing";
  method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE" | "HEAD" | "OPTIONS" | "TRACE" | "CONNECT";
  summary?: string;
  apiVersion?: string;
  auth?: "required" | "public" | "unknown";
  /** Inline operation only. Do not send raw bodies, credentials or personal data. */
  openapi?: Record<string, unknown> | null;
  responseSample?: Record<string, unknown> | unknown[] | null;
  host?: string;
  path?: string;
  kind?: string;
  observedAt?: string;
  responses?: { url?: string; protocol?: string; status?: number; reason?: string; title?: string | null; server?: string; size?: number; sha256?: string; sha1?: string; versions?: string[] }[];
  technologies?: string[];
}
export interface InventoryService {
  port: number;
  transport?: Transport;
  state?: "open" | "filtered" | "closed" | "missing";
  /** https, ssh */
  name?: string;
  product?: string;
  version?: string;
  tls?: boolean;
  /** TLS 1.3, HTTP/2 */
  protocols?: string[];
  banner?: string;
  bannerSha256?: string;
  fingerprints?: { kind: string; value: string; observedAt?: string }[];
  software?: InventorySoftware[];
  certificate?: InventoryCertificate;
  completeRoutesFor?: string;
  endpoints?: InventoryEndpoint[];
  observedAt?: string;
}
export const INVENTORY_RELATIONS = ["resolves_to", "runs_on", "published_by", "part_of", "uses", "authenticates_with", "stores_in", "communicates_with"] as const;
export type InventoryRelationKind = (typeof INVENTORY_RELATIONS)[number];
export type InventoryReference = Pick<InventoryAsset, "type" | "value">;
export interface InventoryRelation {
  kind: InventoryRelationKind;
  to: InventoryReference;
  observedAt?: string;
}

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

/** An asset as a plugin reports it. Leave out what the source doesn't say: what isn't there is never taken for gone. */
export interface InventoryAsset {
  type: "ip" | "host" | "domain" | "application" | "device" | "network";
  value: string;
  name?: string;
  /** What the source calls it, always the same. */
  externalId?: string;
  /** The network it is in, for an address that other networks have too. */
  network?: string;
  /** When the source saw it, not when it was asked. */
  observedAt?: string;
  /** false: this comes from a register, such as who an address belongs to, and doesn't say that it is in use. */
  seen?: false;
  hostname?: string;
  names?: string[];
  system?: string | null;
  environment?: string | null;
  owner?: Who | null;
  team?: Who | null;
  os?: string;
  tags?: string[];
  hosting?: { provider?: string; region?: string; asn?: number; asnName?: string; country?: string; resource?: string };
  exposure?: { level: "exposed" | "restricted" | "internal"; how?: string; via?: string; port?: number; transport?: Transport; note?: string; observedAt?: string }[];
  fields?: Record<string, unknown>;
  services?: InventoryService[];
  /** Which ports were looked at. Those that aren't in `services` are missing now, and only then. */
  scanned?: { tcp?: string; udp?: string };
  certificates?: InventoryCertificate[];
  dns?: { type: string; value: string; ttl?: number; observedAt?: string; endedAt?: string }[];
  /** Directed links to other assets in this customer's inventory. */
  relations?: InventoryRelation[];
  /** It isn't there any more, as far as the source knows. */
  retired?: boolean;
  /** What the source has about it, in its own shape and with a name for that shape. */
  record?: { format: string; data: unknown };
}
export interface InventoryReported {
  /** This delivery came in before, so nothing was done. */
  again: boolean;
  created: number;
  enriched: number;
  unchanged: number;
  /** Waits for somebody to say yes. */
  review: number;
  rejected: number;
  /** What didn't simply go in, and why. The first 100. */
  problems: { what: string; why: string[] }[];
}
