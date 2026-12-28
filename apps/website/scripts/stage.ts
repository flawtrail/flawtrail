// What the pictures need beside the example data: a few plugins at work, and stand-ins for
// the services they talk to. The people, companies and vulnerabilities in it are made up. It can be
// run again and again, and changes the installation it runs against, so use a copy.
import { createServer, type IncomingMessage } from "node:http";
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import type { APIRequestContext, APIResponse } from "@playwright/test";
import { readPackage, writePackage } from "../../../packages/plugin-kit/src/package.ts";
import { bugcrowd, daysAgo, hackerone } from "../../../plugins/bounty/test/platforms.ts";
import { github } from "../../../plugins/shared/test/github.ts";

/** Where the stand-ins answer. The app has to be started with this in PLUGIN_ALLOWED_HOSTS. */
export const STAND_IN = process.env.STAND_IN ?? "localhost:3166";

async function json<T = any>(asked: Promise<APIResponse>): Promise<T> {
  const r = await asked;
  if (!r.ok()) throw new Error(`${r.url()} answered ${r.status()}: ${(await r.text()).slice(0, 300)}`);
  return r.json().catch(() => null);
}

/** For what the app does a moment later: a plugin that fetches reports knows the programmes after that. */
async function soon<T>(work: () => Promise<T>): Promise<T> {
  for (let left = 30; ; left--) {
    try {
      return await work();
    } catch (e) {
      if (!left) throw e;
      await new Promise((done) => setTimeout(done, 1000));
    }
  }
}

/** A text of plain paragraphs, as the editor keeps it. */
const doc = (...lines: string[]) => ({ type: "doc", content: lines.map((text) => ({ type: "paragraph", content: [{ type: "text", text }] })) });

/** One file of a tool that nothing knows, for the plugin More scanners. */
export const PHISHING = `Finding;Urgency;User;What happened;Advice
Opened the link and typed a password;Urgent;kari@nordlys.example;Kari typed a password on the page.;Reset the password and turn on a second step.
Opened the link and typed a password;Urgent;ola@nordlys.example;Ola typed a password on a phone.;Reset the password and turn on a second step.
Opened the link;Serious;liv@nordlys.example;Liv opened the link and closed the page.;Show people how to check an address.
Opened the link;Serious;per@nordlys.example;Per opened the link twice.;Show people how to check an address.
Didn't report the email;Minor;eva@nordlys.example;The email stayed in the inbox for two days.;Make the button for reporting easy to find.
Reported the email;Note;siri@nordlys.example;Siri reported it after four minutes.;
`;

const TICKET = "SEC-142";
/** As much of a Jira of one's own as one ticket needs. */
const jira = (path: string) => {
  const issue = { id: "10142", key: TICKET, fields: { status: { name: "In progress", statusCategory: { key: "indeterminate" } }, resolution: null, assignee: { displayName: "Tor Bakken" } } };
  return path.endsWith("/search") ? { issues: [issue] } : path.endsWith("/comment") ? { id: "1" } : issue;
};

/** Reports in the inbox, from people who found something in the programme of the example company. */
const INBOX = [
  { id: "3120417", title: "Order history of other customers is readable", rating: "high", asset: "https://shop.nordlys.example", who: "marta_v", text: "The address `/api/orders/1042` answers for any signed-in customer. Change the number to read the orders of somebody else.", at: "2026-12-18T09:12:00.000Z" },
  { id: "3121058", title: "Reset links work more than once", rating: "medium", asset: "https://login.nordlys.example", who: "0xjonte", text: "A link from the reset email still works after the password was changed.", at: "2026-12-20T14:40:00.000Z" },
  { id: "3121733", title: "Support chat shows its version", rating: "low", asset: "https://help.nordlys.example", who: "kimlee", text: "The header tells which version runs.", at: "2026-12-22T08:03:00.000Z" },
];
const programme = (path: string) => {
  const show = (r: (typeof INBOX)[number]) => ({ id: r.id, type: "report", attributes: { title: r.title, state: "triaged", created_at: r.at, vulnerability_information: r.text }, relationships: { program: { data: { attributes: { handle: "nordlys" } } }, reporter: { data: { attributes: { username: r.who } } }, severity: { data: { attributes: { rating: r.rating } } }, structured_scope: { data: { attributes: { asset_identifier: r.asset } } }, bounties: { data: [] } } });
  if (path.endsWith("/me/programs")) return { data: [{ attributes: { handle: "nordlys" } }], links: {} };
  if (path.endsWith("/reports")) return { data: INBOX.map(show), links: {} };
  const one = INBOX.find((r) => path.endsWith(r.id));
  return one && { data: show(one) };
};

