import type { APIRequestContext, Browser, Locator, Page } from "playwright-core";
import { SHARP, VIEW, type Recorded } from "../film/shot.ts";
import { STAND_IN, TICKET } from "./jira.ts";
import { Recorder } from "./recorder.ts";
import { answer, visit } from "./vdp.ts";

// One finding, from the agent that comes across it to the tester who tries it again, in
// the app itself with the example data it comes with. What a person does here is done with
// a mouse and a keyboard. What nobody needs to see (a review, the delivery) goes through
// the same API the pages use.

const TEST = "PT-26-016";
const TITLE = "Any customer can turn off the power in another home";
const METER = "707057500012345679";
const SUMMARY = "Any customer can act on the meters of every other customer, and that includes turning them off. Fix this first: it takes an account, one request and no skill. The apps are in good shape, apart from how the one for Android keeps its sign-in.";
const APPROACH = "Ten days against the API and both apps, with two test households. The network the meters are on was left alone.";

export interface Stage {
  base: string;
  browser: Browser;
  folder: string;
  password: string;
}
interface Person { api: APIRequestContext; page: () => Promise<Page> }

async function signIn({ browser, base, password }: Stage, email: string): Promise<Person> {
  const window = { baseURL: base, viewport: VIEW, deviceScaleFactor: SHARP, locale: "en-GB", timezoneId: "Europe/Oslo", colorScheme: "light" as const, extraHTTPHeaders: { origin: base } };
  const context = await browser.newContext(window);
  const r = await context.request.post("/api/auth/login", { data: { email, password } });
  if (!r.ok()) throw new Error(`Signing in as ${email} failed: ${r.status()}`);
  const storageState = await context.storageState();
  // The clock that a shot stops is that of a whole window, so each shot has one of its own.
  return { api: context.request, page: async () => (await browser.newContext({ ...window, storageState })).newPage() };
}
async function call<T = unknown>(api: APIRequestContext, method: "get" | "post" | "patch" | "put" | "delete", path: string, data?: unknown, headers?: Record<string, string>): Promise<T> {
  const r = await api[method](path, { data, headers });
  if (!r.ok()) throw new Error(`${method} ${path}: ${r.status()} ${await r.text()}`);
  return (await r.json().catch(() => null)) as T;
}

/** A page that has come to rest. */
async function open(who: Person, path: string, there: (page: Page) => Locator): Promise<Page> {
  const page = await who.page();
  await page.clock.install();
  await page.goto(path);
  await there(page).waitFor({ state: "attached" });
  await page.evaluate(() => document.fonts.ready);
  await page.waitForLoadState("networkidle", { timeout: 6000 }).catch(() => undefined);
  await page.addStyleTag({ content: "nuxt-devtools-frame, #nuxt-devtools-container { display: none !important }" });
  await page.waitForTimeout(500);
  return page;
}

export async function prepare(stage: Stage, adminEmail: string) {
  const mail = (name: string) => `${name}@nordlys.example`;
  const [admin, aisha, jonas, ingrid, nina] = await Promise.all([adminEmail, mail("aisha.rahman"), mail("jonas.berg"), mail("ingrid.solberg"), mail("nina.pedersen")].map((e) => signIn(stage, e)));
  const { items } = await call<{ items: { id: string; code: string }[] }>(admin!.api, "get", "/api/engagements?status=all");
  const engagement = items.find((e) => e.code === TEST)!.id;
  return { stage, admin: admin!, aisha: aisha!, jonas: jonas!, ingrid: ingrid!, nina: nina!, engagement, finding: "" };
}
export type World = Awaited<ReturnType<typeof prepare>>;

/** The agent uses a tool as agents do: over MCP, with an API key of its own. */
async function useTool<T>(w: World, name: string, args: object): Promise<T> {
  const agents = await call<{ id: string; name: string }[]>(w.admin.api, "get", "/api/agents");
  const fuzzer = agents.find((a) => a.name === "API fuzzing agent")!;
  const token = await call<{ id: string; secret: string }>(w.admin.api, "post", `/api/agents/${fuzzer.id}/tokens`, { name: "film", rights: ["findings", "log", "imports"], all: false, engagementIds: [w.engagement], expiresInDays: 1 });
  // Only the token: this browser is nobody's.
  const agent = await w.stage.browser.newContext({ baseURL: w.stage.base });
  const { result } = await call<{ result: { isError?: boolean; content: { text: string }[] } }>(agent.request, "post", "/api/mcp", { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } }, { authorization: `Bearer ${token.secret}` });
  await agent.close();
  await call(w.admin.api, "delete", `/api/agents/tokens/${token.id}`);
  const said = result.content[0]!.text;
  if (result.isError) throw new Error(said);
  console.log(`The agent used ${name} and was told:`, said);
  return JSON.parse(said) as T;
}

