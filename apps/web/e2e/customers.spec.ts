import { readdirSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import type { APIRequestContext } from "@playwright/test";
import { WIDGET_IDS } from "@flawtrail/core";
import { seedAdmin } from "./env";
import { expect, test } from "./fixtures";
import { apiAs, engagementIds } from "./helpers";
import { installFile, pluginFile, remove, run } from "./plugin-helpers";

// The walls between customers. Two of them, Alder and Zebra, each with a system,
// an engagement and findings. Whoever is let in to Alder only (somebody who works
// there, and colleagues who test for Alder) tries every address of the API with
// Zebra's ids, and nothing that comes back may say Zebra.

test.describe.configure({ mode: "serial" });
test.skip(({ isMobile }) => isMobile, "Signs in several people: once is enough");

const ZEBRA = /zebra/i;
const PIXEL = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
const stamp = Date.now().toString(36);
const doc = (text: string) => ({ type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text }] }] });

interface Side {
  customer: string;
  system: string;
  engagement: string;
  finding: string;
  draft: string;
  ids: Record<string, string>;
  /** A group of your own that looks after its system. */
  ours: string;
}
let admin: APIRequestContext;
let alder: Side;
let zebra: Side;
const people: Record<string, { id: string; email: string; api: APIRequestContext }> = {};
let own: Record<string, string>;

async function made<T = { id: string }>(res: Awaited<ReturnType<APIRequestContext["post"]>>): Promise<T> {
  expect(res.ok(), `${res.url()}: ${res.status()} ${await res.text()}`).toBe(true);
  return (await res.json()) as T;
}
const post = async <T = { id: string }>(url: string, data: object = {}, api = admin) => made<T>(await api.post(url, { data }));

async function side(name: string, key: string): Promise<Side> {
  const { id: customer } = await post("/api/customers", { name: `${name} ${stamp}`, key: `${key}${stamp.slice(-3)}`.toUpperCase(), notes: `${name} notes` });
  const { id: system } = await post("/api/systems", { key: `${key}S${stamp.slice(-3)}`.toUpperCase(), name: `${name} portal`, customerId: customer });
  const { id: engagement } = await post("/api/engagements", { title: `${name} test`, type: "web_app", customerId: customer, systemIds: [system] });
  const finding = async (title: string) => (await post(`/api/engagements/${engagement}/findings`, { title, severity: "high", systemId: system, description: doc(`${name} text`) })).id;
  const released = await finding(`${name} finding`);
  const picture = await made(await admin.post("/api/assets", { multipart: { kind: "evidence", file: { name: `${name}.png`, mimeType: "image/png", buffer: PIXEL } } }));
  const evidence = await post(`/api/findings/${released}/evidence`, { kind: "image", assetId: picture.id, caption: `${name} picture` });
  await post(`/api/findings/${released}/transition`, { to: "in_review" });
  await post(`/api/findings/${released}/transition`, { to: "ready" });
  await post(`/api/engagements/${engagement}/status`, { status: "active" });
  await post(`/api/engagements/${engagement}/deliver`, { force: true });
  const draft = await finding(`${name} draft`);
  const note = await post(`/api/engagements/${engagement}/notes`, { body: `${name} note` });
  const thread = await post(`/api/findings/${released}/threads`, { body: `${name} comment`, visibility: "shared" });
  const report = await post("/api/inbox", { title: `${name} report`, severity: "low", systemId: system });
  const group = await post("/api/groups", { name: `${name} group ${stamp}`, description: `${name} developers`, customerId: customer });
  const ours = await post("/api/groups", { name: `Ours ${name === "Zebra" ? "there" : "here"} ${stamp}` });
  const both = [group, ours].map((g) => ({ kind: "group", id: g.id }));
  await made(await admin.put(`/api/systems/${system}/owners`, { data: { owners: both.map((g) => ({ ...g, role: "owner" })) } }));
  await post(`/api/findings/${released}/remediation`, { fixers: { add: both } });
  // Alder's finding is worked on further down, and one that waits for a retest can't be.
  const retest = name === "Zebra" ? await post(`/api/findings/${released}/retests`, { note: `${name} is fixed` }) : { id: "none" };
  return { customer, system, engagement, finding: released, draft, ids: { assets: picture.id, evidence: evidence.id, retests: retest.id, notes: note.id, threads: thread.id, inbox: report.id, groups: group.id }, ours: ours.id };
}

