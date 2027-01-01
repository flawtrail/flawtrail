import { z } from "zod";
import { EXPOSED_HOW, RELATIONS, SERVICE_STATES, TRANSPORTS, ASSET_TYPES } from "./words";

// The one shape in which everything comes into the inventory: what somebody types, a
// scanner's file, an agent, a plugin. Documented for others in docs/INVENTORY-FORMAT.md,
// so what is here stays readable: a new field is optional, and anything else is a new version.

export const INVENTORY_FORMAT = "flawtrail.inventory/1";

export const INVENTORY_LIMITS = {
  /** Assets in one call. A file can have more: it is read in parts. */
  assets: 1000,
  fileAssets: 500_000,
  services: 70_000,
  names: 200,
  endpoints: 500,
  certificates: 200,
} as const;

const text = (max: number) => z.string().max(max);
const words = (max: number) => z.string().trim().max(max);
/** 2026-06-04T14:08:21.123456789Z. More digits than a clock here has are kept as they are, as text. */
export const instant = z.string().max(40).refine((s) => /^\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,9})?)?(?:Z|[+-]\d{2}:?\d{2}))?$/.test(s) && !Number.isNaN(Date.parse(shorter(s))), "Write a time like 2026-06-04T14:08:21Z");
/** Dates here count milliseconds. */
const shorter = (s: string) => s.replace(/(\.\d{3})\d+/, "$1");
export const instantOf = (s: string): Date => new Date(shorter(s));

export const softwareSchema = z.object({
  vendor: words(200).optional(),
  product: words(200).optional(),
  version: words(100).optional(),
  /** a (application) | o (operating system) | h (hardware), as CPE has it */
  part: words(20).optional(),
  cpe: words(300).optional(),
  confidence: words(40).optional(),
  source: words(100).optional(),
  evidence: z
    .array(z.object({ path: words(300).optional(), value: text(2000).nullable().optional(), negative: z.boolean().optional(), match: text(2000).nullable().optional() }))
    .max(50)
    .optional(),
});
export type SoftwareReport = z.infer<typeof softwareSchema>;

export const certificateSchema = z.object({
  sha256: z.string().transform((s) => s.replaceAll(":", "").toLowerCase()).pipe(z.string().regex(/^[0-9a-f]{64}$/, "A SHA-256 fingerprint has 64 hex digits")),
  subject: words(1000).optional(),
  issuer: words(1000).optional(),
  names: z.array(words(253)).max(500).optional(),
  serial: words(200).optional(),
  notBefore: instant.optional(),
  notAfter: instant.optional(),
  chain: z.array(words(100)).max(20).optional(),
});
export type CertificateReport = z.infer<typeof certificateSchema>;

export const responseSchema = z.object({
  url: text(2000).optional(),
  protocol: words(20).optional(),
  status: z.number().int().min(0).max(999).optional(),
  reason: words(200).optional(),
  title: text(500).nullable().optional(),
  server: words(300).optional(),
  size: z.number().int().min(0).optional(),
  sha256: words(64).optional(),
  sha1: words(40).optional(),
  versions: z.array(words(20)).max(20).optional(),
});

export const HTTP_METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS", "TRACE", "CONNECT"] as const;
export type HttpMethod = (typeof HTTP_METHODS)[number];

export const endpointSchema = z.object({
  /** Omit for existing website observations. Methods distinguish operations on one path. */
  method: z.string().trim().toUpperCase().pipe(z.enum(HTTP_METHODS)).optional(),
  routeState: z.enum(["observed", "removed", "missing"]).optional(),
  summary: words(180).optional(),
  apiVersion: words(40).optional(),
  auth: z.enum(["required", "public", "unknown"]).optional(),
  /** Optional inline OpenAPI operation and deliberately shared JSON example, never a raw response. */
  openapi: z.record(z.string(), z.unknown()).nullable().optional(),
  responseSample: z.union([z.record(z.string(), z.unknown()), z.array(z.unknown())]).nullable().optional(),
  host: words(253).optional(),
  path: text(1000).optional(),
  kind: words(40).optional(),
  observedAt: instant.optional(),
  /** In their order, also when one repeats another. */
  responses: z.array(responseSchema).max(50).optional(),
  technologies: z.array(words(200)).max(100).optional(),
});
export type EndpointReport = z.infer<typeof endpointSchema>;

export const serviceSchema = z.object({
  port: z.number().int().min(0).max(65535),
  transport: z.enum(TRANSPORTS).default("tcp"),
  state: z.enum(SERVICE_STATES).default("open"),
  /** https, ssh */
  name: words(100).optional(),
  /** The name is only what usually runs on this port: nobody asked the service. It never takes the place of a name that was seen. */
  guessed: z.boolean().optional(),
  product: words(200).optional(),
  version: words(100).optional(),
  tls: z.boolean().optional(),
  /** TLS 1.3, HTTP/2 */
  protocols: z.array(words(40)).max(40).optional(),
  banner: text(20_000).optional(),
  bannerSha256: words(64).optional(),
  fingerprints: z.array(z.object({ kind: words(40), value: words(500), observedAt: instant.optional() })).max(40).optional(),
  software: z.array(softwareSchema).max(100).optional(),
  certificate: certificateSchema.optional(),
  /** Explicitly complete for this one virtual host and service. Omitted for partial reports. */
  completeRoutesFor: words(253).optional(),
  endpoints: z.array(endpointSchema).max(INVENTORY_LIMITS.endpoints).optional(),
  observedAt: instant.optional(),
});
export type ServiceReport = z.infer<typeof serviceSchema>;

