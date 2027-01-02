import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gzipSync } from "node:zlib";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { asIs, count, db, json, sql, storeAsset, there, verifyToken, type Row } from "@flawtrail/db";
import { IMPORT_JOB, addInventoryDefaults, contentHash, openRun, readCertificate, readUpload, runImportJob, sourceFor, takeIn, takeInFile, tidyScanFiles, type ImportJob, type Source } from "@flawtrail/db/inventory";
import type { AssetReport, SourceRules } from "@flawtrail/core/inventory";
import { runInventoryImport } from "../src/inventory-import";
import { testDatabase } from "./database";

// Files into the asset inventory, against a real PostgreSQL in a database of its own: from the bytes somebody chose to
// what became of them, at once and by the worker. And one host with everything that an exposure platform says about it.

await testDatabase("_inventory_import_test");
vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });

const trusted: Partial<SourceRules> = { customers: ["*"], creates: "auto", sees: "auto", exposure: "auto", tags: "auto", others: "auto" };

const CERTIFICATE = `MIICCTCCAa+gAwIBAgIUZggbfSbt2JNiV4LoyeOER7uI8N4wCgYIKoZIzj0EAwIwPzELMAkGA1UEBhMCTk8xETAPBgNVBAoMCEFzdGVyIEFTMR0wGwYDVQQDDBRwb3J0
YWwuYXN0ZXIuZXhhbXBsZTAeFw0yNjEyMzAxMDIzMThaFw0zNjEyMjcxMDIzMThaMD8xCzAJBgNVBAYTAk5PMREwDwYDVQQKDAhBc3RlciBBUzEdMBsGA1UEAwwUcG9y
dGFsLmFzdGVyLmV4YW1wbGUwWTATBgcqhkjOPQIBBggqhkjOPQMBBwNCAAS899bob6kko9rCHN/IJoLMLENaR09C7PBFbtS0XOkHA1Uh1kL6nPBauH2WoYzi5Y6WPdkj
p0Wc3Kl240tIj+Xoo4GIMIGFMB0GA1UdDgQWBBQJ+ya1qLEJRRlsZvCn3/Knb0eOnzAfBgNVHSMEGDAWgBQJ+ya1qLEJRRlsZvCn3/Knb0eOnzAPBgNVHRMBAf8EBTAD
AQH/MDIGA1UdEQQrMCmCFHBvcnRhbC5hc3Rlci5leGFtcGxlghFhcGkuYXN0ZXIuZXhhbXBsZTAKBggqhkjOPQQDAgNIADBFAiABn/XUlzOtevm8B9kChvjeGkU67U5h
WpbEURxjzaa4ywIhAP9Ey+VvQV2iAwlsLmaigG7cZz49YOOBqcV0+KqB6wTG`;

const nmap = (hosts: string, end = '<runstats><finished time="1782036000"/></runstats></nmaprun>') =>
  Buffer.from(`<?xml version="1.0"?>\n<!DOCTYPE nmaprun>\n<nmaprun scanner="nmap" start="1782032400" version="7.98"><scaninfo type="syn" protocol="tcp" numservices="4" services="22,80,443,8443"/>\n${hosts}${end}`);
const host = (ip: string, ports: string, name = "") =>
  `<host><status state="up" reason="syn-ack"/><address addr="${ip}" addrtype="ipv4"/>${name && `<hostnames><hostname name="${name}" type="PTR"/></hostnames>`}<ports>${ports}</ports></host>\n`;
const open = (port: number, service = "") => `<port protocol="tcp" portid="${port}"><state state="open" reason="syn-ack"/>${service}</port>`;
const many = (n: number) => nmap(Array.from({ length: n }, (_, i) => host(`10.42.${i >> 8}.${i & 255}`, open(443))).join(""));

