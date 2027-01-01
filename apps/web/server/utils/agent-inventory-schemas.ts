import { ASSET_STATES, ASSET_TYPES, HTTP_METHODS, EXPORT_FORMATS, EXPOSED_HOW, EXPOSURES, INVENTORY_LIMITS, RELATIONS, SERVICE_STATES, TRANSPORTS, reportSchema } from "@flawtrail/core/inventory";
import { INVENTORY_FORMATS } from "@flawtrail/core/inventory/formats";
import { z } from "zod";
import { relationshipQuery, relationNote } from "./inventory/relationship-input";
import { observationQuery } from "./inventory/observation-input";
import { graphQuery } from "./inventory/graph-input";

// What programs send to and ask of the asset inventory, for /api/v1 and /api/mcp. What an asset looks like is in
// packages/core/src/inventory/report.ts: every one is read with that when it comes in. Here it is only described, and
// in so few words that it fits in a list of tools.

const customer = z.string().trim().min(1).max(200).optional().describe('Whose inventory: the name, key or id of a customer, or "own" for the organisation\'s own. Leave it out when you have access to only one.');
const port = /^\d{1,5}(?:\/(?:tcp|udp|sctp))?$/;
const words = (max: number, what: string) => z.string().trim().min(1).max(max).optional().describe(what);

export const agentAssetsQuery = z.object({
  customer,
  q: words(500, 'An IP address, the beginning of one, a network such as 10.42.16.0/24, or a part of a name. An address also finds the networks it is in. Filters can be written too, and all have to fit: port:443 software:nginx -tag:PCI seen:7d. There are port, service, software, os, hostname, exposure, tag, owner, environment, system, provider, region, country, asn, finding (open, critical, any), screenshot (any, none), source, state, seen, new, changed, expires, and the organisation\'s own fields by key. A comma is or, - in front is not, * is anything, none has no value, and "quotation marks" keep words together. software and os compare versions: software:nginx>=1.3.9<1.25.4. A question mark finds those where nobody can tell: software:nginx<1.25.4?'),
  kind: z.enum(["hosts", "networks", "domains", "applications"]).optional().describe("Only these. Hosts are IP addresses, hosts and devices."),
  network: words(120, "Only what is in the internal network with this name."),
  net: words(60, "Only what is in this range: 10.42.16.0/24."),
  domain: words(253, "Only this registered domain and the names under it. With kind=hosts: what those names lead to."),
  port: z.string().regex(port, "Write a port as 443 or 161/udp").optional().describe("Has this port open: 443, or 161/udp."),
  exposure: z.enum(EXPOSURES).optional().describe("From where it can be reached. exposed: from the internet. unknown: nobody has said."),
  owner: words(200, "Who answers for it: user:<id>, group:<id>, name:<text>, or none for those without anybody."),
  tag: words(500, "Has this tag. Several, separated by commas: all of them. A comma in a tag is written %2C."),
  environment: words(200, "Production, Staging, or none."),
  provider: words(80, "Who hosts it, such as aws, or none."),
  region: words(80, "Where it is hosted, such as eu-north-1."),
  system: words(64, "The id of the system it belongs to, or none."),
  state: z.enum([...ASSET_STATES, "any"]).default("active").describe("retired: a source says that it is gone. archived: a person put it away."),
  changed: z.coerce.number().int().min(1).max(3650).optional().describe("Changed in the last so many days."),
  stale: z.coerce.number().int().min(1).max(3650).optional().describe("Not seen for so many days."),
  sort: z.enum(["seen", "first", "address", "hostname", "exposure", "owner", "environment", "system", "provider", "region", "asn", "country", "os", "ports", "screenshot"]).default("seen").describe("seen: the one seen last comes first. ports: the one with the most open ports. screenshot: the one with the newest screenshot, and those without one last."),
  page: z.coerce.number().int().min(1).max(100_000).default(1).describe("Which page, from 1."),
  limit: z.coerce.number().int().min(1).max(200).default(50).describe("How many on a page, at most 200."),
});

