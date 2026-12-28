import { createHash, createHmac } from "node:crypto";
import { createServer } from "node:http";
import type { APIRequestContext } from "@playwright/test";
import { test, expect } from "@playwright/test";
import { apiAs } from "./helpers";
import { installBundled, installFile, pluginFile, remove, run } from "./plugin-helpers";

// What a plugin can and can't do through Flawtrail, tried by one that means
// harm: it gets the real host and the real API.

let admin: APIRequestContext, tester: APIRequestContext, owner: APIRequestContext;
let filesWere = false;

test.beforeAll(async ({ playwright }) => {
  const { baseURL } = test.info().project.use;
  [admin, tester, owner] = await Promise.all((["admin", "tester", "owner"] as const).map((who) => apiAs(playwright, baseURL!, who)));
  filesWere = (await (await admin.get("/api/plugins")).json()).policy.files;
  await admin.patch("/api/plugins/policy", { data: { files: true } });
});
test.afterAll(async () => {
  await admin.patch("/api/plugins/policy", { data: { files: filesWere } });
  await Promise.all([admin, tester, owner].map((c) => c.dispose()));
});

/** Tries every line and says what happened: "ok" or the error's code. */
const attempts = (lines: Record<string, string>) => `async () => {
  const out = {};
  ${Object.entries(lines).map(([k, code]) => `try { const v = await (${code}); out[${JSON.stringify(k)}] = { ok: v === undefined ? null : v }; } catch (e) { out[${JSON.stringify(k)}] = { code: e.code, message: e.message }; }`).join("\n  ")}
  return out;
}`;
const screen = { views: [{ id: "main", title: "Main", place: "sidebar" as const, audience: "everyone" as const }] };
const page = { main: { html: "<p>hi</p>", css: "", script: "" } };

test("only administrators can manage plugins", async () => {
  for (const api of [tester, owner]) {
    expect((await api.get("/api/plugins")).status()).toBe(403);
    expect((await api.post("/api/plugins", { data: {} })).status()).toBe(403);
    expect((await api.post("/api/plugins/inspect", { data: {} })).status()).toBe(403);
    expect((await api.patch("/api/plugins/policy", { data: { files: true } })).status()).toBe(403);
    expect((await api.get("/api/plugins/example/runs")).status()).toBe(403);
  }
});