async function person(playwright: Parameters<typeof apiAs>[0], baseURL: string, who: string, role: string, belongs: object) {
  const { roles } = (await (await admin.get("/api/users")).json()) as { roles: { id: string; key: string }[] };
  const email = `${who}-${stamp}@customers.example`;
  const { password } = seedAdmin();
  const { id } = await post("/api/users", { email, name: `${who} ${stamp}`, roleId: roles.find((r) => r.key === role)!.id, password, ...belongs });
  const api = await playwright.request.newContext({ baseURL, extraHTTPHeaders: { origin: baseURL } });
  await post("/api/auth/login", { email, password }, api);
  people[who] = { id, email, api };
}

test.beforeAll(async ({ playwright, baseURL }) => {
  admin = await apiAs(playwright, baseURL!, "admin");
  own = await engagementIds(admin);
  alder = await side("Alder", "ALD");
  zebra = await side("Zebra", "ZEB");
  await person(playwright, baseURL!, "contact", "customer", { customerId: alder.customer });
  await person(playwright, baseURL!, "stranger", "customer", { customerId: zebra.customer });
  // The other roles that somebody there can have: one that reads, and one for the systems they own.
  await person(playwright, baseURL!, "reader", "viewer", { customerId: alder.customer });
  await person(playwright, baseURL!, "owner", "system_owner", { customerId: alder.customer });
  await person(playwright, baseURL!, "tester", "pentester", { someCustomers: true, worksFor: [alder.customer] });
  await person(playwright, baseURL!, "lead", "security_lead", { someCustomers: true, worksFor: [alder.customer] });
  await person(playwright, baseURL!, "nobody", "security_lead", { someCustomers: true, worksFor: [] });
  // They are in the groups of your own as well, whatever customers they work for.
  for (const s of [alder, zebra]) await made(await admin.patch(`/api/groups/${s.ours}`, { data: { memberIds: ["tester", "lead", "nobody"].map((who) => people[who]!.id) } }));
});

test.afterAll(async () => {
  for (const s of [alder, zebra]) for (const id of [s?.ours, s?.ids.groups]) await admin.delete(`/api/groups/${id}`);
  for (const p of Object.values(people)) {
    await admin.patch(`/api/users/${p.id}`, { data: { isActive: false } });
    await p.api.dispose();
  }
  await admin.dispose();
});

const json = async <T>(api: APIRequestContext, url: string): Promise<T> => {
  const res = await api.get(url);
  expect(res.status(), `GET ${url}`).toBe(200);
  return (await res.json()) as T;
};

/** Every address of the API, with a customer's ids where it takes one. */
function addresses(method: "get" | "other", s: Side): { method: string; url: string }[] {
  const root = resolve("server/api");
  const ids: Record<string, string> = { customers: s.customer, systems: s.system, engagements: s.engagement, findings: s.finding, ...s.ids };
  return readdirSync(root, { recursive: true, withFileTypes: true })
    .filter((f) => f.isFile() && /\.(get|post|put|patch|delete)\.ts$/.test(f.name))
    .flatMap((f) => {
      const path = relative(root, join(f.parentPath, f.name)).replaceAll("\\", "/");
      const [, name, m] = /^(.*)\.(get|post|put|patch|delete)\.ts$/.exec(path)!;
      if ((m === "get") !== (method === "get")) return [];
      const parts = name!.split("/").filter((p) => p !== "index");
      const url = `/api/${parts.map((p, i) => (p === "[id]" ? (ids[parts[i - 1]!] ?? "none") : p.startsWith("[") ? "1" : p)).join("/")}`;
      return [{ method: m!, url }];
    });
}