export const agentExportQuery = agentAssetsQuery.omit({ sort: true, page: true, limit: true }).extend({
  format: z.enum(EXPORT_FORMATS).describe("csv: a row for each asset. services: a CSV with a row for each open port. json: flawtrail.inventory/1, which can be imported again. The others are lists for tools, with one on each line: addresses (Nmap and Masscan), ports (address:port, for httpx and Nuclei), web (https://...) and names (host names)."),
});

export const agentNetworksQuery = z.object({
  customer,
  network: words(120, "The name of an internal network. Needed with net when there are several."),
  net: words(60, "What is directly in this range: 10.42.0.0/16. Left out: the networks from the top."),
});

export const agentAssetQuery = z.object({
  asset: z.string().trim().min(1).max(300).describe("The id from search_assets, or what it is called: 10.42.16.24, 10.42.16.0/24 or portal.aster.example."),
  customer,
  network: words(120, "The name of the internal network it is in, when the same address is in several."),
});
export const agentAssetObservations = agentAssetQuery.extend(observationQuery.shape);
export const agentInventoryObservations = observationQuery.extend({ customer });
export const agentListRelationships = agentAssetQuery.extend(relationshipQuery.shape);
export const agentAddRelationship = z.object({
  from: agentAssetQuery.shape.asset, to: agentAssetQuery.shape.asset, customer, network: agentAssetQuery.shape.network,
  kind: z.enum(RELATIONS), note: relationNote,
});
export const agentEndRelationship = agentAssetQuery.extend({ relationshipId: z.string().min(1).max(100), version: z.string().min(1).max(40) });
export const agentGraphQuery = agentAssetQuery.extend(graphQuery.shape);
const apiId = z.string().min(1).max(64).describe("API id from get_api_schema_history.");
const revision = z.number().int().positive().max(2147483647);
export const apiUpload = z.object({
  port: z.number().int().min(0).max(65535).describe("Existing service port."),
  transport: z.enum(TRANSPORTS).default("tcp"),
  host: z.string().trim().min(1).max(253).regex(/^[a-zA-Z0-9.:-]+$/).toLowerCase().describe("Virtual host without scheme or port."),
  original: z.string().min(1).max(5 * 1024 * 1024).describe("Original UTF-8 OpenAPI JSON or YAML text. Stored verbatim. Do not include secrets or personal data."),
});
export const apiComparison = z.object({
  apiId, from: revision, to: revision, page: revision.default(1),
  kind: z.enum(["added", "removed", "changed"]).optional(),
  path: z.string().min(1).max(1000).optional().describe("Exact template. Include method as well to check presence in both versions."),
  method: z.enum(HTTP_METHODS).optional(),
});
export const agentApiHistory = agentAssetQuery.extend({ apiId: apiId.optional(), before: revision.optional() });
export const agentApiChanges = agentAssetQuery.extend(apiComparison.shape);
export const agentApiUpload = agentAssetQuery.extend(apiUpload.shape);