const target = z.object({ type: z.enum(ASSET_TYPES), value: words(300) });
/** A person or a group here: by email address, by name or by id. One that isn't found stays as a name somebody can match. */
export const whoSchema = z.union([words(200), z.object({ person: words(200).optional(), group: words(200).optional() })]);
const oneOf = z.object({ person: words(200).optional(), group: words(200).optional() });
const fieldValue = z.union([text(20_000), z.number(), z.boolean(), z.null(), z.array(z.union([text(2000), z.number(), oneOf])).max(100), oneOf]);

export const assetSchema = z.object({
  type: z.enum(ASSET_TYPES),
  /** 10.42.16.24, 10.42.0.0/16, portal.aster.example, or what the application is called. */
  value: words(300).min(1),
  name: words(300).optional(),
  /** What the source calls it, always the same. */
  externalId: words(300).optional(),
  /** The network it is in, where the same addresses are used in several. */
  network: words(120).optional(),
  observedAt: instant.optional(),
  /** false: it comes from a register, such as who an address belongs to, and doesn't say that it is in use. */
  seen: z.boolean().optional(),
  hostname: words(253).optional(),
  /** Other names it is known by, or that lead to it. */
  names: z.array(words(253)).max(INVENTORY_LIMITS.names).optional(),
  /** The key or the name of a system in Flawtrail. */
  system: words(200).nullable().optional(),
  environment: words(80).nullable().optional(),
  owner: whoSchema.nullable().optional(),
  team: whoSchema.nullable().optional(),
  os: words(200).optional(),
  tags: z.array(words(60).min(1)).max(50).optional(),
  hosting: z
    .object({ provider: words(200).optional(), region: words(100).optional(), asn: z.number().int().min(0).max(4_294_967_295).optional(), asnName: words(200).optional(), country: words(60).optional(), resource: words(500).optional() })
    .optional(),
  exposure: z
    .array(
      z.object({
        level: z.enum(["exposed", "restricted", "internal"]),
        how: z.enum(EXPOSED_HOW).optional(),
        /** The name or the gateway. */
        via: words(253).optional(),
        port: z.number().int().min(0).max(65535).optional(),
        transport: z.enum(TRANSPORTS).optional(),
        note: words(500).optional(),
        observedAt: instant.optional(),
      }),
    )
    .max(50)
    .optional(),
  fields: z.record(z.string().max(41), fieldValue).optional(),
  services: z.array(serviceSchema).max(INVENTORY_LIMITS.services).optional(),
  /** Which ports were looked at. Those among them that aren't in `services` are missing now, and only then. */
  scanned: z.object({ tcp: words(20_000).optional(), udp: words(20_000).optional() }).optional(),
  certificates: z.array(certificateSchema).max(INVENTORY_LIMITS.certificates).optional(),
  dns: z.array(z.object({ type: z.string().trim().toUpperCase().max(10), value: words(4000), ttl: z.number().int().min(0).max(2_147_483_647).optional(), observedAt: instant.optional(), endedAt: instant.optional() })).max(500).optional(),
  relations: z.array(z.object({ kind: z.enum(RELATIONS), to: target, observedAt: instant.optional() })).max(500).optional(),
  /** It isn't there any more, as far as the source knows. */
  retired: z.boolean().optional(),
  /** All that the source has about it, in its own shape. It is kept as it is, without what is secret. */
  record: z.object({ format: words(80).default(""), data: z.unknown() }).optional(),
});
export type AssetReport = z.input<typeof assetSchema>;
export type AssetRead = z.output<typeof assetSchema>;

/** The assets of a delivery: an ordinary array, or one that is packed (formats/packed.ts). */
export interface AssetList {
  readonly length: number;
  at(index: number): unknown;
}

/** What a call or a file says about itself. The assets are read one by one, so that one that is wrong doesn't stop the others. */
export const reportSchema = z.object({
  format: z.literal(INVENTORY_FORMAT, `This isn't ${INVENTORY_FORMAT}`).default(INVENTORY_FORMAT),
  run: z.object({ id: words(200).optional(), tool: words(80).optional(), finishedAt: instant.optional() }).default({}),
  /** Key, name or id of a customer; "own" for the organisation's. Left out: the only one it may be for. */
  customer: words(200).optional(),
  network: words(120).optional(),
  assets: z.array(z.unknown()),
});
export type InventoryReport = Omit<z.input<typeof reportSchema>, "assets"> & { assets: AssetReport[] };

export interface IntakeCounts {
  created: number;
  enriched: number;
  unchanged: number;
  review: number;
  rejected: number;
}
export const noCounts = (): IntakeCounts => ({ created: 0, enriched: 0, unchanged: 0, review: 0, rejected: 0 });
export interface IntakeResult {
  /** Which one in the report, from 0. */
  at: number;
  what: string;
  assetId?: string;
  result: keyof IntakeCounts;
  /** Why something waits or was left out, each in a sentence. */
  why: string[];
  /** It was wrong in itself, so what is said about it tells nothing about what is in the inventory. */
  unread?: true;
}

/** "1-1000,8080" as ranges. Null: it can't be read, so nothing is taken for missing. */
export function portRanges(raw: string): [number, number][] | null {
  const out: [number, number][] = [];
  for (const part of raw.split(",").map((p) => p.trim()).filter(Boolean)) {
    const [, a, b] = /^(\d{1,5})(?:-(\d{1,5}))?$/.exec(part) ?? [];
    if (!a) return null;
    out.push([Number(a), Number(b ?? a)]);
  }
  return out.length ? out : null;
}