describe.skipIf(!process.env.TEST_DATABASE_URL)("files into the asset inventory", () => {
  let aster: string;
  let me: string;
  let uploads: string;
  let source: Source;
  const asset = async (key: string) => there(await db.InventoryAsset.where({ customerId: aster, key }).first());
  const upload = async (data: Buffer) => (await storeAsset(data, { kind: "scan", originalName: "hosts.xml", userId: me })).id;
  /** As the web app puts a large file in the queue, and the worker takes it. */
  const queued = async (data: Buffer, more: Partial<ImportJob> = {}, preview = false) => {
    const fileId = await upload(data);
    const run = preview ? null : (await openRun(db, { source, customerId: aster, byId: me, externalId: `file:${await contentHash(data)}`, format: "nmap", fileName: "hosts.xml" }, 0, "queued")).run;
    const payload: ImportJob = { fileId, sourceId: source.id, customerId: aster, format: "nmap", fileName: "hosts.xml", ...(run && { runId: run.id }), ...more };
    return db.Job.create({ type: IMPORT_JOB, status: "running", attempts: 1, payload: json(payload), createdById: me });
  };
  const runOf = async (job: Row<"Job">) => there(await db.InventoryRun.first({ id: (job.payload as unknown as ImportJob).runId! }));

  beforeAll(async () => {
    process.env.SECRETS_KEY = "a-key-for-tests-only-of-more-than-32-characters";
    uploads = process.env.UPLOADS_DIR = await mkdtemp(join(tmpdir(), "inventory-uploads-"));
  });
  afterAll(() => rm(uploads, { recursive: true, force: true }));
  beforeEach(async () => {
    const tables = await db.rows(sql`SELECT quote_ident(tablename) AS t FROM pg_tables WHERE schemaname = 'public' AND tablename <> '_prisma_migrations'`, { t: "text" });
    await db.run(asIs(`TRUNCATE ${tables.map((r) => r.t).join(", ")}`));
    await addInventoryDefaults(db);
    aster = (await db.Customer.create({ key: "ASTER", name: "Aster AS" })).id;
    const role = await db.Role.create({ key: "tester", name: "Tester", permissions: ["inventory.view", "inventory.edit"] });
    me = (await db.User.create({ email: "ida@aster.example", name: "Ida Holm", roleId: role.id })).id;
    source = await sourceFor(db, "import", "import:nmap", "Nmap");
  });

  it("knows the same file again however it was packed, and unpacks no more than is allowed", async () => {
    const plain = many(3);
    expect(await contentHash(gzipSync(plain))).toBe(await contentHash(plain));
    expect((await readUpload(db, gzipSync(plain), {})).assets).toHaveLength(3);
    // Many small packages after each other are one file too.
    const part = gzipSync(Buffer.alloc(1024 * 1024));
    await expect(contentHash(Buffer.concat(Array.from({ length: 513 }, () => part)))).rejects.toMatchObject({ why: "tooLarge" });
    await expect(readUpload(db, gzipSync(plain).subarray(0, 100), {})).rejects.toMatchObject({ why: "broken" });
  });

  it("reads what a certificate says about itself", () => {
    expect(readCertificate(Buffer.from(CERTIFICATE, "base64"))).toMatchObject({
      subject: "CN=portal.aster.example, O=Aster AS, C=NO",
      issuer: "CN=portal.aster.example, O=Aster AS, C=NO",
      names: ["portal.aster.example", "api.aster.example"],
      serial: "66081B7D26EDD893625782E8C9E38447BB88F0DE",
      notBefore: "2026-12-30T10:23:18.000Z",
      notAfter: "2036-12-27T10:23:18.000Z",
      sha256: expect.stringMatching(/^[0-9a-f]{64}$/),
    });
    expect(readCertificate(Buffer.from("not a certificate"))).toBeNull();
  });

  it("says what a file would do without writing anything", async () => {
    await takeIn(db, { source, customerId: aster, assets: [{ type: "ip", value: "10.42.16.24", hostname: "portal-01", services: [{ port: 22, name: "ssh" }] }], observedAt: new Date("2026-05-01T10:00:00Z") });
    const read = await readUpload(db, nmap(host("10.42.16.25", open(443)) + host("10.42.16.24", open(443))), {});
    const before = [await count(db.InventoryAsset), await count(db.InventoryService), await count(db.InventoryRun), await count(db.InventoryChange)];
    const o = await takeInFile(db, read, { source, customerId: aster, byId: me });
    expect(o).toMatchObject({ counts: { created: 1, enriched: 1, unchanged: 0, review: 0, rejected: 0 }, total: 2, unread: 0, notes: [] });
    // In the order of the file, each with what it would change: port 22 was looked at, and isn't open any more.
    expect(o.rows.map((r) => [r.what, r.type, r.result, r.would!.services])).toEqual([
      ["10.42.16.25", "ip", "created", ["443/tcp"]],
      ["10.42.16.24", "ip", "enriched", ["22/tcp", "443/tcp"]],
    ]);
    expect(o.rows[1]!.would!.history).toMatchObject([
      { kind: "service", what: "443/tcp", before: null },
      { kind: "service", what: "22/tcp", before: { state: "open" }, after: { state: "missing" } },
    ]);
    expect([await count(db.InventoryAsset), await count(db.InventoryService), await count(db.InventoryRun), await count(db.InventoryChange)]).toEqual(before);
  });

  it("lets new assets wait when somebody asks for that, and never makes up a time in the future", async () => {
    const read = await readUpload(db, Buffer.from("10.42.16.30\n10.42.16.31\n"), { format: "list" });
    const o = await takeInFile(db, read, { source, customerId: aster, byId: me, review: true, seenAt: "2031-01-01T00:00:00Z" });
    expect(o.counts).toMatchObject({ created: 0, review: 2 });
    expect(o.rows[0]!.why.length).toBeGreaterThan(0);
    await takeInFile(db, read, { source, customerId: aster, byId: me, seenAt: "2031-01-01T00:00:00Z" }, { run: (await openRun(db, { source, customerId: aster, byId: me }, 2)).run });
    expect((await asset("10.42.16.30")).lastSeenAt!.getTime()).toBeLessThanOrEqual(Date.now());
  });

  it("does a large file in the worker, says how far it is, and deletes the file afterwards", async () => {
    const job = await queued(gzipSync(many(1200)));
    expect(await runOf(job)).toMatchObject({ state: "queued" });
    const o = await runImportJob(db, job);
    expect(o).toMatchObject({ counts: { created: 1200, rejected: 0 }, total: 1200 });
    expect(o.rows).toHaveLength(200);
    expect(await runOf(job)).toMatchObject({ state: "done", total: 1200, done: 1200, error: "" });
    expect(await count(db.InventoryAsset.where({ customerId: aster }))).toBe(1200);
    expect(await count(db.Asset)).toBe(0);
    // Its worker died right after the last part, and another one takes the job.
    expect(await runImportJob(db, job)).toMatchObject({ counts: { created: 1200 }, total: 1200 });
  });

  it("asks the web app whether a program's key still works, before it reads what that sent", async () => {
    const asked: { url: string; token: string }[] = [];
    const says = (status: number, body: object) =>
      vi.stubGlobal("fetch", async (url: string, o: { headers: { authorization: string } }) => {
        asked.push({ url, token: o.headers.authorization.replace("Bearer ", "") });
        return new Response(JSON.stringify(body), { status });
      });
    try {
      const job = await queued(many(3), { tokenId: "a-key", byId: null });
      // It can't say right now: the job is tried again, and nothing was read.
      says(503, {});
      await expect(runInventoryImport(db, "http://web", job)).rejects.toThrow("503");
      expect(await count(db.InventoryAsset)).toBe(0);
      says(200, { ok: true });
      expect(await runInventoryImport(db, "http://web", job)).toMatchObject({ counts: { created: 3 } });
      expect(asked.map((a) => a.url)).toEqual(Array(2).fill(`http://web/api/inventory/import/${job.id}/key`));
      expect(verifyToken(asked[0]!.token)).toBe(`inventory-import:${job.id}`);

      const other = await queued(many(4), { tokenId: "a-key" });
      says(200, { ok: false });
      expect(await runInventoryImport(db, "http://web", other)).toMatchObject({ total: 0, problem: { text: expect.stringContaining("may no longer add") } });
      expect(await runOf(other)).toMatchObject({ state: "failed" });
      expect([await count(db.InventoryAsset), await count(db.Asset)]).toEqual([3, 0]);
      // Without anybody to ask it is a no.
      expect(await runImportJob(db, await queued(many(5), { tokenId: "a-key" }))).toMatchObject({ total: 0 });
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("keeps the file after a preview, for when it is imported", async () => {
    const job = await queued(many(5), {}, true);
    expect(await runImportJob(db, job)).toMatchObject({ counts: { created: 5 }, total: 5 });
    expect([await count(db.InventoryAsset), await count(db.InventoryRun), await count(db.Asset)]).toEqual([0, 0, 1]);
  });

  it("says what is wrong with a file, once, and deletes it", async () => {
    const job = await queued(Buffer.from("<nope>nothing in here</nope>"));
    expect(await runImportJob(db, job)).toMatchObject({ problem: { file: "otherXml", values: { root: "nope" } }, total: 0 });
    expect(await runOf(job)).toMatchObject({ state: "failed", error: "The file can't be read." });
    expect(await count(db.Asset)).toBe(0);
    const gone = await queued(many(1));
    await db.Asset.where({ kind: "scan" }).deleteAndCount();
    expect(await runImportJob(db, gone)).toMatchObject({ problem: { text: "The file isn't there any more. Choose it again." } });
  });

  it("deletes the file too when it fails for good, but not before", async () => {
    const job = await queued(many(2));
    const real = db.InventoryRun.where;
    const broken = vi.spyOn(db.InventoryRun, "where").mockImplementation(((w: never) => { if (JSON.stringify(w)?.includes("running")) throw new Error("the database went away"); return real.call(db.InventoryRun, w); }) as never);
    try {
      vi.spyOn(db, "transaction").mockRejectedValueOnce(new Error("the database went away"));
      await expect(runImportJob(db, job)).rejects.toThrow("the database went away");
      expect(await count(db.Asset)).toBe(1);
      vi.spyOn(db, "transaction").mockRejectedValueOnce(new Error("the database went away"));
      await expect(runImportJob(db, { ...job, attempts: job.maxAttempts })).rejects.toThrow("the database went away");
    } finally {
      broken.mockRestore();
      vi.restoreAllMocks();
    }
    expect(await count(db.Asset)).toBe(0);
    expect(await runOf(job)).toMatchObject({ state: "failed" });
  });

  it("clears away files that nobody imported, but none that a job waits for", async () => {
    const [left, waits] = [await upload(many(1)), (await queued(many(2))).payload as unknown as ImportJob];
    await db.Job.where({ type: IMPORT_JOB }).updateFirst({ status: "queued" });
    await tidyScanFiles(db);
    expect(await count(db.Asset)).toBe(2);
    await tidyScanFiles(db, new Date(Date.now() + 25 * 3_600_000));
    expect((await db.Asset.select("id").all()).map((a) => a.id)).toEqual([waits.fileId]);
    expect(left).not.toBe(waits.fileId);
    // The worker stopped for good in the middle: the delivery says so.
    await db.Job.where({ type: IMPORT_JOB }).updateFirst({ status: "failed", finishedAt: new Date() });
    await tidyScanFiles(db, new Date(Date.now() + 25 * 3_600_000));
    expect([await count(db.Asset), (await db.InventoryRun.first())!.state]).toEqual([0, "failed"]);
  });

  it("never lets a guess from the port take the place of a name that was seen", async () => {
    const seen = { port: 8443, name: "https", product: "nginx" };
    await takeIn(db, { source, customerId: aster, assets: [{ type: "ip", value: "10.42.16.24", services: [seen] }], observedAt: new Date("2026-05-01T10:00:00Z") });
    const read = await readUpload(db, nmap(host("10.42.16.24", open(8443, '<service name="https-alt" method="table" conf="3"/>') + open(22, '<service name="ssh" method="table" conf="3"/>'))), {});
    await takeIn(db, { source, customerId: aster, assets: read.assets });
    expect(await db.InventoryService.orderBy((s) => s.port.asc()).select("port", "name", "product").all()).toEqual([{ port: 22, name: "ssh", product: "" }, { port: 8443, name: "https", product: "nginx" }]);
  });

  it("asks about the domain of a name once, and doesn't let the address wait for the answer", async () => {
    const read = await readUpload(db, nmap(host("10.42.16.40", open(443), "a.orbit.example") + host("10.42.16.41", open(443), "b.orbit.example")), {});
    const go = async () => takeInFile(db, read, { source, customerId: aster, byId: me }, { run: (await openRun(db, { source, customerId: aster, byId: me }, 2)).run });
    expect((await go()).counts).toMatchObject({ created: 2, review: 0 });
    const again = await go();
    expect(again.counts).toMatchObject({ unchanged: 2, review: 0 });
    expect(again.rows.map((r) => r.why)).toEqual([["Is orbit.example a domain of this customer?"], []]);
    expect(await count(db.InventoryProposal.where({ customerId: aster, what: "orbit.example", state: "open" }))).toBe(1);
  });

  it("doesn't ask whose a name is when the domain is further down in the file", async () => {
    const { counts, results } = await takeIn(db, { source, customerId: aster, assets: [{ type: "ip", value: "192.0.2.20", hostname: "www.kelpie.example" }, { type: "domain", value: "kelpie.example" }] });
    expect(counts).toMatchObject({ created: 2, review: 0 });
    expect(results.map((r) => r.what)).toEqual(["192.0.2.20", "kelpie.example"]);
    expect(await count(db.InventoryProposal.where({ what: "kelpie.example" }))).toBe(0);
    expect(await count(db.InventoryAsset.where({ key: "www.kelpie.example" }))).toBe(1);
  });

  it("takes a private AS number without losing the others in the file", async () => {
    const { counts } = await takeIn(db, { source, customerId: aster, assets: [{ type: "ip", value: "192.0.2.10", hosting: { provider: "Harbour Hosting", asn: 4_200_000_001 } }, { type: "ip", value: "192.0.2.11" }] });
    expect(counts).toMatchObject({ created: 2, rejected: 0 });
  });

  // ── One host with everything that is known about it ──

  const sha = (c: string) => c.repeat(64);
  const http = {
    uri: "http://192.0.2.44:8081/status",
    protocol: "HTTP/1.1",
    status_code: 200,
    status_reason: "OK",
    headers: { Server: { headers: ["lighthttpd"] }, "Set-Cookie": { headers: ["sid=9f2c7a41d0; HttpOnly", "lang=nb"] }, "X-Empty": { headers: [] } },
    html_tags: ["<title>Depot status</title>", '<meta name="robots" content="none">'],
    body_size: 0,
    body: "",
    html_title: "Depot status",
    body_hash_sha256: sha("7"),
    body_hash_sha1: "8".repeat(40),
    supported_versions: ["HTTP/1.1"],
  };
  const HOST = {
    ip: "192.0.2.44",
    services: [
      {
        ip: "192.0.2.44",
        port: 8081,
        transport_protocol: "tcp",
        scan_time: "2026-11-17T03:41:09.204817365Z",
        banner: "HTTP/1.1 200 OK\r\nServer: lighthttpd\r\nSet-Cookie: sid=9f2c7a41d0; HttpOnly\r\n",
        banner_hash_sha256: sha("5"),
        protocol: "HTTP",
        software: [
          {
            source: "observed",
            confidence: 0.5,
            evidence: [
              { data_path: "http.headers.server", found_value: "lighthttpd", negative: false, literal_match: "lighthttpd" },
              { data_path: "http.body", found_value: "Depot status", negative: false },
            ],
            part: "a",
            vendor: "lighthttpd",
            product: "lighthttpd",
            cpe: "cpe:2.3:a:lighthttpd:lighthttpd:*:*:*:*:*:*:*:*",
          },
        ],
        ja4tscan: { scan_time: "2026-11-16T22:05:51.000000417Z", fingerprint: "64240_2-1-3-1-1-4_1460_8" },
        endpoints: [{ ip: "192.0.2.44", port: 8081, transport_protocol: "tcp", scan_time: "2026-11-17T03:41:09.918273645Z", banner: "", banner_hash_sha256: sha("6"), hostname: "depot.aster.example", path: "/status", endpoint_type: "HTTP", http: [http, structuredClone(http)] }],
        // Nobody here knows these. They stay.
        x_confidence_interval: [0, 0.5, null],
        x_reviewed: false,
        x_note: null,
        x_label: "",
        x_hops: 0,
      },
    ],
    x_provider_flags: { stale: false, score: 0, reason: null, text: "" },
  };
  /** What a plugin that reads it hands over. */
  const read = (h: typeof HOST): AssetReport => ({
    type: "ip",
    value: h.ip,
    services: h.services.map((s) => ({
      port: s.port,
      transport: "tcp" as const,
      name: "http",
      banner: s.banner,
      bannerSha256: s.banner_hash_sha256,
      observedAt: s.scan_time,
      fingerprints: [{ kind: "JA4TScan", value: s.ja4tscan.fingerprint, observedAt: s.ja4tscan.scan_time }],
      software: s.software.map((x) => ({ vendor: x.vendor, product: x.product, part: x.part, cpe: x.cpe, source: x.source, confidence: String(x.confidence), evidence: x.evidence.map((e) => ({ path: e.data_path, value: e.found_value, negative: e.negative, ...("literal_match" in e && { match: e.literal_match }) })) })),
      endpoints: s.endpoints.map((e) => ({ host: e.hostname, path: e.path, kind: e.endpoint_type, observedAt: e.scan_time, responses: e.http.map((g) => ({ url: g.uri, protocol: g.protocol, status: g.status_code, reason: g.status_reason, title: g.html_title, size: g.body_size, sha256: g.body_hash_sha256, sha1: g.body_hash_sha1, versions: g.supported_versions })) })),
    })),
    record: { format: "exposure.host/1", data: h },
  });

  it("keeps a rich host as it is, without its secrets, and doesn't repeat itself", async () => {
    const platform = await sourceFor(db, "plugin", "plugin:exposure", "Exposure platform", trusted);
    const give = (assets: AssetReport[]) => takeIn(db, { source: platform, customerId: aster, assets, observedAt: new Date("2026-11-18T00:00:00Z") });
    expect((await give([read(HOST)])).counts).toMatchObject({ created: 1, rejected: 0 });

    // What the source wrote: the same order, the same number, and nothing, null, false, 0 and "" each as they were.
    const record = there(await db.InventoryRecord.first());
    const kept = JSON.parse(record.body) as typeof HOST;
    const expected = structuredClone(HOST);
    for (const g of expected.services[0]!.endpoints[0]!.http) g.headers["Set-Cookie"] = "[removed]" as never;
    expected.services[0]!.banner = "HTTP/1.1 200 OK\r\nServer: lighthttpd\r\nSet-Cookie: [removed]";
    expect(kept.services[0]!.banner.trimEnd()).toBe(expected.services[0]!.banner);
    expect({ ...kept, services: [{ ...kept.services[0]!, banner: "" }] }).toEqual({ ...expected, services: [{ ...expected.services[0]!, banner: "" }] });
    expect(Object.keys(kept.services[0]!)).toEqual(Object.keys(HOST.services[0]!));
    expect("literal_match" in kept.services[0]!.software[0]!.evidence[1]!).toBe(false);
    expect(record.body).not.toContain("9f2c7a41d0");
    expect(record.removed).toEqual(["services[0].banner", "services[0].endpoints[0].http[0].headers.Set-Cookie", "services[0].endpoints[0].http[1].headers.Set-Cookie"]);
    expect(record.cut).toEqual([]);

    // What the page shows of it.
    const service = there(await db.InventoryService.first());
    expect(service).toMatchObject({ port: 8081, name: "http", state: "open" });
    const endpoint = there(await db.InventoryEndpoint.first());
    expect(endpoint).toMatchObject({ host: "depot.aster.example", path: "/status", kind: "http" });
    const { responses } = endpoint.data as { responses: { size: number; status: number }[] };
    expect(responses).toHaveLength(2);
    expect(responses[0]).toEqual(responses[1]);
    expect(responses[0]).toMatchObject({ size: 0, status: 200 });
    const observation = there(await db.InventoryObservation.where({ serviceId: service.id }).first());
    expect(observation.exactAt).toBe("2026-11-17T03:41:09.204817365Z");
    expect(observation.recordId).toBe(record.id);
    const data = JSON.stringify(observation.data);
    // The fingerprint was taken at another time than the rest. That is in what the source wrote.
    expect(kept.services[0]!.ja4tscan).toEqual(HOST.services[0]!.ja4tscan);
    expect(data).not.toContain("9f2c7a41d0");
    const [software] = (observation.data as { software: { evidence: object[] }[] }).software;
    expect(software!.evidence).toEqual([
      { path: "http.headers.server", value: "lighthttpd", negative: false, match: "lighthttpd" },
      { path: "http.body", value: "Depot status", negative: false },
    ]);

    // Sent again it is the same: nothing new, and nothing in the history.
    const rows = async () => [await count(db.InventoryAsset), await count(db.InventoryService), await count(db.InventoryEndpoint), await count(db.InventoryObservation), await count(db.InventoryRecord), await count(db.InventoryChange), (await asset("192.0.2.44")).revision];
    const before = await rows();
    expect((await give([read(structuredClone(HOST))])).counts).toMatchObject({ created: 0, enriched: 0, unchanged: 1 });
    expect(await rows()).toEqual(before);
  });
});