export const agentRouteQuery = agentAssetQuery.extend({
  method: z.enum(HTTP_METHODS).optional().describe("Include the method when multiple operations share this path."),
  path: z.string().min(1).max(1000).regex(/^\/(?!\/)[^?#\s]*$/).describe("The exact stored path or template, without query or fragment."),
  host: z.string().max(253).optional(),
  port: z.number().int().min(0).max(65535).optional(),
  transport: z.enum(["tcp", "udp"]).default("tcp"),
  before: z.number().int().positive().max(2147483647).optional().describe("Pass nextBefore from the previous page to see older changes."),
});

export const agentSchemaQuery = agentRouteQuery.omit({ before: true }).extend({
  from: z.number().int().positive().max(2147483647).describe("Earlier schemaVersion from get_route_history."),
  to: z.number().int().positive().max(2147483647).describe("Later schemaVersion from get_route_history."),
  page: z.number().int().positive().max(2147483647).default(1).describe("Use nextPage to read more changes."),
});

/** What is said about a scanner's file. */
export const agentFileQuery = z.object({
  customer,
  network: words(120, "The name of the internal network the scan was made in. Private addresses belong to it. Needed when there are several."),
  format: z.enum(INVENTORY_FORMATS).optional().describe("What the file is, when that isn't found out from what is in it. list: one address or name on each line."),
  scanned: words(2000, "Which TCP ports were looked at, when the file doesn't say: 1-1024,8080. A known port that was looked at and isn't in the file counts as closed."),
  seenAt: z.iso.datetime({ offset: true }).optional().describe("When the scan was made, when the file doesn't say, such as 2026-12-04T14:05:00Z."),
  preview: z.stringbool().default(false).describe("1: say what it would do, and change nothing."),
});
/** For a tool: the file itself is sent by a command. */
export const agentFileSchema = agentFileQuery.extend({ preview: z.boolean().default(false).describe("Say what it would do, and change nothing.") });

/** What is said about a screenshot. Where it was taken is only text: nothing goes there. */
export const agentPictureAbout = z.object({
  caption: z.string().trim().max(300).default("").describe("What one sees in it."),
  url: z.string().trim().max(2000).default("").describe("What was open."),
  service: z.string().trim().regex(port, "Write a service as 443 or 161/udp").nullish().describe("The port it belongs to: 443, or 161/udp."),
  serviceId: z.string().max(64).nullable().default(null).describe("Or the service by its id."),
  endpointId: z.string().max(64).nullable().default(null).describe("The page of a service, by its id."),
  capturedAt: z.iso.datetime({ offset: true }).nullable().default(null).describe("When it was taken, with its offset, such as 2026-12-04T14:05:00Z."),
});
/** For a tool, where the asset is named too. */
export const agentScreenshotSchema = agentAssetQuery.extend(agentPictureAbout.pick({ caption: true, url: true, service: true, capturedAt: true }).shape);

const at = "with its offset, such as 2026-12-04T14:05:00Z";
const who = z.union([z.string().max(200), z.object({ person: z.string().max(200).optional(), group: z.string().max(200).optional() })]).nullable().optional();
/** The parts that agents mostly have. The others in the format are taken too, and each asset is checked when it is read. */
const agentAsset = z.looseObject({
  type: z.enum(ASSET_TYPES).describe("What it is. host and device: when you know a name and no address."),
  value: z.string().min(1).max(300).describe("What makes it the same one: 10.42.16.24, 10.42.16.0/24, portal.aster.example, or what an application or device is called."),
  network: z.string().max(120).optional().describe("The name of the internal network it is in. Needed when the same private addresses are used in several."),
  observedAt: z.string().max(40).optional().describe(`When you saw it, ${at}. Left out: now. An older observation never undoes a newer one.`),
  hostname: z.string().max(253).optional(),
  names: z.array(z.string().max(253)).max(INVENTORY_LIMITS.names).optional().describe("Other names that lead to it."),
  services: z
    .array(
      z.looseObject({
        port: z.number().int().min(0).max(65535),
        transport: z.enum(TRANSPORTS).optional().describe("Left out: tcp."),
        state: z.enum(SERVICE_STATES).optional().describe("Left out: open."),
        name: z.string().max(100).optional().describe("https, ssh"),
        product: z.string().max(200).optional().describe("nginx"),
        version: z.string().max(100).optional(),
        tls: z.boolean().optional(),
        completeRoutesFor: z.string().min(1).max(253).optional().describe("Only for a complete list of operations on one host and port. An omitted route from this source is marked missing. Omit this field for partial reports."),
        endpoints: z.array(z.looseObject({
          host: z.string().max(253).optional(),
          path: z.string().max(1000).optional(),
          method: z.enum(HTTP_METHODS).optional(),
          routeState: z.enum(["observed", "removed", "missing"]).optional().describe("Defaults to observed. Specify removed only with explicit evidence. Missing means absent from an inventory, not proof of removal."),
          summary: z.string().max(180).optional(),
          apiVersion: z.string().max(40).optional(),
          auth: z.enum(["required", "public", "unknown"]).optional(),
          responses: z.array(z.looseObject({ status: z.number().int().optional() })).max(50).optional(),
          openapi: z.record(z.string(), z.unknown()).nullable().optional(),
          responseSample: z.union([z.record(z.string(), z.unknown()), z.array(z.unknown())]).nullable().optional(),
        })).max(INVENTORY_LIMITS.endpoints).optional().describe("Known web pages or API routes. Supply method and a path template for an operation. Optional inline OpenAPI operation and pre-redacted JSON sample. Never include personal data, headers or credentials."),
      }),
    )
    .max(INVENTORY_LIMITS.services)
    .optional()
    .describe("Ports you saw. Those you don't mention stay as they are."),
  scanned: z.object({ tcp: z.string().max(20_000).optional(), udp: z.string().max(20_000).optional() }).optional().describe('Which ports a scan looked at, such as {"tcp": "1-1024"}. Known ones among them that aren\'t in services are then marked as missing. Only after a complete scan of those.'),
  exposure: z
    .array(z.object({ level: z.enum(["exposed", "restricted", "internal"]), how: z.enum(EXPOSED_HOW).optional(), via: z.string().max(253).optional().describe("The name or gateway that leads to it."), port: z.number().int().min(0).max(65535).optional(), note: z.string().max(500).optional() }))
    .max(50)
    .optional()
    .describe("From where you could reach it yourself. exposed: from the internet."),
  dns: z.array(z.looseObject({ type: z.string().max(10).describe("A, AAAA, CNAME, MX, TXT"), value: z.string().max(4000) })).max(500).optional().describe("Records of a domain."),
  relations: z.array(z.object({ kind: z.enum(RELATIONS), to: z.object({ type: z.enum(ASSET_TYPES), value: z.string().max(300) }) })).max(500).optional().describe("How it belongs together with another asset, read from this one to that one."),
  system: z.string().max(200).nullable().optional().describe("The key or name of a system in Flawtrail."),
  environment: z.string().max(80).nullable().optional(),
  owner: who.describe("Who answers for it: an email address or a name."),
  team: who.describe("The team that looks after it."),
  os: z.string().max(200).optional(),
  tags: z.array(z.string().min(1).max(60)).max(50).optional(),
  fields: z.record(z.string().max(41), z.unknown()).optional().describe("The organisation's own fields, by their key."),
});

export const agentAssetsSchema = z.object({
  customer,
  network: z.string().trim().max(120).optional().describe("The internal network that all of them are in, unless one says otherwise."),
  runId: z.string().trim().min(1).max(200).optional().describe("Your own name for this delivery. Sent again with the same one, it is taken in only once."),
  preview: z.boolean().default(false).describe("Say what would happen, and change nothing."),
  assets: z.array(agentAsset).min(1).max(INVENTORY_LIMITS.assets).describe(`Up to ${INVENTORY_LIMITS.assets} at once.`),
});

const tooMany = `Send at most ${INVENTORY_LIMITS.assets} assets at once`;
/** The body of POST /api/v1/inventory/assets: a report as it is, whose assets are read one by one. */
export const agentInventoryReport = reportSchema.extend({ assets: z.array(z.unknown()).min(1, "assets: send at least one").max(INVENTORY_LIMITS.assets, tooMany) });
/** The same for whoever reads about it. */
export const agentInventoryReportShape = z.object({
  format: z.literal("flawtrail.inventory/1").optional().describe("The format, for when there is a newer one."),
  run: z
    .object({ id: z.string().max(200).optional().describe("Your own name for this delivery. Sent again with the same one, it is taken in only once."), tool: z.string().max(80).optional().describe("What found this, such as nmap."), finishedAt: z.string().max(40).optional().describe(`When it was seen, for assets that don't say it themselves, ${at}. Left out: now.`) })
    .optional(),
  customer,
  network: agentAssetsSchema.shape.network,
  assets: z.array(agentAsset).min(1).max(INVENTORY_LIMITS.assets),
});