/** A GitHub of one's own, with the code behind a finding and the pull request that fixes it. */
export const REPOSITORY = "nordlys/customer-portal";
const SIGN_IN = `export async function signIn(req) {
  const { email, password } = req.body;
  const user = await users.find(email);
  if (!user?.accepts(password))
    throw new Refused(401);
  return startSession(user);
}
`;
function code() {
  const server = github({ site: `http://${STAND_IN}` });
  const repository = server.repository(REPOSITORY);
  server.commit(repository, "3f2a91c0b7d4e8f6a1c25b9d0e7f3a4b6c8d9e01", { "src/business/sign-in.ts": "\n".repeat(17) + SIGN_IN }, ["heads/main"]);
  server.merge(server.pull(repository, { number: 312, title: "Limit sign-in attempts for business customers" }), Date.now() - 5 * 86_400_000);
  return server;
}

/** What one hunter has handed in, on both platforms. */
function hunting() {
  const [one, crowd] = [hackerone(), bugcrowd()];
  const team = (rating: string) => ({ rating, author_type: "Team" });
  const paid = (amount: string, days: number) => [{ awarded_amount: amount, awarded_currency: "USD", at: daysAgo(days) }];
  const asked = one.add({ title: "Any shop can read the payouts of other shops", sent: daysAgo(9), state: "needs-more-info", severity: team("medium") });
  one.say(asked, "Thanks for the report. Which of the two shops in your steps is yours?", "kelpie-anna", { at: daysAgo(0, 20) });
  one.add({ title: "A coupon can be used twice at the same moment", sent: daysAgo(64), state: "resolved", closed: daysAgo(6), severity: team("medium"), bounties: paid("850.00", 40) });
  one.add({ handle: "mossgate", title: "Stored script in the note to the courier", sent: daysAgo(20), state: "triaged", severity: team("medium"), bounties: paid("1800.00", 12) });
  one.add({ handle: "mossgate", title: "Server version in an error page", sent: daysAgo(50), state: "informative", closed: daysAgo(45) });
  crowd.add({ title: "The reset link works twice", sent: daysAgo(31), activities: [{ id: "x1", key: "submission.created", by: "self", at: daysAgo(31) }] });
  return { one, crowd };
}