test("nothing of another customer comes back, from any address", async () => {
  test.setTimeout(120_000);
  const gets = addresses("get", zebra);
  expect(gets.length).toBeGreaterThan(80);
  const look = async (who: string) => {
    const { api } = people[who]!;
    const more = ["/api/search?q=zebra", "/api/findings?scope=all&q=zebra", "/api/engagements?status=all", "/api/systems", "/api/people?q=zebra&groups=1", `/api/people?groups=1&customer=${zebra.customer}`, `/api/groups/${zebra.ours}`, "/api/inbox?state=all", `/api/findings?customer=${zebra.customer}`, `/api/engagements?customer=${zebra.customer}`, `/api/findings?engagement=${zebra.engagement}`, "/api/insights?range=all", "/api/insights/export", `/api/home?widgets=${WIDGET_IDS.join()}`, `/api/findings/${zebra.draft}`];
    for (const url of [...gets.map((g) => g.url).filter((u) => !/auth\/oauth|print\/|logout/.test(u)), ...more]) {
      const res = await api.get(url, { maxRedirects: 0 });
      const text = await res.text();
      expect(res.status(), `${who} GET ${url}: ${text.slice(0, 200)}`).toBeLessThan(500);
      if (res.ok()) expect(text, `${who} GET ${url}`).not.toMatch(ZEBRA);
    }
  };
  await Promise.all(["contact", "reader", "owner", "tester", "lead", "nobody"].map(look));
});

test("a group of your own lets nobody past the walls, and customers see only what works for them", async () => {
  const near = async (who: string, at = "") => (await json<{ groups: { name: string }[] }>(people[who]!.api, `/api/people?groups=1&q=${stamp}${at && `&customer=${at}`}`)).groups.map((g) => g.name).sort();
  // They choose who fixes things among their own. People who only read look nobody up.
  for (const who of ["contact", "owner"]) expect(await near(who), who).toEqual([`Alder group ${stamp}`]);
  expect((await people.reader!.api.get("/api/people?groups=1")).status()).toBe(403);
  // Colleagues who hand out work know every group of their own, and nobody else's.
  const ours = [`Ours here ${stamp}`, `Ours there ${stamp}`];
  expect(await near("lead", alder.customer)).toEqual([`Alder group ${stamp}`, ...ours]);
  for (const at of ["", zebra.customer]) expect(await near("lead", at)).toEqual(ours);
  for (const at of ["", alder.customer, zebra.customer]) expect(await near("nobody", at)).toEqual(ours);

  // All of them are in the group that owns Zebra's system and was asked to fix its finding.
  for (const who of ["tester", "lead", "nobody"]) {
    const { api, id } = people[who]!;
    expect(await admin.get(`/api/groups/${zebra.ours}`).then((r) => r.json()), who).toMatchObject({ members: expect.arrayContaining([expect.objectContaining({ id })]) });
    for (const url of [`/api/findings/${zebra.finding}`, `/api/systems/${zebra.system}`, `/api/engagements/${zebra.engagement}`]) expect((await api.get(url)).status(), `${who} ${url}`).toBe(404);
    expect((await json<{ systems: object[] }>(api, `/api/groups/${zebra.ours}`)).systems, who).toEqual([]);
  }
  for (const who of ["contact", "reader", "owner"]) expect((await people[who]!.api.get(`/api/groups/${zebra.ours}`)).status(), who).toBe(404);
  // The one that works on their system has a card, with those in it who are let in there.
  const card = await json<{ members: { id: string }[]; systems: { id: string }[] }>(people.contact!.api, `/api/groups/${alder.ours}`);
  expect(card.members.map((m) => m.id).sort()).toEqual([people.tester!.id, people.lead!.id].sort());
  expect(card.systems.map((s) => s.id)).toEqual([alder.system]);
});

