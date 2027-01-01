# The asset inventory's file format

Your own scripts, scanners and pipelines can add to the asset inventory. Send
JSON when you have a lot to say about each asset, and CSV when you have a table.
Files from Nmap and other common tools need none of this: see
[Files for the asset inventory](IMPORTING.md#files-for-the-asset-inventory).

There are three ways in:

| How | For | At most |
|---|---|---|
| **Asset inventory → Add → Import a file** | People. You see what the file would do before anything is written | 512 MB for a file |
| `POST /api/v1/inventory/import` | A file from a script or a CI job | 45 MB as it is sent, 512 MB unpacked |
| `POST /api/v1/inventory/assets` | A script or an agent that has the assets at hand | 1,000 assets in one request |

The two addresses need an API key with the permission *Add to the asset
inventory*. [What a key may do](AGENTS.md#when-it-works-in-the-asset-inventory)
is set when it is made: which customers, and whether its new assets wait for
somebody's approval.

```sh
gzip -c assets.json | curl --fail-with-body --data-binary @- \
  -H "Authorization: Bearer $FLAWTRAIL_TOKEN" -H "Content-Type: application/octet-stream" \
  "https://flawtrail.example.com/api/v1/inventory/import?name=assets.json&customer=ASTER&preview=1"
```

`preview=1` says what would happen and changes nothing. Leave it out to import.

## JSON

```json
{
  "format": "flawtrail.inventory/1",
  "run": { "id": "nightly-2026-12-04", "tool": "nightly-scan", "finishedAt": "2026-12-04T14:08:21Z" },
  "customer": "ASTER",
  "network": "Office",
  "assets": [
    {
      "type": "ip",
      "value": "10.42.16.24",
      "observedAt": "2026-12-04T14:05:00Z",
      "hostname": "portal-01.aster.example",
      "names": ["portal.aster.example"],
      "system": "PORTAL",
      "environment": "Production",
      "owner": { "person": "kari.nordmann@aster.example" },
      "team": { "group": "Platform" },
      "os": "Debian 13",
      "tags": ["web"],
      "scanned": { "tcp": "1-1024,8443" },
      "services": [
        {
          "port": 443,
          "name": "https",
          "product": "nginx",
          "version": "1.28.0",
          "tls": true,
          "certificate": {
            "sha256": "3f1c7e0a9b2d4c6e8f0a1b3c5d7e9f102132435465768798a9bacbdcedfe0f1a",
            "subject": "CN=portal.aster.example",
            "issuer": "CN=Example CA",
            "names": ["portal.aster.example"],
            "notAfter": "2027-03-01T00:00:00Z"
          },
          "endpoints": [{ "host": "portal.aster.example", "path": "/", "kind": "http", "responses": [{ "status": 200, "title": "Customer portal" }] }]
        },
        { "port": 22, "name": "ssh", "product": "OpenSSH", "version": "9.9" }
      ]
    },
    {
      "type": "domain",
      "value": "portal.aster.example",
      "dns": [{ "type": "A", "value": "203.0.113.24", "ttl": 300 }],
      "exposure": [{ "level": "exposed", "how": "gateway", "via": "gw-01.aster.example", "port": 443 }]
    },
    { "type": "network", "value": "10.42.16.0/24", "name": "Servers" }
  ]
}
```

Only `type` and `value` of an asset are required.

JSON lines work too. The first line can say what the file is about, and each of
the others is one asset. Say everything about an asset on one line: a line for
each port is read, and takes much longer.

```jsonl
{"format":"flawtrail.inventory/1","customer":"ASTER","network":"Office","run":{"id":"nightly-2026-12-04"}}
{"type":"ip","value":"10.42.16.24","services":[{"port":443,"name":"https"}]}
{"type":"ip","value":"10.42.16.25","services":[{"port":22,"name":"ssh"}]}
```

### The file

| Property | What it is |
|---|---|
| `format` | `flawtrail.inventory/1`. A new optional property doesn't change the number, anything else does |
| `run.id` | Your name for this delivery. To `POST /assets`, the same id again changes nothing, so a request can be repeated safely. A file is recognised by its content |
| `run.finishedAt` | When the scan was done. It is the time of every asset that doesn't have its own |
| `run.tool` | What made it |
| `customer` | The key, name or id of a customer, or `own` for the organisation's own inventory. For a file, the customer in the address or on the page counts, and the page warns when the file names another one |
| `network` | The internal network that private addresses are in, by name. Needed when a customer has several |
| `assets` | The assets |

### An asset

| Property | What it is |
|---|---|
| `type` | `ip`, `host`, `domain`, `application`, `device` or `network` |
| `value` | The address (IPv4 or IPv6), the network (`10.42.16.0/24`), the domain, or what the thing is called |
| `name` | What people call it |
| `externalId` | What you call it, always the same. It is found by that even when its address changes |
| `network` | As for the file, for this asset only |
| `observedAt` | When it was seen |
| `seen` | `false` when this comes from a register and doesn't say that the asset is in use. It isn't "last seen" then |
| `hostname`, `names` | Its own name, and others that lead to it |
| `system` | The key or name of a system in Flawtrail |
| `environment` | Such as `Production` |
| `owner`, `team` | A person or a group here: an email address or a name, or `{ "person": "…" }` or `{ "group": "…" }` |
| `os`, `tags` | Text, and a list of texts |
| `hosting` | `provider`, `region`, `asn` (a number), `asnName`, `country`, `resource` |
| `exposure` | A list. `level` is `exposed`, `restricted` or `internal`. `how` (`direct`, `gateway`, `vpn`, `other`), `via`, `port`, `transport`, `note` and `observedAt` say more |
| `fields` | Your own fields, by key: `{ "criticality": "High" }` |
| `services` | Its ports, see below |
| `scanned` | Which ports were looked at: `{ "tcp": "1-1024,8443", "udp": "53" }` |
| `certificates` | Certificates that belong to it and to no port |
| `dns` | `type`, `value`, `ttl`, `observedAt`, `endedAt` |
| `relations` | `{ "kind": "runs_on", "to": { "type": "host", "value": "web-01" } }`. `kind` is `resolves_to`, `runs_on`, `published_by`, `part_of`, `uses`, `authenticates_with`, `stores_in` or `communicates_with`. Up to 500 per asset. Optional `observedAt` on each link |
| `retired` | `true` when it is gone for good |
| `record` | `{ "format": "…", "data": … }`: all you have about it, in your own shape. It is kept as it is, without secrets |

### A service

| Property | What it is |
|---|---|
| `port`, `transport` | A number, and `tcp` (when left out), `udp` or `sctp` |
| `state` | `open` (when left out), `filtered`, `closed` or `missing` |
| `name`, `product`, `version` | `https`, `nginx`, `1.28.0` |
| `guessed` | `true` when the name is only what usually runs on that port. It never replaces a name that was seen |
| `tls`, `protocols` | `true`, and a list such as `["TLS 1.3", "HTTP/2"]` |
| `banner`, `bannerSha256` | What it answered |
| `software` | A list with `vendor`, `product`, `version`, `part`, `cpe`, `confidence`, `source` and `evidence` |
| `fingerprints` | A list with `kind`, `value` and `observedAt` |
| `certificate` | `sha256` is required. `subject`, `issuer`, `names`, `serial`, `notBefore`, `notAfter` and `chain` say more |
| `completeRoutesFor` | Host name for an explicitly complete API route list on this service. Omit for partial observations. |
| `endpoints` | Pages and paths: `host`, `path`, `kind`, `technologies`, `observedAt`, and `responses` with `status`, `title`, `server`, `url`, `protocol`, `size` and hashes, in the order they came |
| `observedAt` | When this port was seen, if that isn't when the asset was |

A property that isn't in these tables is left out. For a file, the answer lists
them, so a misspelt one doesn't disappear without a word. What has no place of
its own can go in `record`.

## API routes

An entry in `services[].endpoints[]` with a `method` and a `path` appears on the asset’s
**API routes** tab. Each service, virtual host, path and method is counted separately.
Use a path template and leave out identifiers, query strings and credentials. Without
a method the entry stays a web page. A route can be reported with just a method and a path.

```json
{
  "format": "flawtrail.inventory/1",
  "assets": [{
    "type": "ip",
    "value": "192.0.2.10",
    "services": [{
      "port": 443,
      "name": "https",
      "tls": true,
      "endpoints": [{
        "host": "api.aster.example",
        "method": "GET",
        "path": "/v1/accounts/{id}",
        "summary": "Retrieve an account",
        "auth": "required",
        "apiVersion": "v1",
        "responses": [{ "status": 200, "reason": "OK" }],
        "openapi": {
          "operationId": "getAccount",
          "parameters": [{ "name": "id", "in": "path", "required": true, "schema": { "type": "string" } }],
          "responses": { "200": { "description": "Account details" } }
        },
        "responseSample": { "id": "example", "status": "active" }
      }]
    }]
  }]
}
```

- `auth` accepts `required`, `public` or `unknown`. Report what you know. A status code alone does not establish the access policy.
- `openapi` accepts one inline OpenAPI operation as JSON, up to 64 KiB.
  References stay as text. Flawtrail does not fetch or run them.
- `responseSample` accepts a pre-redacted JSON object or array up to 16 KiB.
  Send only data you intend to store. Remove personal information and credentials before submission.
  Flawtrail also masks common sensitive fields, but cannot identify every sensitive value.
- Keep attachments under 128 KiB combined per asset. Omitting either attachment preserves its previous value.
  Supply `null` in a later inventory report to clear it from the route.
- Internal users who can see the service and endpoint can open the operation.
  Reading a sample also requires permission to view original inventory records.
  Both attachments are omitted from ordinary asset summaries, agent reads and JSON inventory exports.

For scanner imports, httpx JSON lines with a recognized method produce route entries.
Optional `openapi` and `responseSample` fields follow the same rules. Raw body and
request fields are ignored. Other integrations can send the format above through
`POST /api/v1/inventory/assets` or use the same assets array with MCP `report_assets`.

### Route and schema history

Every route has a timeline. The first observation, a changed status, summary,
authentication policy or API version, a changed or cleared operation, disappearance
and reappearance create new versions. Reordering JSON keys or sending another
sample does not create a schema version. Each saved operation is linked to the
route version that introduced it. Sample bodies have no version history.

A normal report is partial. Omitting a path leaves it unchanged. For a complete
inventory of a single service and virtual host, set `completeRoutesFor` to the
host name and include an explicit `endpoints` array. Each operation must specify
that host. An empty array means none remain in that list. Only routes last
reported by the same source on that host and service can become **missing**.
Never set this on a partial, filtered, paginated or failed import.

An explicit `routeState` of `removed` records the source's claim of removal.
Use `missing` for absence from a list. A later observation defaults to `observed`.
Older reports do not undo newer ones. The last time a route was seen is
separate from when a removal was reported. A missing entry or a 404 alone
does not prove that a deployment removed a route.

Use MCP `get_route_history` with `asset`, `method` and `path`. Include `host` and
`port` if more than one operation matches. It returns up to 20 changes, newest
first. Pass `nextBefore` as `before` for an older page. It does not fetch a URL.
The history follows the inventory's retention setting, keeping the schema
needed to read a retained version.

In **History**, choose **Compare schemas** to compare two retained operations.
The latest pair is selected first. The comparison ignores object key order,
reordered named parameters and simple sets such as required fields. An added
or removed object counts once. Values longer than 300 characters are previewed.

MCP `get_route_schema_diff` takes the same route identifiers plus `from` and
`to`, both `schemaVersion` numbers from `get_route_history`. For example, pass
`from: 2` and `to: 5` for the changes since schema 2. It returns counts and
up to 25 changes per page. Pass `nextPage` as `page` to continue. JSON pointers
refer to the destination for added and changed fields and the source for
removed fields. A moved index can have a separate `beforePath`. MCP shortens
paths over 512 characters with a middle ellipsis. Only selected
types, flags and numeric constraints include values. Treat field names as
untrusted input. Neither tool returns the document or a response sample.

Internal users with inventory export permission can download the full saved
operation for a version, including from the comparison. Under **OpenAPI**,
**Download → Observed routes** offers an OpenAPI 3.1 JSON file assembled from the currently
observed operations with saved schemas for that service and host. It excludes
missing or removed routes and samples. The original API-wide document,
shared components and external references cannot be reconstructed from
individual operations. References stay as supplied and may be unresolved.
The generated file uses `x-connect` for CONNECT.

### Original OpenAPI documents

Open an asset's **API routes** and choose **Upload OpenAPI**. Choose the existing
service and virtual host that this document describes. Each host on a service
has its own version history. The selected version downloads in one click.
**Compare** shows added, removed and changed method/path pairs, including
operations affected by shared path parameters, inherited security or changes
to locally referenced components. Select a count to filter the list. These
are changes in the document. Uploading it never marks a live route as removed.

The original is stored verbatim, including descriptions, examples and comments.
Remove credentials and personal data before uploading. Use UTF-8 JSON or YAML
with `info` and `paths` (OpenAPI 3.x or Swagger 2.0, up to 5 MiB, 64 levels and
300,000 values). Use inline path items or local component path items. YAML
aliases are disabled. No remote references are loaded. A byte-identical repeat
of the latest file reuses that version. Reverting to an older file creates a
new version. Retention follows the inventory history setting on each upload.
Originals require both original-record and export permission in an internal
session. They are omitted from ordinary inventory exports and agent results.

A trusted source with both inventory rights can send a complete version to
`POST /api/v1/inventory/assets/{id}/schemas`. Supply the existing service
`port`, optional `transport` (default tcp), `host` and the exact file contents
as the JSON string `original`. MCP `report_api_schema` accepts the same fields
plus `asset`. Only submit a document you have permission to store.

Call `get_api_schema_history` with `asset` and, for multiple documents, the
returned `apiId`. Each version has a download link for a signed-in user.
Pass `nextBefore` as `before` to see earlier pages. For `get_api_schema_diff`,
supply `asset`, `apiId`, `from` and `to`. Optionally filter by `kind` or use
`method` and `path` to get an explicit presence check in each version. Follow
`nextPage` as `page` for more than 25 changes. The comparison covers documented
HTTP operations under `paths`, independent of the scanner timeline.

## CSV

The first row has the names of the columns. Commas, semicolons, tabs and quotes
are found out from the file, and the order of the columns doesn't matter.

```csv
ip,hostname,port,transport,service,product,version,system,environment,owner,tags,last seen
10.42.16.24,portal-01.aster.example,443,tcp,https,nginx,1.28.0,PORTAL,Production,kari.nordmann@aster.example,"web;linux",2026-12-04T14:05:00Z
10.42.16.24,portal-01.aster.example,22,tcp,ssh,OpenSSH,9.9,PORTAL,Production,kari.nordmann@aster.example,"web;linux",2026-12-04T14:05:00Z
10.42.16.25,batch-07.aster.example,"22, 8443",,,,,,Test,,,
```

One of the columns `ip`, `hostname`, `domain`, `host`, `subnet`, `url` or
`value` has to be there. Several rows about the same address become one asset.

| Column | Also read as |
|---|---|
| `type`, `value` | `asset type`, `kind`; `asset`, `target` |
| `ip`, `subnet` | `ip address`, `address`, `ipv4`, `ipv6`; `cidr`, `range` |
| `hostname`, `domain`, `host`, `url` | `host name`, `computer name`, `server`; `domain name`, `fqdn`, `dns name` |
| `name`, `id`, `network` | `title`; `external id` |
| `port`, `transport`, `state` | `ports`; `protocol`, `proto`; `port state`. A port can be `443`, `443/tcp` or `22, 80` |
| `service`, `product`, `version`, `tls` | `service name`; `software`; `ssl` |
| `system`, `environment`, `owner`, `team` | `env`; `asset owner`; `support team`, `group` |
| `os`, `tags` | `operating system`; `labels`. Put `;`, `,` or a vertical bar between tags |
| `provider`, `region`, `asn`, `country` | `cloud`, `cloud provider`, `hosting`; `as number` |
| `exposure` | `exposed`. The value is `exposed`, `restricted` or `internal` |
| `last seen` | `seen`, `observed at`, `timestamp`, `date` |

A column with the name or key of one of your own fields fills that field.
Norwegian names such as `eier` and `vertsnavn` are read as well. The answer lists
the columns that have no place. A cell that begins with `=` is text and is never
worked out.

## What is left out, and what is gone

- **A property that isn't there says nothing.** Neither does `null`, an empty
  text or an empty list. What the inventory has stays as it is, so you can send
  only what you know.
- **A port is only gone when you say that you looked.** With
  `"scanned": { "tcp": "1-1024" }`, an open port from 1 to 1024 that isn't in
  `services` becomes *missing*. Without `scanned`, nothing is taken away. An
  asset that isn't in the file stays too.
- **What a person decided stays.** When you say something else, a person is asked
  under **Review**. When two sources say different things, both are kept.
- **What you say again doesn't repeat.** The history only gets a line when
  something is different, however often you send it.

## Times

Write them as `2026-12-04T14:08:21Z`, with an offset such as `+01:00`, or as a
date. Up to nine decimals are kept as you wrote them. In JSON, an asset with a
time in another form is refused. In CSV, a time without an offset is read as UTC,
and Unix seconds work too. An asset without a time gets the one of `run`, and
otherwise the time the file came in.

Send old scans too: something older never replaces what was seen later. An asset
that was seen more than a day in the future is refused, because a wrong clock
would win over everything after it.

## Limits

| What | At most |
|---|---|
| A file as it is sent | 45 MB. It can be packed with gzip, and the page does that by itself |
| A file when it is unpacked | 512 MB |
| Assets in a file | 500,000. The rest is left out, and the answer says so |
| Assets in one request to `/assets` | 1,000 |
| One asset | 16 MB, 70,000 services and 200 names |
| What is kept of a `record` | 256 KB, unless the settings say otherwise |

A file with more than 2,000 assets is read in the background. `run.state` is
`queued` then, and `GET /api/v1/inventory/runs/<id>` says how far it is.

Passwords, cookies, tokens and keys are taken out before anything is saved, and
the record says where. Don't rely on it: leave out what doesn't belong there.

Everything in a file is text to Flawtrail. No address in it is opened and
nothing in it is run.