/** The agent hands it in. */
export async function submit(w: World): Promise<string> {
  const finding = {
    engagementId: w.engagement,
    title: TITLE,
    severity: "critical",
    cvssVector: "CVSS:3.1/AV:N/AC:L/PR:L/UI:N/S:C/C:N/I:H/A:H",
    cwe: 639,
    owasp: "API5:2023",
    system: "METER",
    affected: ["POST /internal/meters/{id}/disconnect"],
    description: "The disconnect endpoint takes a request from any signed-in customer. It never checks whose meter it is.",
    steps: "1. Sign in as household A.\n2. Send the request below, with the number of household B's meter.\n3. The power in household B goes off.",
    recommendation: "Check that the meter belongs to the customer who asks. Take /internal off the Internet.",
    evidence: [{
      kind: "http",
      caption: "Household A turns off household B",
      request: `POST /internal/meters/${METER}/disconnect HTTP/1.1\nHost: meter-api.nordlys.example\nAuthorization: Bearer <household A>`,
      response: `HTTP/1.1 202 Accepted\nContent-Type: application/json\n\n{"meterId":"${METER}","state":"disconnecting"}`,
    }],
  };
  w.finding = (await useTool<{ findingId: string }>(w, "submit_finding", finding)).findingId;
  return w.finding;
}

/** Nobody needs to see this either: the plugin is told where Jira is. */
async function connect(w: World) {
  await call(w.admin.api, "patch", "/api/plugins/jira", { settings: { site: `http://${STAND_IN}`, kind: "datacenter", project: "SEC" }, secrets: { token: "a-token" } });
  await call(w.admin.api, "patch", "/api/plugins/jira", { enabled: true });
}

type Shot = (w: World) => Promise<Recorded>;

/** Aisha reads what the agent handed in, down to the proof, and takes it. */
const triage: Shot = async (w) => {
  await submit(w);
  const page = await open(w.aisha, `/engagements/${w.engagement}/triage`, (p) => p.getByRole("heading", { name: TITLE }));
  const preview = page.getByRole("region", { name: "Selected finding" });
  const r = await Recorder.start(page, w.stage.folder, "triage", { x: 1010, y: 470 });
  await r.wait(1.3);
  await r.scroll(450, 0.7);
  r.mark("proof");
  // Beside the answer.
  await r.point({ x: 905, y: 446 });
  await r.wait(1.2);
  await r.click(preview.getByRole("button", { name: "Accept" }));
  r.mark("accepted");
  await r.wait(1.5);
  return await r.end();
};

const field = (page: Page, label: string) => page.locator(`.ProseMirror[aria-label="${label}"]`);

/** Aisha, Jonas and Ingrid write in it at the same time, each in a browser of their own. Seen by somebody who only looks on, because your own name isn't beside your own cursor. */
const write: Shot = async (w) => {
  const url = `/engagements/${w.engagement}/findings/${w.finding}`;
  const writers = [
    { who: w.jonas, part: "Description", text: " The number of a meter is on every invocie⌫⌫⌫ice, so nobody has to guess.", speed: 13 },
    { who: w.aisha, part: "Impact", text: "Anyone with an account can cut the power to 280 000 homes, one by one or all at once.", speed: 15 },
    { who: w.ingrid, part: "Steps to reproduce", text: " Nobody gets a wrning⌫⌫⌫⌫⌫arning, and nothing is logged.", speed: 12 },
  ];
  const page = await open(w.admin, url, (p) => field(p, "Steps to reproduce"));
  const pages = await Promise.all(writers.map(({ who, part }) => open(who, url, (p) => field(p, part))));
  for (const [n, { part }] of writers.entries()) {
    await field(pages[n]!, part).click();
    await pages[n]!.keyboard.press("Control+End");
  }
  // Aisha's comes with her first letter: there is no text yet for it to stand in.
  await Promise.all(["Jonas Berg", "Ingrid Solberg"].map((name) => page.locator(".collaboration-carets__label").filter({ hasText: name }).waitFor({ state: "attached" })));
  await page.mouse.move(700, 400);
  await page.mouse.wheel(0, 60);
  await page.waitForTimeout(300);
  const r = await Recorder.start(page, w.stage.folder, "write", { x: 1240, y: 600 });
  writers.forEach(({ text, speed }, n) => r.meanwhile(pages[n]!, text, { after: 0.1 + n * 0.1, speed }));
  await r.wait(7);
  await Promise.all(pages.map((p) => p.context().close()));
  return await r.end();
};