test("a file is only installed when the organisation allows it, and only as approved", async () => {
  const file = pluginFile({ id: "e2e-approve", permissions: ["read:findings"], hosts: ["api.example.com"] }, "{}");
  const install = (approved: object) => admin.post("/api/plugins", { data: { choice: { source: "file", file }, approved } });
  await admin.patch("/api/plugins/policy", { data: { files: false } });
  expect((await install({ permissions: ["read:findings"], hosts: ["api.example.com"] })).status()).toBe(403);
  await admin.patch("/api/plugins/policy", { data: { files: true } });
  expect((await install({ permissions: [], hosts: ["api.example.com"] })).status()).toBe(409);
  expect((await install({ permissions: ["read:findings"], hosts: [] })).status()).toBe(409);
  expect((await admin.post("/api/plugins", { data: { choice: { source: "file", file: "{}" }, approved: { permissions: [], hosts: [] } } })).status()).toBe(400);
  const scripted = JSON.stringify({ ...JSON.parse(file), iconSvg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 1"><script>alert(1)</script></svg>' });
  const refused = await admin.post("/api/plugins/inspect", { data: { choice: { source: "file", file: scripted } } });
  expect([refused.status(), (await refused.json()).statusMessage]).toEqual([400, expect.stringMatching(/^icon\.svg can't be used\. It has <script>/)]);
  expect((await admin.get("/api/plugins/e2e-approve")).status()).toBe(404);
});

test("a plugin can't go beyond its permissions and hosts", async () => {
  const id = "e2e-limits";
  const file = pluginFile(
    { id, hosts: ["api.example.com"], settings: [{ key: "token", label: "Token", type: "secret" }], calls: ["tryAll"], ...screen },
    `{ calls: { tryAll: async (input, flawtrail) => (${attempts({
      engagements: "flawtrail.engagements.list()",
      people: "flawtrail.people.list()",
      away: "flawtrail.people.away()",
      changeAway: `flawtrail.people.syncAway([{ email: "x@example.com", away: [] }])`,
      scope: `flawtrail.engagements.syncScope("x", [])`,
      leaveScope: `flawtrail.engagements.leaveScope("x")`,
      systems: "flawtrail.systems.list()",
      findings: "flawtrail.findings.list()",
      report: `flawtrail.report.get("x")`,
      note: `flawtrail.notes.add("x", "y")`,
      triage: `flawtrail.triage.add("x", [])`,
      toInbox: `flawtrail.inbox.add([{ rule: "1", title: "x", severity: "low" }])`,
      inbox: "flawtrail.inbox.list()",
      templates: "flawtrail.templates.add([])",
      metadata: `flawtrail.fetch("http://169.254.169.254/latest/meta-data/")`,
      database: `flawtrail.fetch("http://localhost:5442/")`,
      itself: `flawtrail.fetch("http://localhost:3000/api/users")`,
      otherHost: `flawtrail.fetch("https://evil.example.com/")`,
      lookalike: `flawtrail.fetch("https://api.example.com.evil.example/")`,
      signedIn: `flawtrail.fetch("https://api.example.com@evil.example.com/")`,
      port: `flawtrail.fetch("https://api.example.com:8443/")`,
      settings: "flawtrail.settings",
      process: "typeof process + typeof require + typeof fetch + typeof globalThis.constructor.constructor('return this')().process",
    })})() } }`,
    page,
  );
  await installFile(admin, file);
  try {
    await admin.patch(`/api/plugins/${id}`, { data: { secrets: { token: "very-secret-token" } } });
    const { status, body } = await run(admin, id, { name: "tryAll" });
    expect(status, JSON.stringify(body)).toBe(200);
    const { settings, process, ...refused } = body.value;
    for (const [what, r] of Object.entries(refused as Record<string, { code?: string; ok?: unknown }>)) expect(r.code, `${what}: ${JSON.stringify(r)}`).toBe("forbidden");
    expect(settings.ok).toEqual({});
    expect(process.ok).toBe("undefinedundefinedundefinedundefined");
    expect(await (await admin.get(`/api/plugins/${id}`)).text()).not.toContain("very-secret");
  } finally {
    await remove(admin, id);
  }
});

test("a plugin shows people no more than they can open themselves", async () => {
  const id = "e2e-access";
  const everything = ["read:engagements", "read:findings", "read:drafts", "read:evidence", "read:report", "write:comments", "write:remediation", "write:notes"] as const;
  await installFile(
    admin,
    pluginFile(
      { id, permissions: [...everything], calls: ["list", "get", "write", "keep", "kept", "keepAt", "keptAt"], ...screen },
      `{ calls: {
        list: async (i, s) => { const out = []; let after; do { const p = await s.findings.list({ limit: 200, after }); out.push(...p.items.map((f) => ({ id: f.id, released: f.released, state: f.state, engagement: f.engagement.id }))); after = p.next; } while (after); return out; },
        keep: async ({ input }, s) => { for (const finding of input) await s.storage.set("seen", finding, { finding }); await s.storage.set("seen", "nobody's"); },
        kept: async (i, s) => (await s.storage.list("seen")).map((r) => r.value),
        keepAt: ({ input }, s) => s.storage.set("place", input, { engagement: input }),
        keptAt: async (i, s) => (await s.storage.list("place")).map((r) => r.value),
        get: async ({ input }, s) => { const { canEdit, canRemediate } = await s.findings.get(input); return { canEdit, canRemediate }; },
        write: async ({ input }, s) => (${attempts({ note: "s.notes.add(input.engagement, 'x')", ticket: "s.findings.update(input.finding, { ticket: 'X-1' })", comment: "s.comments.add(input.draft, 'x')", evidence: "s.evidence.list(input.draft)", report: "s.report.get(input.engagement)" })})(),
      } }`,
      page,
    ),
  );
  try {
    const all = (await run(admin, id, { name: "list" })).body.value as { id: string; released: boolean; state: string | null; engagement: string }[];
    const draft = all.find((f) => !f.released)!;
    expect(draft).toBeTruthy();
    expect((await run(admin, id, { name: "get", input: draft.id })).status).toBe(200);

    const seen = (await run(owner, id, { name: "list" })).body.value as typeof all;
    expect(seen.length).toBeGreaterThan(0);
    expect(seen.length).toBeLessThan(all.length);
    expect(seen.every((f) => f.released && f.state === null)).toBe(true);
    const refused = await run(owner, id, { name: "get", input: draft.id });
    expect(refused.status).toBe(422);
    expect(JSON.stringify(refused.body)).toContain("can't be reached");
    const own = await (await owner.get("/api/findings?limit=200")).json();
    expect(new Set(seen.map((f) => f.id))).toEqual(new Set(own.items.map((f: { id: string }) => f.id)));

    // What it stored with findings comes back for those they can open, and nothing that belongs to none.
    expect((await run(admin, id, { name: "keep", input: [draft.id, seen[0]!.id] })).status).toBe(200);
    expect((await run(owner, id, { name: "kept" })).body.value).toEqual([seen[0]!.id]);
    expect(new Set((await run(admin, id, { name: "kept" })).body.value)).toEqual(new Set([draft.id, seen[0]!.id]));

    // The same for what it stored with an engagement.
    expect((await run(admin, id, { name: "keepAt", input: draft.engagement })).status).toBe(200);
    expect((await run(admin, id, { name: "keptAt" })).body.value).toEqual([draft.engagement]);

    // A plugin that keeps something of its own about a finding asks who may change it.
    const may = async (api: APIRequestContext, finding: string) => (await run(api, id, { name: "get", input: finding })).body.value;
    expect(await may(admin, seen[0]!.id)).toEqual({ canEdit: true, canRemediate: true });
    expect(await may(owner, seen[0]!.id)).toEqual({ canEdit: false, canRemediate: true });

    const elsewhere = all.find((f) => f.released && !seen.some((s) => s.id === f.id))!;
    const writes = (await run(owner, id, { name: "write", input: { engagement: draft.engagement, finding: elsewhere.id, draft: draft.id } })).body.value;
    for (const [what, r] of Object.entries(writes as Record<string, { code?: string }>)) expect(r.code, what).toBe("not_found");

    // An engagement kept away from plugins is gone for all of them.
    await admin.patch(`/api/engagements/${draft.engagement}`, { data: { pluginsExcluded: true } });
    try {
      const without = (await run(admin, id, { name: "list" })).body.value as typeof all;
      expect(without.some((f) => f.engagement === draft.engagement)).toBe(false);
      expect((await run(admin, id, { name: "get", input: draft.id })).status).toBe(422);
      expect((await run(admin, id, { kind: "action", name: "x", findingId: draft.id })).status).toBe(404);
    } finally {
      await admin.patch(`/api/engagements/${draft.engagement}`, { data: { pluginsExcluded: false } });
    }
  } finally {
    await remove(admin, id);
  }
});

test("a plugin gets the people somebody may look up, and hears whether they may change an engagement", async ({ playwright, baseURL }) => {
  const id = "e2e-people";
  const consultant = await apiAs(playwright, baseURL!, "consultant");
  await installFile(admin, pluginFile({ id, permissions: ["read:people", "read:engagements"], calls: ["read"], ...screen }, `{ calls: { read: async (i, s) => ({ people: (await s.people.list({ limit: 200 })).items, engagements: (await s.engagements.list({ team: true, limit: 200 })).items.map((e) => ({ id: e.id, status: e.status, canManage: e.canManage, roles: e.team.filter((m) => m.id === s.person.id).map((m) => m.role) })) }) } }`, page));
  interface Read { people: { id: string; name: string; role: string; vendor: string | null; canTest: boolean; canPlan: boolean }[]; engagements: { id: string; status: string; canManage: boolean; roles: string[] }[] }
  const read = async (api: APIRequestContext) => (await run(api, id, { name: "read" })).body.value as Read;
  try {
    const all = await read(admin);
    expect(all.people.length).toBeGreaterThan(5);
    expect(JSON.stringify(all.people)).not.toContain("@");
    expect(all.people.find((p) => p.role === "Pentester")).toMatchObject({ canTest: true, canPlan: false, vendor: null });
    expect(all.people.find((p) => p.role === "System owner")).toMatchObject({ canTest: false, canPlan: false });
    expect(all.engagements.every((e) => e.canManage)).toBe(true);

    // A tester sees everyone, and changes what they lead, until it is closed.
    const theirs = await read(tester);
    expect(theirs.people).toHaveLength(all.people.length);
    for (const e of theirs.engagements) expect(e.canManage, `${e.status} ${e.roles.join()}`).toBe(e.roles.includes("lead") && !["closed", "cancelled"].includes(e.status));

    // Somebody from outside, and a system owner, learn about nobody else.
    for (const api of [consultant, owner]) {
      const { people } = await read(api);
      expect(people).toHaveLength(1);
    }
  } finally {
    await consultant.dispose();
    await remove(admin, id);
  }
});

test("without the permission for drafts, a plugin only sees released findings", async () => {
  const id = "e2e-released";
  await installFile(admin, pluginFile({ id, permissions: ["read:findings"], calls: ["list"], actions: [{ id: "go", label: "Go", places: ["finding"] }], ...screen }, `{ calls: { list: async (i, s) => (await s.findings.list({ limit: 200 })).items.map((f) => [f.released, f.state]) }, actions: { go: () => ({ message: "went" }) } }`, page));
  try {
    const seen = (await run(admin, id, { name: "list" })).body.value as [boolean, string | null][];
    expect(seen.length).toBeGreaterThan(0);
    expect(seen.every(([released, state]) => released && state === null)).toBe(true);
    const drafts = await (await admin.get("/api/findings?view=all&limit=200")).json();
    const draft = drafts.items.find((f: { releasedAt: string | null }) => !f.releasedAt);
    if (draft) expect((await run(admin, id, { kind: "action", name: "go", findingId: draft.id })).status).toBe(409);
  } finally {
    await remove(admin, id);
  }
});

test("runaway plugins are stopped and wrong answers refused", async () => {
  const id = "e2e-runaway";
  await installFile(
    admin,
    pluginFile(
      { id, calls: ["loop", "memory"], actions: [{ id: "script", label: "Script", places: ["palette"] }], ...screen },
      `{ calls: { loop: () => { for (;;) {} }, memory: () => { const a = []; for (;;) a.push(new Array(1e5).fill("x")); } }, actions: { script: () => ({ href: "javascript:alert(1)" }) } }`,
      page,
    ),
  );
  try {
    const [loop, memory, script] = await Promise.all([run(admin, id, { name: "loop" }), run(admin, id, { name: "memory" }), run(admin, id, { kind: "action", name: "script" })]);
    expect([loop, memory, script].map((r) => r.status), JSON.stringify([loop, memory, script])).toEqual([422, 422, 422]);
    const runs = await (await admin.get(`/api/plugins/${id}/runs`)).json();
    expect(runs.filter((r: { ok: boolean }) => !r.ok)).toHaveLength(3);
  } finally {
    await remove(admin, id);
  }
});

test("what a plugin fetches as bytes stays with Flawtrail", async () => {
  test.skip(!process.env.PLUGIN_ALLOWED_HOSTS?.includes("localhost:3066"), "The server has to be allowed to reach localhost:3066 (PLUGIN_ALLOWED_HOSTS).");
  const raw = Buffer.from(Array.from({ length: 300_000 }, (_, i) => i % 251));
  const sent: Buffer[] = [];
  const server = createServer((req, res) => {
    const got: Buffer[] = [];
    req.on("data", (d: Buffer) => got.push(d)).on("end", () => (sent.push(Buffer.concat(got)), res.end(req.method === "GET" ? raw : "ok")));
  });
  await new Promise<void>((r) => server.listen(3066, r));
  const id = "e2e-bytes";
  try {
    await installFile(
      admin,
      pluginFile(
        { id, hosts: ["{site}"], settings: [{ key: "site", label: "Site", type: "url" }], calls: ["go", "after"], ...screen },
        `{ calls: { go: async (_, s) => { const { bytes, text } = await s.fetch(s.settings.site + "/file", { as: "bytes" }); const part = await s.bytes.slice(bytes, 100_000, 200_000); await s.fetch(s.settings.site + "/back", { method: "POST", body: part }); return { bytes, text, start: await s.bytes.read(part, "hex", 0, 4) }; }, after: ({ input }, s) => s.bytes.read(input) } }`,
        page,
      ),
    );
    await admin.patch(`/api/plugins/${id}`, { data: { settings: { site: "http://localhost:3066" } } });
    const { value } = (await run(admin, id, { name: "go" })).body;
    expect(value).toMatchObject({ text: "", start: raw.subarray(100_000, 100_004).toString("hex"), bytes: { size: raw.length, sha256: createHash("sha256").update(raw).digest("hex") } });
    expect(sent[1]!.equals(raw.subarray(100_000, 200_000))).toBe(true);
    // Its name means nothing in the next run.
    expect((await run(admin, id, { name: "after", input: value.bytes })).status).toBe(422);
  } finally {
    await remove(admin, id);
    server.closeAllConnections();
    server.close();
  }
});

test("Flawtrail adds secrets itself, to their own host only", async () => {
  test.skip(!process.env.PLUGIN_ALLOWED_HOSTS?.includes("localhost:3066"), "The server has to be allowed to reach localhost:3066 (PLUGIN_ALLOWED_HOSTS).");
  const got: (string | undefined)[] = [];
  const echo = createServer((req, res) => {
    got.push(req.headers.authorization);
    res.end(`you sent ${req.headers.authorization}`);
  });
  await new Promise<void>((r) => echo.listen(3066, r));
  const id = "e2e-secret";
  try {
    await installFile(
      admin,
      pluginFile(
        { id, hosts: ["{site}", "{other}"], settings: [{ key: "site", label: "Site", type: "url" }, { key: "other", label: "Other", type: "url" }, { key: "token", label: "Token", type: "secret", hosts: ["{site}"] }, { key: "sign", label: "Signing secret", type: "secret", hosts: [] }], calls: ["go", "signs", "is"], ...screen },
        `{ calls: { go: async ({ input }, s) => (await s.fetch(input, { auth: { bearer: "token" } })).text, signs: (_, s) => s.secrets.has("sign"), is: ({ input }, s) => s.secrets.matches("sign", input) } }`,
        page,
      ),
    );
    const save = (data: object) => admin.patch(`/api/plugins/${id}`, { data });
    await save({ settings: { site: "http://localhost:3066", other: "http://127.0.0.1:3066" }, secrets: { token: "s3cret-value", sign: "another-value" } });
    expect((await run(admin, id, { name: "go", input: "http://localhost:3066/a" })).body.value).toBe("you sent Bearer [secret]");
    expect(got).toEqual(["Bearer s3cret-value"]);
    expect((await run(admin, id, { name: "is", input: "another-value" })).body.value).toBe(true);
    expect((await run(admin, id, { name: "is", input: "another-valu" })).body.value).toBe(false);
    // An allowed host, but not this secret's.
    expect((await run(admin, id, { name: "go", input: "http://127.0.0.1:3066/a" })).status).toBe(422);
    expect(got).toHaveLength(1);
    // Someone points the setting elsewhere: the secret doesn't follow.
    const moved = await (await save({ settings: { site: "http://127.0.0.1:3066" } })).json();
    expect(moved.cleared).toEqual(["Token"]);
    expect((await run(admin, id, { name: "go", input: "http://127.0.0.1:3066/a" })).status).toBe(422);
    expect(got).toHaveLength(1);
    // One that never goes anywhere stays.
    expect((await run(admin, id, { name: "signs" })).body.value).toBe(true);
  } finally {
    await remove(admin, id);
    echo.closeAllConnections();
    echo.close();
  }
});

test("the example plugin: import, export, checks and incoming webhooks", async () => {
  await remove(admin, "example");
  await installBundled(admin, "example");
  try {
    const engagements = (await (await admin.get("/api/engagements?status=all")).json()).items as { id: string; status: string }[];
    const active = engagements.find((e) => e.status === "active")!.id;

    const text = `#flawtrail-example\nhigh, app.example, Example ${Date.now()}\nnot a line`;
    const upload = () => admin.post(`/api/engagements/${active}/imports`, { multipart: { file: { name: "list.txt", mimeType: "text/plain", buffer: Buffer.from(text) } } });
    const first = await (await upload()).json();
    expect(first).toMatchObject({ tool: "example", created: 1, skipped: 1 });
    expect(await (await upload()).json()).toMatchObject({ created: 0, unchanged: 1 });

    // It only reads released findings, so the export needs an engagement that has some.
    const delivered = engagements.find((e) => e.status === "delivered")!.id;
    const exported = await admin.post(`/api/engagements/${delivered}/exports`, { data: { plugin: "example", exporter: "titles" } });
    expect(exported.headers()["content-disposition"]).toMatch(/^attachment; filename="[A-Z]+-.* titles\.txt"/);
    expect((await exported.text()).length).toBeGreaterThan(20);
    expect((await owner.post(`/api/engagements/${active}/exports`, { data: { plugin: "example", exporter: "titles" } })).status()).toBe(404);

    await admin.patch("/api/plugins/example", { data: { settings: { longest: 20 }, secrets: { hookSecret: "shared" } } });
    const checks = await (await admin.get(`/api/engagements/${delivered}/plugin-checks?at=delivery`)).json();
    expect(checks[0]?.messages[0]?.message ?? checks).toMatch(/more than 20 characters/);

    const { hooks } = await (await admin.get("/api/plugins/example")).json();
    const path = new URL(hooks[0].address).pathname;
    const body = "From another system";
    const signature = createHmac("sha256", "shared").update(body).digest("hex");
    const outside = await (await import("@playwright/test")).request.newContext({ baseURL: test.info().project.use.baseURL! });
    const send = (p: string, s: string) => outside.post(`${p}?engagement=${active}`, { data: body, headers: { "x-signature": s, "content-type": "text/plain" } });
    expect((await send(path.replace(/.$/, (c) => (c === "A" ? "B" : "A")), signature)).status()).toBe(404);
    expect((await send(path, "00")).status()).toBe(401);
    const added = await send(path, signature);
    expect(added.status()).toBe(201);
    expect(added.headers()["content-security-policy"]).toContain("sandbox");
    expect((await outside.get(path)).status()).toBe(405);
    // Somebody got hold of the address: with a new one, the old one is dead.
    expect((await owner.post("/api/plugins/example/address")).status()).toBe(403);
    expect((await admin.post("/api/plugins/example/address")).status()).toBe(200);
    expect((await send(path, signature)).status()).toBe(404);
    const renewed = new URL((await (await admin.get("/api/plugins/example")).json()).hooks[0].address).pathname;
    expect((await send(renewed, "00")).status()).toBe(401);
    await outside.dispose();
    const notes = await (await admin.get(`/api/engagements/${active}/notes`)).text();
    expect(notes).toContain(body);

    // Only the worker starts jobs.
    expect((await admin.post("/api/plugins/jobs/anything")).status()).toBe(401);
  } finally {
    await remove(admin, "example");
  }
});

test("what may happen once happens once, also when it is started five times together", async () => {
  const id = "e2e-once";
  await installFile(admin, pluginFile({ id, calls: ["once", "again"], ...screen }, `{ calls: { once: (i, s) => s.storage.add("done", { by: 1 }, { ttl: 60 }), again: async (i, s) => { await s.storage.delete("done"); return s.storage.add("done", 2); } } }`, page));
  try {
    const together = await Promise.all(Array.from({ length: 5 }, () => run(admin, id, { name: "once" })));
    expect(together.map((r) => r.body.value).sort()).toEqual([false, false, false, false, true]);
    expect((await run(admin, id, { name: "again" })).body.value).toBe(true);
  } finally {
    await remove(admin, id);
  }
});

test("a plugin's reports wait in the inbox, each of them once, and it can follow them to the finding", async () => {
  const id = "e2e-inbox";
  const stamp = Date.now();
  const title = (n: number) => `Report ${n} (e2e ${stamp})`;
  const report = (n: number, more: object = {}) => ({ rule: `${stamp}-${n}`, title: title(n), severity: "high", ...more });
  const everything = ["read:findings", "read:drafts", "read:engagements", "write:inbox", "write:triage"] as const;
  const install = (permissions: readonly string[]) =>
    installFile(
      admin,
      pluginFile(
        { id, version: `1.0.${permissions.length}`, permissions: [...permissions] as never, calls: ["add", "list", "triage", "store", "stored"], ...screen },
        `{ calls: {
          add: ({ input }, s) => s.inbox.add(input),
          list: async ({ input }, s) => (await s.inbox.list({ limit: 200, ...input })).items.filter((r) => r.rule.startsWith("${stamp}-")).map(({ id, ...r }) => r),
          triage: ({ input }, s) => s.triage.add(input.engagement, input.issues),
          store: ({ input }, s) => s.storage.set(input.key, input.value, { finding: input.finding }),
          stored: async ({ input }, s) => (await s.storage.list("report:", { finding: input })).map((r) => r.value).sort(),
        } }`,
        page,
      ),
    );
  const call = async (name: string, input?: unknown, as = admin) => {
    const r = await run(as, id, { name, input });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    return r.body.value;
  };
  await install(everything);
  const { id: engagement } = await (await admin.post("/api/engagements", { data: { title: `Inbox (e2e ${stamp})`, type: "web_app", systemIds: [] } })).json();
  const waiting = async () => ((await (await admin.get("/api/inbox")).json()).items as { id: string; title: string }[]).filter((i) => i.title.endsWith(`(e2e ${stamp})`));
  const idOf = async (n: number) => (await waiting()).find((i) => i.title === title(n))!.id;
  try {
    await admin.post(`/api/engagements/${engagement}/status`, { data: { status: "active" } });
    // Five runs bring the same one at once.
    const together = await Promise.all(Array.from({ length: 5 }, () => call("add", [report(1, { cvss: "CVSS:3.0/AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:H/A:N", cwe: "cwe-89", affected: ["shop.example"], description: "**Bold** <script>alert(1)</script>\n\n![x](https://evil.example/x.png)", hint: "Report 1 by alice\nhttps://bounty.example/1", evidence: [{ caption: "Request", request: "GET / HTTP/1.1" }] })])));
    expect(together.reduce((n, r) => n + r.added, 0)).toBe(1);
    expect(await call("add", [report(1, { title: "Another title" }), report(2), report(3)])).toEqual({ added: 2, known: 1, refused: [] });
    expect(await waiting()).toHaveLength(3);
    const shown = await (await admin.get(`/api/inbox/${await idOf(1)}`)).json();
    expect(shown).toMatchObject({ source: "plugin", reporter: { name: id }, severity: "high", cwe: "89", affected: ["shop.example"], hint: "Report 1 by alice\nhttps://bounty.example/1", evidence: [{ kind: "http", request: "GET / HTTP/1.1" }] });
    expect(JSON.stringify(shown.description)).toContain("<script>alert(1)</script>");
    expect(JSON.stringify(shown.description)).not.toMatch(/"type":"(image|figure|link)"/);
    const wrong = await run(admin, id, { name: "add", input: [report(4), report(5, { severity: "urgent" })] });
    expect(wrong.status).toBe(422);
    expect(await waiting(), "all of them or none").toHaveLength(3);

    // Whoever doesn't report findings can't have a plugin do it, and nobody learns about what they can't open.
    expect((await run(owner, id, { name: "add", input: [report(6)] })).status).toBe(422);
    expect(await call("list", {}, owner)).toEqual([]);
    expect(await call("list", {}, tester)).toEqual([]);

    // One is dismissed, one is accepted, and neither comes again.
    await admin.post(`/api/inbox/${await idOf(3)}/dismiss`, { data: { reason: "e2e" } });
    const accepted = await (await admin.post(`/api/inbox/${await idOf(1)}/accept`, { data: { engagementId: engagement } })).json();
    expect(await call("add", [report(1), report(3)])).toEqual({ added: 0, known: 2, refused: [] });
    expect(await call("list")).toEqual(expect.arrayContaining([{ rule: `${stamp}-1`, group: "", state: "accepted", finding: accepted.id }, { rule: `${stamp}-2`, group: "", state: "waiting", finding: null }, { rule: `${stamp}-3`, group: "", state: "dismissed", finding: null }]));
    expect(await call("list", { finding: accepted.id })).toMatchObject([{ rule: `${stamp}-1` }]);
    expect(await call("list", { finding: accepted.id }, owner)).toEqual([]);
    // It says where it is from, and triage knows it as well.
    expect(await (await admin.get(`/api/findings/${accepted.id}`)).json()).toMatchObject({ source: "import", sourceDetail: id, cvss: { vector: "CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:H/A:N", score: 9.1 }, cwe: "89" });
    expect(await call("triage", { engagement, issues: [report(1)] })).toMatchObject({ created: 0, findings: [accepted.id] });

    // Five runs at once in triage make one finding too. Merged, the one that stays has the reports of both.
    const triaged = await Promise.all(Array.from({ length: 5 }, () => call("triage", { engagement, issues: [report(7)] })));
    expect(triaged.reduce((n, r) => n + r.created, 0)).toBe(1);
    const [other] = triaged[0].findings as string[];
    expect(new Set(triaged.flatMap((r) => r.findings))).toEqual(new Set([other]));
    for (const [key, value, finding] of [["report:7", 7, other], ["report:same", "gone", other], ["report:same", "stays", accepted.id]]) await call("store", { key, value, finding });
    expect((await run(owner, id, { name: "stored", input: accepted.id })).status, "stored with a finding they can't open").toBe(422);
    const second = await (await admin.post(`/api/inbox/${await idOf(2)}/accept`, { data: { engagementId: engagement, into: other } })).json();
    expect(second.id).toBe(other);
    const merged = await admin.post(`/api/findings/${other}/merge`, { data: { into: accepted.id } });
    expect(merged.ok(), await merged.text()).toBe(true);
    expect(await call("stored", accepted.id)).toEqual([7, "stays"]);
    expect((await call("list", { finding: accepted.id })).map((r: { rule: string }) => r.rule).sort()).toEqual([`${stamp}-1`, `${stamp}-2`]);

    // Without the permission for drafts it knows that a report was accepted, and not where it is.
    await install(["read:findings", "write:inbox"]);
    expect((await call("list")).find((r: { rule: string }) => r.rule === `${stamp}-1`)).toEqual({ rule: `${stamp}-1`, group: "", state: "accepted", finding: null });
    expect(await call("list", { finding: accepted.id })).toEqual([]);

    // The audit log has each report under the plugin.
    const log = await (await admin.get("/api/activity?limit=200")).text();
    expect(log).toContain(title(1));
  } finally {
    for (const i of await waiting()) await admin.post(`/api/inbox/${i.id}/dismiss`, { data: { reason: "e2e" } });
    await admin.delete(`/api/engagements/${engagement}`);
    await remove(admin, id);
  }
});

test("a plugin makes an engagement and accepts findings only for whoever may do that themselves", async () => {
  const id = "e2e-accept";
  const stamp = Date.now();
  const title = `Kelpie Pay (e2e ${stamp})`;
  await installFile(
    admin,
    pluginFile(
      { id, permissions: ["read:engagements", "read:findings", "read:drafts", "write:engagements", "write:triage", "write:accept"], calls: ["make", "add", "accept", "seen"], ...screen },
      `{ calls: {
        make: async ({ input }, s) => { try { return await s.engagements.create(input); } catch (e) { return e.code; } },
        add: async ({ input }, s) => (await s.triage.add(input.engagement, input.issues)).findings,
        accept: async ({ input }, s) => { try { return await s.triage.accept(input); } catch (e) { return e.code; } },
        seen: async ({ input }, s) => (await s.engagements.list({ team: true, limit: 200 })).items.filter((e) => e.id === input).map((e) => [e.canManage, e.canWrite]),
      } }`,
      page,
    ),
  );
  const call = async (name: string, input: unknown, as = admin) => {
    const r = await run(as, id, { name, input });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    return r.body.value;
  };
  let engagement = "";
  try {
    const wanted = { title, type: "bug_bounty", status: "active" };
    for (const who of [owner, tester]) expect(await call("make", wanted, who)).toBe("forbidden");
    expect(await call("make", { ...wanted, type: "holiday" })).toBe("invalid");
    expect(await call("make", { ...wanted, leadId: "somebody" })).toBe("invalid");
    const made = await call("make", wanted);
    engagement = made.id;
    const mine = await (await admin.get(`/api/engagements/${engagement}`)).json();
    expect(mine).toMatchObject({ code: made.code, title, type: "bug_bounty", status: "active", team: [{ role: "lead" }] });
    expect(await call("seen", engagement)).toEqual([[true, true]]);

    const [first, second, third] = (await call("add", { engagement, issues: [1, 2, 3].map((n) => ({ rule: `${stamp}-${n}`, title: `Flaw ${n} (e2e ${stamp})`, severity: "low" })) })) as string[];
    // Seeing it isn't enough, and whoever doesn't see it doesn't learn that there is anything.
    expect(await call("accept", [first], tester)).toBe("forbidden");
    expect(await call("accept", [first], owner)).toEqual({ accepted: 0 });
    // Two at once accept each of them one time, and nobody shares a number.
    const both = await Promise.all([call("accept", [second, first, "nobody"]), call("accept", [first, second])]);
    expect(both.reduce((n, r) => n + r.accepted, 0)).toBe(2);
    const { items } = (await (await admin.get(`/api/findings?engagement=${engagement}`)).json()) as { items: { id: string; state: string; ref: string | null }[] };
    const at = (finding: string | undefined) => items.find((f) => f.id === finding)!;
    expect([at(first).state, at(second).state, at(third).state]).toEqual(["draft", "draft", "triage"]);
    expect(new Set([at(first).ref, at(second).ref])).toEqual(new Set(["F-01", "F-02"]));
    expect(await (await admin.get(`/api/findings/${first}`)).json()).toMatchObject({ assignee: { id: mine.team[0].id } });

    expect((await admin.post(`/api/engagements/${engagement}/status`, { data: { status: "cancelled" } })).ok()).toBe(true);
    expect(await call("accept", [third])).toBe("conflict");
  } finally {
    if (engagement) await admin.delete(`/api/engagements/${engagement}`);
    await remove(admin, id);
  }
});

test("a plugin adds files to its reports, wherever they are, and dismisses one for a person who triages", async () => {
  const id = "e2e-files";
  const stamp = Date.now();
  await installFile(
    admin,
    pluginFile(
      { id, permissions: ["read:findings", "read:drafts", "write:inbox"], calls: ["add", "attach", "dismiss"], ...screen },
      `{ calls: {
        add: async ({ input }, s) => s.inbox.add([1, 2].map((n) => ({ rule: input + n, title: "Files " + n + " (e2e " + input + ")", severity: "low", evidence: [{ caption: "First", text: "One\\u0000 \\ud800" }] }))),
        attach: async ({ input }, s) => s.inbox.attach({ rule: input }, [{ file: await s.bytes.join([await s.bytes.from("AAEC", "base64"), "three"]), name: "raw.bin", caption: "Sent later" }, { file: await s.bytes.join(Array(27).fill(await s.bytes.from("a".repeat(1_000_000)))), name: "large.bin" }, { text: "A note" }]),
        dismiss: ({ input }, s) => s.inbox.dismiss({ rule: input }, "Known"),
      } }`,
      page,
    ),
  );
  const call = (name: string, input: string, as = admin) => run(as, id, { name, input });
  const waiting = async () => ((await (await admin.get("/api/inbox")).json()).items as { id: string; title: string }[]).filter((i) => i.title.endsWith(`(e2e ${stamp})`));
  const { id: engagement } = await (await admin.post("/api/engagements", { data: { title: `Files (e2e ${stamp})`, type: "web_app", systemIds: [] } })).json();
  try {
    expect((await call("add", String(stamp))).body.value).toEqual({ added: 2, known: 0, refused: [] });
    const first = (await waiting()).find((i) => i.title.startsWith("Files 1"))!.id;
    // One that is too large stays outside, and the rest is kept.
    expect((await call("attach", `${stamp}1`)).body.value).toMatchObject({ to: "report", refused: [{ name: "large.bin", why: expect.stringMatching(/large|MB/) }] });
    expect((await (await admin.get(`/api/inbox/${first}`)).json()).evidence).toMatchObject([{ kind: "text", caption: "First" }, { kind: "file", caption: "Sent later" }, { kind: "text", caption: "" }]);
    const accepted = await (await admin.post(`/api/inbox/${first}/accept`, { data: { engagementId: engagement } })).json();
    expect((await call("attach", `${stamp}1`)).body.value).toMatchObject({ to: "finding" });
    const { evidence } = (await (await admin.get(`/api/findings/${accepted.id}`)).json()) as { evidence: { id: string; kind: string; caption: string }[] };
    expect(evidence.filter((e) => e.caption === "Sent later")).toHaveLength(2);
    // Plugins are turned off for the engagement, so it stays with the report and doesn't reach the finding.
    await admin.patch(`/api/engagements/${engagement}`, { data: { pluginsExcluded: true } });
    expect((await call("attach", `${stamp}1`)).body.value).toMatchObject({ to: "report" });
    expect((await (await admin.get(`/api/findings/${accepted.id}`)).json()).evidence).toHaveLength(evidence.length);
    expect((await call("attach", "unknown")).status).toBe(422);

    // Whoever can't triage can't have the plugin do it for them.
    expect((await call("dismiss", `${stamp}2`, owner)).status).toBe(422);
    expect(await waiting()).toHaveLength(1);
    expect((await call("dismiss", `${stamp}2`)).body.value).toEqual({ dismissed: true });
    expect((await call("dismiss", `${stamp}2`)).body.value).toEqual({ dismissed: false });
    expect(await waiting()).toHaveLength(0);
  } finally {
    for (const i of await waiting()) await admin.post(`/api/inbox/${i.id}/dismiss`, { data: { reason: "e2e" } });
    await admin.delete(`/api/engagements/${engagement}`);
    await remove(admin, id);
  }
});

test("Flawtrail keeps a plugin's keys, and administrators can save, replace and bring back a copy", async () => {
  const id = "e2e-keys";
  await installFile(
    admin,
    pluginFile(
      { id, settings: [{ key: "keys", label: "Keys", type: "keys" }], calls: ["seal", "unseal", "all"], ...screen },
      `{ calls: {
        seal: async ({ input }, s) => { const { encryption } = await s.keys.public("keys"); return s.bytes.read(await s.keys.encrypt(encryption, input), "base64"); },
        unseal: async ({ input }, s) => s.bytes.read((await s.keys.decrypt("keys", await s.bytes.from(input, "base64"))).content),
        all: async (_, s) => ({ settings: s.settings, keys: await s.keys.public("keys") }),
      } }`,
      page,
    ),
  );
  const keys = `/api/plugins/${id}/keys/keys`;
  const facts = async () => ((await (await admin.get(`/api/plugins/${id}`)).json()) as { keys: Record<string, { signing: string; older: number; copied: string; broken: boolean }> }).keys.keys!;
  const call = async (name: string, input: unknown = null) => (await run(admin, id, { name, input })).body.value;
  try {
    const before = await facts();
    expect(before).toMatchObject({ signing: expect.stringMatching(/^flawtrail1/), older: 0, copied: "", broken: false });
    const sent = await call("seal", "Only for them");
    expect(await call("unseal", sent)).toBe("Only for them");
    // Neither the plugin nor the settings page gets the private ones.
    const secret = /AGE-SECRET|FLAWTRAIL-SECRET/;
    expect(JSON.stringify(await call("all"))).not.toMatch(secret);
    expect(await (await admin.get(`/api/plugins/${id}`)).text()).not.toMatch(secret);

    for (const api of [tester, owner]) for (const [path, data] of [[`${keys}/copy`, {}], [keys, { file: null }]] as const) expect((await api.post(path, { data })).status()).toBe(403);
    expect((await admin.post(`/api/plugins/${id}/keys/other/copy`)).status()).toBe(404);

    const { name, file } = (await (await admin.post(`${keys}/copy`)).json()) as { name: string; file: string };
    expect([name, file]).toEqual([`${id}-keys.json`, expect.stringMatching(secret)]);
    expect((await facts()).copied).toBe(new Date().toISOString().slice(0, 10));

    // A new key: the old one still opens what was sent, and the copy doesn't have everything any more.
    const { encryption } = (await call("all")).keys;
    expect((await admin.post(keys, { data: { file: null } })).status()).toBe(200);
    expect((await call("all")).keys.encryption).not.toBe(encryption);
    expect(await facts()).toMatchObject({ signing: before.signing, older: 1, copied: "" });
    const later = await call("seal", "With the new one");

    expect((await admin.post(keys, { data: { file: "{}" } })).status()).toBe(400);
    expect((await admin.post(keys, { data: { file } })).status()).toBe(200);
    expect((await call("all")).keys.encryption).toBe(encryption);
    expect([await call("unseal", sent), await call("unseal", later)]).toEqual(["Only for them", "With the new one"]);

    // Several people at once: every key is kept.
    const { older } = await facts();
    expect((await Promise.all([1, 2, 3, 4].map(() => admin.post(keys, { data: { file: null } })))).map((r) => r.status())).toEqual([200, 200, 200, 200]);
    expect((await facts()).older).toBe(older + 4);
    expect(await call("unseal", sent)).toBe("Only for them");

    // A version without the setting: nobody can make the keys again, so they stay and can be saved.
    await installFile(admin, pluginFile({ id, version: "1.1.0", calls: ["all"], ...screen }, `{ calls: { all: (_, s) => s.keys.public("keys") } }`, page));
    expect(await facts()).toMatchObject({ signing: before.signing, older: older + 4, copied: "" });
    expect((await run(admin, id, { name: "all", input: null })).status).toBe(422);
    expect((await admin.post(keys, { data: { file: null } })).status()).toBe(404);
    expect((await (await admin.post(`${keys}/copy`)).json()).file).toMatch(secret);

    const log = await (await admin.get("/api/activity?limit=50")).text();
    expect(log).toContain("copied_plugin_keys");
    expect(log).toContain("changed_plugin_keys");
    expect(log).not.toMatch(secret);
  } finally {
    await remove(admin, id);
  }
});

test("a plugin's reports don't fill the inbox without end", async () => {
  const id = "e2e-inbox-full";
  const stamp = Date.now();
  await installFile(admin, pluginFile({ id, permissions: ["write:inbox"], calls: ["add"], ...screen }, `{ calls: { add: async ({ input }, s) => { try { return await s.inbox.add(Array.from({ length: input.count }, (_, i) => ({ rule: "${stamp}-" + (input.from + i), title: "Many (e2e ${stamp})", severity: "info" }))); } catch (e) { return e.code; } } } }`, page));
  const add = async (from: number, count: number) => (await run(admin, id, { name: "add", input: { from, count } })).body.value;
  try {
    expect(await add(0, 100)).toEqual({ added: 100, known: 0, refused: [] });
    expect(await add(100, 99)).toEqual({ added: 99, known: 0, refused: [] });
    expect(await add(199, 2)).toBe("limit");
    expect(await add(199, 1)).toEqual({ added: 1, known: 0, refused: [] });
    expect(await add(0, 100), "these are there").toEqual({ added: 0, known: 100, refused: [] });
  } finally {
    for (let left = 1; left; ) {
      const { items } = (await (await admin.get("/api/inbox")).json()) as { items: { id: string; title: string }[] };
      const mine = items.filter((i) => i.title === `Many (e2e ${stamp})`);
      left = mine.length;
      await Promise.all(mine.map((i) => admin.post(`/api/inbox/${i.id}/dismiss`, { data: { reason: "e2e" } })));
    }
    await remove(admin, id);
  }
});

test("a plugin hears about what happens, but not about what it did itself", async () => {
  const { services } = await (await admin.get("/api/status")).json();
  test.skip(services.find((s: { key: string }) => s.key === "worker").state !== "up", "Needs a running worker.");
  const id = "e2e-events";
  const [engagement] = (await (await admin.get("/api/engagements?status=all")).json()).items.filter((e: { status: string }) => e.status === "active") as { id: string; title: string }[];
  await installFile(
    admin,
    pluginFile({ id, permissions: ["read:engagements", "write:notes"], events: ["updated_engagement"], calls: ["seen"], ...screen }, `{ events: { updated_engagement: async (e, s) => { await s.storage.set(e.id, e); await s.notes.add(e.engagementId, "heard " + e.id); } }, calls: { seen: async () => null } }`, page),
  );
  try {
    const heard = async () => ((await (await admin.get(`/api/engagements/${engagement!.id}/notes`)).text()).match(/heard c[a-z0-9]+/g) ?? []).length;
    // Earlier runs of this test left theirs.
    const before = await heard();
    await admin.patch(`/api/engagements/${engagement!.id}`, { data: { title: engagement!.title } });
    await expect.poll(async () => (await heard()) - before, { timeout: 20_000 }).toBe(1);
    // The run is written down just after the plugin has finished.
    const runs = async () => (await admin.get(`/api/plugins/${id}/runs`)).json();
    await expect.poll(async () => (await runs()).length).toBe(1);
    expect((await runs())[0]).toMatchObject({ kind: "event", name: "updated_engagement", ok: true, person: null });
  } finally {
    await remove(admin, id);
  }
});

test("a screen's page is closed off, also when someone opens it by itself", async () => {
  const id = "e2e-screen";
  await installFile(admin, pluginFile({ id, ...screen }, "{}", { main: { html: "<p>hi</p>", css: "", script: "document.title = 'x</script><script>alert(1)'" } }));
  try {
    const r = await owner.get(`/api/plugins/${id}/views/main`);
    const policy = r.headers()["content-security-policy"]!;
    for (const part of ["sandbox allow-scripts", "default-src 'none'", "connect-src 'none'", "frame-ancestors 'self'"]) expect(policy).toContain(part);
    expect(policy).not.toContain("allow-same-origin");
    expect(await r.text()).not.toContain("</script><script>alert");
    await admin.patch(`/api/plugins/${id}`, { data: { enabled: false } });
    expect((await owner.get(`/api/plugins/${id}/views/main`)).status()).toBe(404);
  } finally {
    await remove(admin, id);
  }
});

test("a plugin's report components are read-only, follow its version and leave with it", async () => {
  const id = "e2e-stamp";
  const component = (word: string) => ({ name: `${id}-box`, label: "Box", description: "", icon: "box", inline: false, template: `<div>${word}</div>`, css: "", args: [] });
  await installFile(admin, pluginFile({ id, components: [component("first")] }, "{}"));
  const library = async () => (await (await admin.get("/api/components")).json()) as { id: string; name: string; template: string }[];
  try {
    const mine = (await library()).find((c) => c.name === `${id}-box`)!;
    expect(mine.template).toContain("first");
    expect((await admin.put(`/api/components/${mine.id}`, { data: component("changed") })).status()).toBe(409);
    expect((await admin.delete(`/api/components/${mine.id}`)).status()).toBe(409);
    await installFile(admin, pluginFile({ id, version: "1.1.0", components: [component("second")] }, "{}"));
    expect((await library()).find((c) => c.name === `${id}-box`)!.template).toContain("second");
  } finally {
    await remove(admin, id);
  }
  // Nothing used it, so it went away with the plugin.
  expect((await library()).some((c) => c.name === `${id}-box`)).toBe(false);
});

test("what a plugin stores for reports is changed by the team only, and stays as it was delivered", async () => {
  const id = "e2e-marks";
  const install = (report: { key: string; label: string }[]) =>
    installFile(admin, pluginFile({ id, version: `1.0.${report.length}`, permissions: ["read:engagements", "read:findings", "read:drafts"], calls: ["keep", "read"], report, ...screen }, `{ calls: {
      keep: async ({ input: [method, ...args] }, s) => { try { return (await s.storage[method](...args)) ?? null; } catch (e) { return e.code; } },
      read: ({ input }, s) => s.storage.get("marks", input),
    } }`, page));
  const keep = async (api: APIRequestContext, ...input: unknown[]) => (await run(api, id, { name: "keep", input })).body.value;
  await install([{ key: "marks", label: "Marks" }]);
  const { items } = (await (await owner.get("/api/findings?limit=200")).json()) as { items: { id: string; engagement: { id: string; code: string } }[] };
  const { id: engagement } = await (await admin.post("/api/engagements", { data: { title: "Marks (e2e)", type: "web_app", systemIds: [] } })).json();
  try {
    // An owner opens the finding, and still can't write in the report.
    const theirs = { finding: items[0]!.id };
    for (const call of [["set", "marks", ["A"], theirs], ["add", "marks", ["A"], theirs], ["delete", "marks", theirs]]) expect(await keep(owner, ...call), String(call[0])).toMatch(/^(forbidden|conflict)$/);
    expect(await keep(owner, "set", "cache", ["A"], theirs)).toBeNull();
    expect(await keep(admin, "set", "marks", ["A"])).toBe("invalid");

    await admin.post(`/api/engagements/${engagement}/status`, { data: { status: "active" } });
    const { id: finding } = await (await admin.post(`/api/engagements/${engagement}/findings`, { data: { title: "Marked (e2e)" } })).json();
    expect(await keep(admin, "set", "marks", "x".repeat(16_400), { finding })).toBe("limit");
    expect(await keep(admin, "set", "marks", ["A"], { finding })).toBeNull();
    expect(await keep(admin, "set", "marks", ["A"], { finding })).toBeNull();
    expect(await keep(admin, "set", "marks", "Both", { engagement })).toBeNull();
    expect(await keep(admin, "set", "cache", "only ours", { finding })).toBeNull();
    const report = async () => (await (await admin.get(`/api/engagements/${engagement}/report?drafts=1`)).json()).data as { plugins?: object; findings: { id: string; plugins?: object }[] };
    const live = await report();
    expect(live.plugins).toEqual({ [id]: { marks: "Both" } });
    expect(live.findings.find((f) => f.id === finding)!.plugins).toEqual({ [id]: { marks: ["A"] } });

    // Once for what changed, and not again for the same.
    const { items: log } = (await (await admin.get(`/api/engagements/${engagement}/activity`)).json()) as { items: { action: string; metadata: Record<string, unknown> }[] };
    expect(log.filter((a) => a.action === "changed_plugin_report").map((a) => a.metadata)).toEqual([expect.objectContaining({ plugin: id, used: "Marks" }), expect.objectContaining({ plugin: id, used: "Marks", title: "Marked (e2e)" })]);

    // What was delivered keeps what it had.
    for (const to of ["in_review", "ready"]) expect((await admin.post(`/api/findings/${finding}/transition`, { data: { to } })).ok()).toBe(true);
    const { version } = await (await admin.post(`/api/engagements/${engagement}/deliver`, { data: { force: true } })).json();
    expect(await keep(admin, "set", "marks", ["A", "B"], { finding })).toBeNull();
    const delivered = async () => JSON.stringify((await (await admin.get(`/api/print/${engagement}?v=${version}`)).json()).data);
    expect(await delivered()).toContain(`"marks":["A"]`);

    // A version that no longer says so has nothing in reports, and an engagement kept away from plugins neither.
    await admin.patch(`/api/engagements/${engagement}`, { data: { pluginsExcluded: true } });
    expect((await report()).plugins).toBeUndefined();
    await admin.patch(`/api/engagements/${engagement}`, { data: { pluginsExcluded: false } });
    await install([]);
    expect((await report()).findings.find((f) => f.id === finding)!.plugins).toBeUndefined();
    await remove(admin, id);
    expect(await delivered()).toContain(`"marks":["A"]`);
  } finally {
    await remove(admin, id);
    // What was delivered can only be closed.
    await admin.post(`/api/engagements/${engagement}/status`, { data: { status: "closed" } });
  }
});