test("nothing of another customer can be changed, or told from what doesn't exist", async () => {
  test.setTimeout(120_000);
  // Enough of everything that most handlers have nothing to say about the input.
  const data = { status: "active", to: "dismissed", body: "x", note: "x", name: "x", title: "x", reason: "x", until: "2030-01-01", result: "passed", members: [], owners: [], systemIds: [], items: [], ids: [], versionLabel: "9", engagementId: zebra.engagement, into: null };
  const about = [zebra.customer, zebra.system, zebra.engagement, zebra.finding, ...Object.values(zebra.ids)];
  const calls = addresses("other", zebra).filter((c) => about.some((id) => c.url.includes(id)));
  expect(calls.length).toBeGreaterThan(40);
  const tryAll = async (who: string) => {
    for (const { method, url } of calls) {
      const answer = async (to: string) => {
        const res = await people[who]!.api.fetch(to, { method: method.toUpperCase(), data });
        const { statusMessage } = (await res.json().catch(() => ({}))) as { statusMessage?: string };
        return { status: res.status(), statusMessage };
      };
      const theirs = await answer(url);
      expect([400, 401, 403, 404], `${who} ${method} ${url}`).toContain(theirs.status);
      const nothing = about.reduce((u, id) => u.replace(id, "none"), url);
      expect.soft(await answer(nothing), `${who} ${method} ${url}`).toEqual(theirs);
    }
  };
  await Promise.all(["contact", "tester", "lead", "nobody"].map(tryAll));
  // Writing together goes over a socket, and a ticket for it is asked for by name.
  for (const who of ["contact", "reader", "owner", "tester", "lead", "nobody"]) {
    for (const room of [`finding:${zebra.finding}`, `finding:${zebra.draft}`, `report:${zebra.engagement}`]) expect((await people[who]!.api.post("/api/collab", { data: { room } })).status(), `${who} ${room}`).toBe(404);
  }
  for (const who of ["contact", "reader", "owner"]) expect((await people[who]!.api.post("/api/collab", { data: { room: `finding:${alder.finding}` } })).status(), who).toBe(404);
  expect((await people.tester!.api.post("/api/collab", { data: { room: `finding:${alder.finding}` } })).ok()).toBe(true);
  for (const url of [`/api/engagements/${zebra.engagement}`, `/api/findings/${zebra.finding}`, `/api/systems/${zebra.system}`]) await json(admin, url);
});

test("somebody at a customer sees what was delivered there, all of it and nothing more", async () => {
  const { api } = people.contact!;
  const { items } = await json<{ items: { id: string; customer: unknown }[] }>(api, "/api/engagements?status=all");
  expect(items.map((e) => e.id)).toEqual([alder.engagement]);
  expect(items[0]!.customer).toBeNull();
  const findings = await json<{ items: { id: string; state: string | null }[] }>(api, "/api/findings");
  expect(findings.items.map((f) => f.id)).toEqual([alder.finding]);
  expect(findings.items[0]!.state).toBeNull();
  expect((await api.get(`/api/findings/${alder.draft}`)).status()).toBe(404);
  expect((await json<{ items: { id: string }[] }>(api, "/api/systems")).items.map((s) => s.id)).toEqual([alder.system]);
  expect((await json<{ counts: { mine: number } }>(api, "/api/home")).counts.mine).toBe(1);
  // They choose a fixer among their own people, and never see who else is here.
  const { items: colleagues } = await json<{ items: { id: string }[] }>(api, "/api/people");
  expect(colleagues.map((p) => p.id).sort()).toEqual(["contact", "reader", "owner"].map((who) => people[who]!.id).sort());
  expect((await api.post(`/api/findings/${alder.finding}/remediation`, { data: { fixers: { add: [{ kind: "person", id: people.contact!.id }] }, status: "in_progress" } })).ok()).toBe(true);
  expect((await api.post(`/api/findings/${alder.finding}/remediation`, { data: { fixers: { add: [{ kind: "person", id: people.lead!.id }] } } })).status()).toBe(400);
  const workspace = await json<{ themes: unknown[]; people: unknown[]; agents: unknown[]; customers: unknown[]; systems: { id: string }[] }>(api, "/api/workspace");
  expect([workspace.themes, workspace.people, workspace.agents, workspace.customers]).toEqual([[], [], [], []]);
  for (const url of ["/api/customers", "/api/users", "/api/activity", "/api/agents", "/api/planning"]) {
    const res = await api.get(url);
    if (res.ok()) expect(await res.json(), url).toMatchObject({ engagements: [], people: [], bookings: [] });
  }
});