/** Nobody needs to see this: a summary is written, Ingrid reads everything, and the report goes out. */
async function deliver(w: World) {
  const page = await open(w.jonas, `/engagements/${w.engagement}/report`, (p) => p.locator(".sk-canvas .ProseMirror").first());
  const write = async (n: number, text: string) => {
    await page.locator(".sk-canvas .ProseMirror").nth(n).locator("p").first().click({ clickCount: 3 });
    await page.keyboard.type(text);
  };
  await write(0, SUMMARY);
  await write(1, APPROACH);
  await page.waitForTimeout(2500);
  await page.context().close();
  const { items } = await call<{ items: { id: string; state: string }[] }>(w.aisha.api, "get", `/api/engagements/${w.engagement}/findings`);
  for (const { id, state } of items) {
    if (state === "draft") await call(w.aisha.api, "post", `/api/findings/${id}/transition`, { to: "in_review" });
    if (["draft", "in_review"].includes(state)) await call(w.ingrid.api, "post", `/api/findings/${id}/transition`, { to: "ready" });
  }
  await send(w);
}
/** Delivers the report as it stands, once more if it has been before. Says which version that is. */
const send = async (w: World) => (await call<{ version: number }>(w.admin.api, "post", `/api/engagements/${w.engagement}/deliver`, { force: true })).version;
/** The theme the report is in from now on. */
async function dress(w: World, theme: string) {
  const { themes } = await call<{ themes: { id: string; name: string }[] }>(w.aisha.api, "get", "/api/workspace");
  const chosen = themes.find((t) => t.name === theme);
  if (!chosen) throw new Error(`There is no theme "${theme}". There are: ${themes.map((t) => t.name).join(", ")}`);
  await call(w.aisha.api, "patch", `/api/engagements/${w.engagement}`, { themeId: chosen.id });
}

/** The page their finding is on in the report, and how to take that along. */
const report: Shot = async (w) => {
  await deliver(w);
  await dress(w, "Nordlys Energi");
  const page = await open(w.aisha, `/engagements/${w.engagement}/report`, (p) => p.locator(".sk-preview .sk-page").nth(3));
  await page.getByRole("button", { name: "Outline" }).click();
  await page.getByRole("button", { name: "With QA drafts" }).click();
  await page.waitForTimeout(1500);
  await page.locator(".sk-preview .sk-page").filter({ hasText: "Steps to reproduce" }).first().evaluate((it) => it.scrollIntoView({ block: "start" }));
  const r = await Recorder.start(page, w.stage.folder, "report", { x: 1040, y: 290 });
  await r.wait(0.8);
  await r.click(page.getByRole("button", { name: "Download" }));
  await r.wait(0.2);
  await r.point(page.getByRole("menuitem", { name: /Word/ }), [0.4, 0.5]);
  await r.wait(0.9);
  return await r.end();
};

/** The administrator reads what the plugin for Jira may do, and what agents may use it for, and installs it. */
const store: Shot = async (w) => {
  const page = await open(w.admin, "/settings/plugins?tab=browse", (p) => p.getByRole("button", { name: "View Jira", exact: true }));
  const r = await Recorder.start(page, w.stage.folder, "store", { x: 1010, y: 330 });
  await r.wait(0.4);
  await r.scroll(885, 0.9);
  await r.click(page.getByRole("button", { name: "View Jira", exact: true }));
  const box = page.getByRole("dialog");
  await r.until(box.getByText("AI agents can use it to"));
  r.mark("read");
  await r.wait(1.2);
  await r.click(box.getByRole("button", { name: "Allow and install" }));
  r.mark("installed");
  await r.wait(1.8);
  return await r.end();
};