/** `lead` is a security lead, for what shows who did it. */
export async function stage(admin: APIRequestContext, lead: APIRequestContext) {
  const { one, crowd } = hunting();
  const git = code();
  const bodyOf = async (req: IncomingMessage) => {
    let text = "";
    for await (const part of req) text += part;
    return text;
  };
  const server = createServer(async (req, res) => {
    const [path, body] = [req.url!.split("?")[0]!, await bodyOf(req)];
    const asked = { method: req.method!, url: `https://stand-in${req.url}`, body, headers: {}, secrets: [] };
    const answer = path.startsWith("/api/v3/") ? git.fetch({ ...asked, url: `http://${STAND_IN}${req.url}`, headers: req.headers, body: body || null } as never) : path.startsWith("/rest/") ? { body: jira(path) } : path.startsWith("/v1/hackers") ? one.fetch(asked as never) : /^\/v1\/(me|reports)/.test(path) ? { body: programme(path) } : crowd.fetch(asked as never);
    res.writeHead(answer.status ?? 200, { "content-type": "application/json" }).end(typeof answer.body === "string" ? answer.body : JSON.stringify(answer.body ?? {}));
  });
  await new Promise<void>((done, failed) => server.once("error", failed).listen(Number(STAND_IN.split(":")[1]), done));

  const get = <T = any>(path: string) => json<T>(admin.get(path));
  const post = <T = any>(path: string, data: unknown) => json<T>(admin.post(path, { data }));
  const patch = (path: string, data: unknown) => json(admin.patch(path, { data }));
  const run = (id: string, name: string, more: object = {}) => post(`/api/plugins/${id}/run`, { kind: "call", name, ...more });
  const { installed, available } = await get("/api/plugins");
  const missing = (id: string) => !installed.some((p: { id: string }) => p.id === id);

  /** As it comes along, with everything it asks for. */
  async function install(id: string) {
    const choice = { source: "bundled", id, sha256: available.find((a: { id: string }) => a.id === id).versions.find((v: { source: string }) => v.source === "bundled").sha256 };
    const about = await post("/api/plugins/inspect", { choice });
    await post("/api/plugins", { choice, approved: { permissions: about.permissions.map((p: { key: string }) => p.key), hosts: about.hosts, tools: about.tools.map((t: { key: string }) => t.key) } });
  }
  /**
   * One that only talks to an address of its own, with the stand-in in place of that. Nothing but
   * what comes along may have the id of an official plugin, so for a moment the stand-in comes along
   * instead. `pnpm --filter @flawtrail/plugins build` puts the folder right if this stops halfway.
   */
  async function installFor(id: string, hosts: string[], settings: object, secrets: object) {
    const [at, listed] = [new URL(`../../../plugins/dist/${id}.json`, import.meta.url), new URL("../../../plugins/dist/index.json", import.meta.url)];
    const [real, list] = [readFileSync(at, "utf8"), readFileSync(listed, "utf8")];
    const { package: p } = readPackage(real);
    const manifest = { ...p.manifest, hosts: ["{standIn}"], settings: [...p.manifest.settings.map((s) => ("hosts" in s && s.hosts ? { ...s, hosts: ["{standIn}"] } : s)), { key: "standIn", label: "Stand-in", type: "url" as const }] };
    const file = writePackage({ ...p, manifest, server: hosts.reduce((code, host) => code.replaceAll(`https://${host}`, `http://${STAND_IN}`), p.server) });
    const sha256 = createHash("sha256").update(file).digest("hex");
    try {
      writeFileSync(at, file);
      writeFileSync(listed, JSON.stringify(JSON.parse(list).map((x: { id: string }) => (x.id === id ? { ...x, sha256 } : x))));
      await post("/api/plugins", { choice: { source: "bundled", id, sha256 }, approved: { permissions: p.manifest.permissions, hosts: ["{standIn}"], tools: p.manifest.tools.map((t) => `${t.level}:${t.id}`) } });
    } finally {
      writeFileSync(at, real);
      writeFileSync(listed, list);
    }
    await patch(`/api/plugins/${id}`, { settings: { standIn: `http://${STAND_IN}`, ...settings }, secrets });
    await patch(`/api/plugins/${id}`, { enabled: true });
  }

  const { items: engagements } = await get("/api/engagements?status=all");
  const engagement = (code: string) => engagements.find((e: { code: string }) => e.code === code).id as string;
  const portal = engagement("PT-26-011");
  const findingsOf = async (id: string) => (await get(`/api/engagements/${id}/findings`)).items as { id: string; number: number; title: string }[];
  const portalFindings = await findingsOf(portal);
  const numbered = (n: number) => portalFindings.find((f) => f.number === n)!.id;

  if (missing("planner")) await install("planner");
  if (missing("scanners")) await install("scanners");

  if (missing("jira")) {
    await install("jira");
    await patch("/api/plugins/jira", { settings: { site: `http://${STAND_IN}`, kind: "datacenter", project: "SEC" }, secrets: { token: "a-token" } });
    await patch("/api/plugins/jira", { enabled: true });
  }
  if ((await get(`/api/findings/${numbered(1)}`)).ticket !== TICKET) await json(lead.post(`/api/findings/${numbered(1)}/remediation`, { data: { ticket: TICKET } }));

  if (missing("attack")) {
    await install("attack");
    const picked: Record<number, string[]> = { 1: ["T1190", "T1213"], 2: ["T1059.007", "T1539"], 3: ["T1078"], 4: ["T1110.003", "T1110.004"], 5: ["T1539"], 7: ["T1190", "T1592.002"] };
    for (const [n, techniques] of Object.entries(picked)) for (const add of techniques) await run("attack", "change", { findingId: numbered(Number(n)), input: { add } });
  }

  if (missing("hackerone")) {
    await installFor("hackerone", ["api.hackerone.com"], { program: "nordlys", identifier: "flawtrail" }, { token: "a-token" });
    await run("hackerone", "fetch", { kind: "action" });
  }
  if (missing("bounty")) {
    await installFor("bounty", ["api.hackerone.com", "hacker-api.bugcrowd.com"], { hackeroneUser: "aisha" }, { hackeroneToken: "a-token", bugcrowdToken: "a:token" });
    const programmeOf = async (title: string) => {
      const { id } = await post("/api/engagements", { title, type: "bug_bounty" });
      await post(`/api/engagements/${id}/status`, { status: "active" });
      return id as string;
    };
    const found = async (engagementId: string, title: string, severity: string, ready = false) => {
      const { id } = await post(`/api/engagements/${engagementId}/findings`, { title, severity, affected: ["https://app.brinefox.example/invite"], draft: { cvssVector: "", cwe: "CWE-639", owasp: "", references: [], checks: [], description: doc("Whoever is invited can change the role in the invitation, and the server takes it."), impact: doc("A guest becomes an owner of the workspace."), steps: doc("Invite somebody as a guest.", "Open the invitation, and change the role to owner.", "Accept it."), recommendation: doc("Take the role from the invitation on the server.") } });
      if (ready) for (const to of ["in_review", "ready"]) await post(`/api/findings/${id}/transition`, { to });
      return id as string;
    };
    const [kelpie, brinefox, mossgate] = [await programmeOf("Kelpie Pay"), await programmeOf("Brinefox"), await programmeOf("Mossgate")];
    const payouts = await found(kelpie, "Any shop can read the payouts of other shops", "high");
    const coupon = await found(kelpie, "A coupon can be used twice at the same moment", "medium");
    await found(brinefox, "An invitation accepts any role", "high", true);
    await found(brinefox, "The reset link works twice", "medium");
    const courier = await found(mossgate, "Stored script in the note to the courier", "high");
    await found(mossgate, "Server version in an error page", "info");
    await run("bounty", "fetch", { kind: "action" });
    for (const finding of [payouts, coupon, courier]) await soon(() => post("/api/plugins/bounty/tools/record_check", { input: { finding, result: "It still works" } }));
  }

  // The stand-ins may have been away since the last time, and the page would say so.
  await run("bounty", "fetch", { kind: "action" });

  await patch("/api/settings", { reportLinks: true, timeAway: true, askOwners: true, askCustomers: true });
  await json(admin.put(`/api/engagements/${engagement("PT-26-014")}/pdf-password`, { data: { on: true } }));

  // An old test without anything open. Nobody needs its passphrase again: this is a copy.
  const old = engagement("PT-26-003");
  if (!(await get(`/api/engagements/${old}`)).lock.state) {
    const { passphrase } = await json(lead.post(`/api/engagements/${old}/lock`, { data: { reason: "Everything was fixed, and the intranet was replaced in the autumn." } }));
    await json(lead.post(`/api/engagements/${old}/lock/confirm`, { data: { passphrase } }));
    await soon(async () => {
      if ((await get(`/api/engagements/${old}`)).lock.state !== "locked") throw new Error("PT-26-003 isn't locked away yet");
    });
  }

  return { portal, old, payments: engagement("PT-26-014"), meter: engagement("PT-26-016"), numbered, engagement, get, patch, run, install, installFor, missing, close: () => new Promise((done) => (server.closeAllConnections(), server.close(done))) };
}