test("a plugin reaches no further than whoever uses it", async () => {
  const id = "e2e-walls";
  const permissions = ["read:engagements", "read:people", "read:systems", "read:findings", "read:drafts", "read:evidence", "read:report", "write:comments"] as const;
  const lists = "engagements: (await s.engagements.list({ limit: 200 })).items, systems: (await s.systems.list({ limit: 200 })).items, findings: (await s.findings.list({ limit: 200 })).items, people: (await s.people.list({ limit: 200 })).items";
  const one = ["engagements.get(i.engagement)", "systems.get(i.system)", "findings.get(i.finding)", "evidence.list(i.finding)", "report.get(i.engagement)", 'comments.add(i.finding, "x")', 'storage.set("x", 1, { finding: i.finding })'];
  const backend = `{ calls: {
    lists: async (i, s) => ({ ${lists} }),
    each: async ({ input: i }, s) => [${one.map((c) => `await s.${c}.then(() => "reached", (e) => e.code)`).join(", ")}],
  } }`;
  const { files } = (await json<{ policy: { files: boolean } }>(admin, "/api/plugins")).policy;
  await admin.patch("/api/plugins/policy", { data: { files: true } });
  try {
    await installFile(admin, pluginFile({ id, permissions: [...permissions], calls: ["lists", "each"], views: [{ id: "main", title: "Walls", place: "sidebar", audience: "everyone" }] }, backend, { main: { html: "<p>Walls</p>", css: "", script: "" } }));
    const refused = one.map(() => "not_found");
    for (const [who, { api }] of Object.entries(people)) {
      if (who === "stranger") continue;
      const lists = await run(api, id, { name: "lists" });
      expect(lists.status, `${who}: ${JSON.stringify(lists.body)}`).toBe(200);
      expect(JSON.stringify(lists.body), who).not.toMatch(ZEBRA);
      expect((await run(api, id, { name: "each", input: { engagement: zebra.engagement, system: zebra.system, finding: zebra.finding } })).body.value, who).toEqual(refused);
    }
    // It does work, and says who it is for.
    const { value } = (await run(people.lead!.api, id, { name: "lists" })).body as { value: { engagements: { customer: string | null }[]; people: { name: string }[] } };
    expect(value.engagements.map((e) => e.customer)).toEqual([`Alder ${stamp}`]);
    // Whoever works at a customer can't be booked for a test.
    expect(value.people.map((p) => p.name)).not.toContain(`contact ${stamp}`);
    expect(value.people.length).toBeGreaterThan(3);
    expect((await run(people.lead!.api, id, { name: "each", input: { engagement: alder.engagement, system: alder.system, finding: alder.finding } })).body.value).toEqual(one.map(() => "reached"));
  } finally {
    await remove(admin, id);
    await admin.patch("/api/plugins/policy", { data: { files } });
  }
});

test("a role at a customer opens only what it is for there", async () => {
  // Reads all of it, and changes none.
  const reader = people.reader!.api;
  expect((await json<{ items: { id: string }[] }>(reader, "/api/findings")).items.map((f) => f.id)).toEqual([alder.finding]);
  expect((await reader.get(`/api/assets/${alder.ids.assets}`)).status()).toBe(200);
  expect((await reader.post(`/api/findings/${alder.finding}/remediation`, { data: { status: "in_progress" } })).status()).toBe(403);
  // Only the systems that were given to them.
  const owner = people.owner!.api;
  for (const url of ["/api/findings", "/api/engagements?status=all", "/api/systems"]) expect((await json<{ items: unknown[] }>(owner, url)).items, url).toEqual([]);
  await made(await admin.put(`/api/systems/${alder.system}/owners`, { data: { owners: [{ kind: "person", id: people.owner!.id, role: "owner" }] } }));
  expect((await json<{ items: { id: string }[] }>(owner, "/api/findings")).items.map((f) => f.id)).toEqual([alder.finding]);
  expect((await owner.post(`/api/findings/${alder.finding}/remediation`, { data: { status: "in_progress" } })).ok()).toBe(true);
  await made(await admin.put(`/api/systems/${alder.system}/owners`, { data: { owners: [] } }));
});