/** An agent asks the plugin for a ticket, over MCP as before. Nina, who owns the meters, reads what will be sent and says yes. */
const ticket: Shot = async (w) => {
  await connect(w);
  await useTool(w, "jira_create_ticket", { finding: w.finding });
  const page = await open(w.nina, `/findings/${w.finding}`, (p) => p.getByRole("button", { name: "Review and create ticket" }));
  const panel = page.getByRole("region", { name: "Jira" });
  await panel.evaluate((it) => it.scrollIntoView({ block: "center" }));
  const r = await Recorder.start(page, w.stage.folder, "ticket", { x: 700, y: 420 });
  await r.wait(0.5);
  await r.click(panel.getByRole("button", { name: "Review and create ticket" }));
  const box = page.getByRole("dialog");
  await r.until(box.getByRole("button", { name: "Create ticket" }));
  r.mark("read");
  await r.wait(1);
  await r.click(box.getByRole("button", { name: "Create ticket" }));
  await r.until(panel.getByText(TICKET));
  r.mark("made");
  await r.wait(1.5);
  return await r.end();
};

/** Nina works on it, and asks somebody to try again. */
const owner: Shot = async (w) => {
  const page = await open(w.nina, `/findings/${w.finding}`, (p) => p.getByRole("button", { name: "Request a retest" }));
  const r = await Recorder.start(page, w.stage.folder, "owner", { x: 960, y: 480 });
  await r.wait(0.5);
  await r.click(page.getByText("In progress", { exact: true }));
  r.mark("fixing");
  await r.wait(0.6);
  await r.click(page.getByRole("button", { name: "Request a retest" }));
  await r.until(page.getByRole("dialog"));
  await r.wait(0.25);
  await r.type("Checks the ower⌫⌫ner now.", 16);
  await r.click(page.getByRole("dialog").getByRole("button", { name: /retest/i }).last());
  r.mark("asked");
  await r.wait(1.3);
  return await r.end();
};

/** Aisha sends the same request once more. */
const retest: Shot = async (w) => {
  const page = await open(w.aisha, `/engagements/${w.engagement}/findings/${w.finding}`, (p) => p.getByRole("button", { name: "Record retest result" }));
  const r = await Recorder.start(page, w.stage.folder, "retest", { x: 830, y: 520 });
  await r.wait(0.5);
  await r.click(page.getByRole("button", { name: "Record retest result" }));
  await r.until(page.getByRole("dialog"));
  await r.wait(0.3);
  await r.click(page.getByRole("dialog").getByText("Fixed", { exact: true }));
  await r.click(page.getByRole("dialog").getByLabel("Notes (optional)"), { spot: [0.3, 0.35] });
  await r.type("Same request, 403.", 14);
  await r.click(page.getByRole("dialog").getByRole("button", { name: "Save result" }));
  r.mark("fixed");
  await r.wait(1);
  return await r.end();
};

/** Somebody outside the company reports another one, on the page the company has for that, and hears back. */
const vdp: Shot = async (w) => {
  const page = await visit(w.stage.browser);
  const r = await Recorder.start(page, w.stage.folder, "vdp", { x: 420, y: 560 });
  await r.wait(0.5);
  await r.click(page.getByRole("link", { name: "Report a vulnerability" }));
  const title = page.getByLabel("Title", { exact: true });
  await r.until(title);
  r.mark("form");
  // Nobody needs to see how the rest is written.
  await page.getByLabel("Description", { exact: true }).fill("Sign in and open an invoice.\nChange the number at the end of the address by one.");
  await r.click(title, { spot: [0.3, 0.5] });
  await r.type("Anyone can read other customers\u2019 invoices", 20);
  r.mark("written");
  await r.scroll(690, 0.7);
  await r.click(page.getByText("Choose a level", { exact: true }));
  await r.click(page.getByText("High", { exact: true }));
  await r.wait(0.1);
  await r.click(page.getByRole("button", { name: "Encrypt and send" }));
  await r.until(page.getByRole("heading", { name: "Report sent" }));
  r.mark("sent");
  await r.wait(1);
  answer((await page.locator("#sent .lead b, #sent .lead strong").first().textContent())!, "Thank you. We see it too, and we\u2019re fixing it now.", "--from", "Maria", "--status", "confirmed", "--severity", "high");
  await r.click(page.getByRole("link", { name: "Go to your report" }));
  await r.until(page.getByText("Thank you. We see it too"));
  r.mark("answered");
  await r.wait(1.8);
  return await r.end();
};

export const SHOTS: Record<string, Shot> = { triage, write, report, store, ticket, owner, retest, vdp };