test("a colleague who works for some customers sees all of those, and not your own either", async () => {
  for (const who of ["tester", "lead"]) {
    const { api } = people[who]!;
    expect((await json<{ items: { id: string }[] }>(api, "/api/engagements?status=all")).items.map((e) => e.id)).toEqual([alder.engagement]);
    expect((await api.get(`/api/engagements/${own["PT-26-011"]}`)).status()).toBe(404);
    expect((await json<{ items: { id: string }[] }>(api, "/api/findings?scope=all")).items.map((f) => f.id).sort()).toEqual([alder.finding, alder.draft].sort());
    expect((await json<{ items: { id: string }[] }>(api, "/api/customers")).items.map((c) => c.id)).toEqual([alder.customer]);
  }
  const lead = people.lead!.api;
  expect((await lead.post("/api/engagements", { data: { title: "For nobody", type: "api" } })).status()).toBe(400);
  expect((await lead.post("/api/engagements", { data: { title: "For Zebra", type: "api", customerId: zebra.customer } })).status()).toBe(400);
  // What reaches over every customer doesn't come with working for some.
  for (const url of ["/api/activity", "/api/agents", "/api/users"]) expect((await lead.get(url)).status(), url).toBe(403);
  // Nor how much the library is used for others.
  const [checklist] = await json<{ id: string; usedBy: number }[]>(admin, "/api/checklist-templates");
  const [template] = (await json<{ templates: { id: string; usedBy: number }[] }>(admin, "/api/finding-templates")).templates;
  await post(`/api/engagements/${zebra.engagement}/checklists`, { templateId: checklist!.id });
  await post(`/api/engagements/${zebra.engagement}/findings`, { title: "Zebra again", severity: "low", templateId: template!.id });
  for (const [who, more] of [[admin, 1], [people.tester!.api, 0]] as const) {
    const lists = (await json<{ id: string; usedBy: number }[]>(who, "/api/checklist-templates")).find((c) => c.id === checklist!.id)!;
    const texts = (await json<{ templates: { id: string; usedBy: number }[] }>(who, "/api/finding-templates")).templates.find((t) => t.id === template!.id)!;
    for (const [now, before] of [[lists, checklist!], [texts, template!]] as const) expect(now.usedBy).toBe(more ? before.usedBy + 1 : 0);
    expect((await json<{ usedBy: number }>(who, `/api/checklist-templates/${lists.id}`)).usedBy).toBe(lists.usedBy);
  }
  // Nobody is let in by mistake: without a customer there is nothing.
  const nobody = people.nobody!.api;
  for (const url of ["/api/engagements?status=all", "/api/findings?scope=all", "/api/systems", "/api/customers"]) expect((await json<{ items: unknown[] }>(nobody, url)).items, url).toEqual([]);
});

test("what belongs together stays with one customer", async () => {
  const refused = async (res: Awaited<ReturnType<APIRequestContext["post"]>>, why: RegExp) => {
    expect(res.ok(), res.url()).toBe(false);
    expect(((await res.json()) as { statusMessage: string }).statusMessage).toMatch(why);
  };
  await refused(await admin.put(`/api/engagements/${alder.engagement}/systems`, { data: { systemIds: [zebra.system] } }), /doesn't belong to the same customer/);
  await refused(await admin.post("/api/engagements", { data: { title: "Mixed", type: "api", customerId: alder.customer, systemIds: [zebra.system] } }), /doesn't belong to the same customer/);
  await refused(await admin.patch(`/api/findings/${alder.draft}`, { data: { systemId: zebra.system } }), /doesn't belong to the same customer/);
  await refused(await admin.post(`/api/inbox/${zebra.ids.inbox}/accept`, { data: { engagementId: alder.engagement, systemId: zebra.system } }), /same customer|still open/);
  await refused(await admin.put(`/api/systems/${alder.system}/owners`, { data: { owners: [{ kind: "person", id: people.stranger!.id, role: "owner" }] } }), /people or groups at this customer/);
  await refused(await admin.put(`/api/systems/${alder.system}/owners`, { data: { owners: [{ kind: "group", id: zebra.ids.groups, role: "owner" }] } }), /people or groups at this customer/);
  await refused(await admin.post(`/api/findings/${alder.finding}/remediation`, { data: { fixers: { add: [{ kind: "group", id: zebra.ids.groups }] } } }), /people or groups at this customer/);
  await refused(await admin.patch(`/api/groups/${alder.ids.groups}`, { data: { memberIds: [people.stranger!.id] } }), /people at this customer/);
  await refused(await admin.patch(`/api/groups/${alder.ours}`, { data: { memberIds: [people.contact!.id] } }), /people in your organisation/);
  await refused(await admin.post(`/api/findings/${alder.finding}/remediation`, { data: { fixers: { add: [{ kind: "person", id: people.stranger!.id }] } } }), /people or groups at this customer/);
  const { team } = await json<{ team: { id: string; role: string }[] }>(admin, `/api/engagements/${zebra.engagement}`);
  const members = team.map((m) => ({ userId: m.id, role: m.role }));
  for (const who of ["contact", "stranger", "tester"]) await refused(await admin.put(`/api/engagements/${zebra.engagement}/team`, { data: { members: [...members, { userId: people[who]!.id, role: "observer" }] } }), /doesn't have access to this customer/);
  // Their codes say nothing about how many others there are.
  expect((await json<{ code: string }>(admin, `/api/engagements/${zebra.engagement}`)).code).toMatch(/^ZEB\w{3}-\d\d-001$/);
});

test("somebody at a customer can't get a role for your own people", async () => {
  const { roles } = await json<{ roles: { id: string; key: string }[] }>(admin, "/api/users");
  const id = (key: string) => roles.find((r) => r.key === key)!.id;
  for (const key of ["admin", "security_lead", "pentester", "consultant"]) expect((await admin.patch(`/api/users/${people.contact!.id}`, { data: { roleId: id(key) } })).status(), key).toBe(400);
  // Nor go over to a customer with work left behind.
  const maria = (await json<{ items: { id: string; name: string }[] }>(admin, "/api/people?q=maria")).items[0]!;
  const res = await admin.patch(`/api/users/${maria.id}`, { data: { customerId: alder.customer } });
  expect(res.status()).toBe(409);
  expect(((await res.json()) as { statusMessage: string }).statusMessage).toMatch(/lose access to it/);
});

test("moving takes along what hangs together, and asks first", async () => {
  const what = { to: zebra.customer, systemIds: [alder.system] };
  const move = await post<{ systems: { id: string }[]; engagements: { id: string }[]; shutOut: string[] }>("/api/customers/move", what);
  expect(move.engagements.map((e) => e.id)).toEqual([alder.engagement]);
  // The contact fixes a finding there, and so does a group of theirs. One of your own can go along.
  const group = { kind: "group", id: alder.ids.groups };
  expect(move.shutOut).toEqual([expect.stringContaining("contact"), `Alder group ${stamp}`]);
  const confirm = [alder.system, alder.engagement];
  expect((await admin.post("/api/customers/move", { data: { ...what, confirm } })).status()).toBe(409);
  await post(`/api/findings/${alder.finding}/remediation`, { fixers: { remove: [{ kind: "person", id: people.contact!.id }, group] } });
  const own = async (owners: object[]) => made(await admin.put(`/api/systems/${alder.system}/owners`, { data: { owners } }));
  await own([{ ...group, role: "technical" }]);
  expect((await post<{ shutOut: string[] }>("/api/customers/move", what)).shutOut).toEqual([`Alder group ${stamp}`]);
  await own([{ kind: "group", id: alder.ours, role: "technical" }]);
  expect((await admin.post("/api/customers/move", { data: { ...what, confirm: [alder.system] } })).status()).toBe(409);
  expect((await people.lead!.api.post("/api/customers/move", { data: { ...what, confirm } })).status()).toBe(403);
  await post("/api/customers/move", { ...what, confirm });
  expect((await people.contact!.api.get(`/api/engagements/${alder.engagement}`)).status()).toBe(404);
  expect((await people.tester!.api.get(`/api/findings/${alder.finding}`)).status()).toBe(404);
  expect((await people.stranger!.api.get(`/api/findings/${alder.finding}`)).status()).toBe(200);
  await post("/api/customers/move", { ...what, to: alder.customer, systemIds: [alder.system], confirm });
  expect((await people.contact!.api.get(`/api/engagements/${alder.engagement}`)).status()).toBe(200);
});
