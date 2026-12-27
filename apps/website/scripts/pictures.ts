// The pictures of the app and of finished reports on the website, and those in the README. Run it again when the
// app looks different, or has another name:
//
//   a copy of the app with example data (pnpm db:seed) on APP, started with
//     PLUGIN_ALLOWED_HOSTS=localhost:3166. What else the pictures need is put in by stage.ts
//   Storybook, on STORYBOOK, for "paper"
//   pnpm --filter @flawtrail/website pictures [name…]
//
// Without names it makes all of them. "thumbs" makes the small covers from the large ones, and the
// name of a report theme (stripes) makes the pictures of that one.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { chromium, request, type APIRequestContext, type BrowserContext, type Locator, type Page } from "@playwright/test";
import { OWN_SHEETS, PAPER_THEMES, SHEETS, THUMB } from "../app/utils/paper.ts";
import { CUTS, PICTURE_SCALE as SCALE, SCREEN } from "../app/utils/pictures.ts";
import { PHISHING, stage } from "./stage.ts";

const { APP = "http://localhost:3000", STORYBOOK = "http://localhost:6006", SEED_ADMIN_EMAIL = "", SEED_ADMIN_PASSWORD = "" } = process.env;
const only = process.argv.slice(2);
const OUT = new URL("../public/pictures/", import.meta.url);
mkdirSync(OUT, { recursive: true });

async function signIn(email: string) {
  const api = await request.newContext({ baseURL: APP, extraHTTPHeaders: { origin: APP } });
  const res = await api.post("/api/auth/login", { data: { email, password: SEED_ADMIN_PASSWORD } });
  if (!res.ok()) throw new Error(`${email} can't sign in: ${res.status()}. Is it the example data, with the password in .env?`);
  const state = await api.storageState();
  await api.dispose();
  return state;
}

/** Straight to WebP, which Playwright can't do itself. */
async function save(context: BrowserContext, page: Page, name: string, quality: number, clip?: { x: number; y: number; width: number; height: number; scale: number }) {
  const cdp = await context.newCDPSession(page);
  const { data } = await cdp.send("Page.captureScreenshot", { format: "webp", quality, ...(clip && { clip, captureBeyondViewport: true }) });
  writeFileSync(new URL(`${name}.webp`, OUT), Buffer.from(data, "base64"));
  console.log(name);
}

const wanted = (name: string) => !only.length || only.includes(name);
const themes = wanted("paper") ? PAPER_THEMES : PAPER_THEMES.filter((t) => only.includes(t.key));
// Screens of plugins are frames of their own, and those are drawn at the scale of the browser, not of the context.
const browser = await chromium.launch({ channel: process.env.E2E_CHANNEL, args: [`--force-device-scale-factor=${SCALE}`] });

/** For a cut from far down on a page. */
const TALL = { width: SCREEN[0], height: 1800 };

interface Shot {
  name: string;
  /** Whose screen it is, by email address. */
  who: string;
  path: string;
  /** What they read Flawtrail in, when that isn't English. */
  language?: string;
  /** What is done before the picture is taken. For a cut it says where its left top corner is. */
  then?: (page: Page) => Promise<{ x: number; y: number } | void>;
  settle?: number;
  viewport?: { width: number; height: number };
}

async function app() {
  const example = (name: string, at = "nordlys") => `${name}@${at}.example`;
  const [lars, aisha, ingrid, sofie] = [example("lars.eriksen", "fjordsecurity"), example("aisha.rahman"), example("ingrid.solberg"), example("sofie.lund", "fjordsecurity")];
  const [admin, lead] = await Promise.all([SEED_ADMIN_EMAIL, ingrid].map(async (email) => request.newContext({ baseURL: APP, storageState: await signIn(email), extraHTTPHeaders: { origin: APP } }))) as [APIRequestContext, APIRequestContext];
  const { portal, old, payments, meter, numbered, get, close } = await stage(admin, lead);
  const findingOf = async (engagement: string, n: number) => (await get(`/api/engagements/${engagement}/findings`)).items.find((f: { number: number }) => f.number === n).id as string;
  const { items: customers } = await get("/api/customers");
  const themes = await get("/api/themes");
  const theme = (themes.items ?? themes).find((t: { isDefault: boolean }) => t.isDefault).id;

  const askedBy = async (name: string) => (await get("/api/test-requests?side=team")).items.find((a: { askedBy: string }) => a.askedBy === name).id as string;
  const [maria, erik] = [await askedBy("Maria Haugen"), await askedBy("Erik Dahl")];

  /** Something the team did, for whoever asks "was that you?" */
  const worked = (await get(`/api/engagements/${payments}/log`)).items.find((e: { tool: string }) => e.tool === "testssl.sh") as { startedAt: string };

  /** Where something is on the page, with some room around it. */
  const at = async (place: Locator, room = 0) => {
    await place.first().scrollIntoViewIfNeeded();
    const box = (await place.first().boundingBox())!;
    const scrolled = await place.page().evaluate(() => scrollY);
    return { x: box.x - room, y: box.y + scrolled - room };
  };
  /** The same page on the screen of somebody else, who presses a text in it. */
  const joined = async (page: Page, who: string, text: string) => {
    const context = await browser.newContext({ baseURL: APP, storageState: await signIn(who) });
    page.once("close", () => void context.close());
    const other = await context.newPage();
    await other.goto(page.url());
    await other.locator("html[data-hydrated]").waitFor({ state: "attached" });
    await page.getByText(text).waitFor();
    await other.waitForTimeout(2500);
    await other.getByText(text).click();
    await page.waitForTimeout(1000);
  };

  const shots: Shot[] = ([
    { name: "finding", who: lars, path: `/engagements/${payments}/findings/${await findingOf(payments, 1)}` },
    {
      name: "together", who: sofie, path: `/engagements/${payments}/findings/${await findingOf(payments, 3)}`,
      then: (page) => joined(page, lars, "Everyone with read access to the payment logs"),
    },
    { name: "triage", who: aisha, path: `/engagements/${meter}/triage` },
    { name: "paths", who: lars, path: `/engagements/${payments}/paths` },
    { name: "report", who: ingrid, path: `/engagements/${payments}/report`, settle: 3500 },
    { name: "theme", who: SEED_ADMIN_EMAIL, path: `/settings/themes/${theme}`, settle: 3500 },
    { name: "owner", who: example("maria.haugen"), path: "/" },
    { name: "owner-nb", who: example("maria.haugen"), path: "/", language: "nb" },
    { name: "asking", who: ingrid, path: `/engagements?status=asked&ask=${maria}` },
    {
      name: "plan", who: ingrid, path: `/engagements?status=asked&ask=${maria}`, viewport: TALL,
      then: async (page) => {
        const request = page.getByRole("article", { name: "Customer portal" }).filter({ visible: true });
        await request.getByLabel("Test window").click();
        const calendar = page.getByRole("dialog", { name: "Test window" });
        await calendar.getByLabel("Start date").fill("2027-02-08");
        await calendar.getByLabel("End date").fill("2027-02-19");
        await calendar.getByRole("button", { name: "Apply" }).click();
        await request.getByRole("combobox", { name: "Lead" }).click();
        await page.getByRole("option", { name: /Aisha Rahman/ }).click();
        for (const name of ["Jonas Berg", "Sofie Lund"]) {
          await request.getByRole("button", { name: "Add", exact: true }).click();
          await page.getByRole("button", { name: new RegExp(`${name}.*Free`) }).click();
        }
        const form = await at(request.locator("form"));
        return { x: form.x - 22, y: form.y - 20 };
      },
    },
    {
      name: "waits", who: example("erik.dahl"), path: `/ask/${erik}`, viewport: { width: 720, height: 1100 },
      then: async (page) => {
        await page.getByLabel("Your answer").fill("The test environment, from 15 February. Production gets them in March.");
        await page.getByLabel("Your answer").blur();
        return at(page.getByText("Waits for you", { exact: true }), 22);
      },
    },
    { name: "locked", who: ingrid, path: `/engagements/${old}`, viewport: { width: 860, height: 900 }, then: async () => ({ x: 0, y: 64 }) },
    { name: "retests", who: ingrid, path: "/retests" },
    { name: "customers", who: ingrid, path: `/customers/${customers.find((c: { key: string }) => c.key === "FJELL").id}` },
    { name: "bounty", who: SEED_ADMIN_EMAIL, path: "/inbox" },
    { name: "hunting", who: SEED_ADMIN_EMAIL, path: "/plugins/bounty/reports", settle: 2500 },
    { name: "insights", who: ingrid, path: "/insights" },
    { name: "planner", who: ingrid, path: "/plugins/planner/planning", settle: 2500 },
    { name: "log", who: aisha, path: `/engagements/${meter}/journal?view=log` },
    {
      name: "asked", who: lars, path: `/engagements/${payments}/journal?view=log`,
      then: async (page) => {
        await page.getByRole("button", { name: "Was this us?" }).click();
        const box = page.getByRole("dialog", { name: "Was this us?" });
        await box.getByLabel("Day").click();
        const calendar = page.getByRole("dialog", { name: "Day" });
        await calendar.getByLabel("Date").fill(worked.startedAt.slice(0, 10));
        await calendar.getByRole("button", { name: "Apply" }).click();
        await box.getByLabel("Time", { exact: true }).fill("13:35");
        await box.getByRole("button", { name: "Look in the log" }).click();
        await box.getByRole("heading", { name: "We were working then" }).waitFor();
        return at(box);
      },
    },
    {
      name: "jira", who: example("maria.haugen"), path: `/findings/${numbered(1)}`, viewport: TALL,
      then: async (page) => {
        const panel = await at(page.getByRole("region", { name: "Jira" }));
        return { x: panel.x - 20, y: panel.y - 242 };
      },
    },
    { name: "matrix", who: ingrid, path: `/engagements/${portal}/plugins/attack/matrix`, settle: 2500, viewport: { width: 900, height: 1000 }, then: (page) => at(page.locator("iframe")) },
    {
      name: "scanners", who: SEED_ADMIN_EMAIL, path: "/settings/plugins/scanners/formats", settle: 2500, viewport: { width: 1110, height: 1400 },
      then: async (page) => {
        const frame = 'iframe[title^="Your own CSV formats"]';
        await page.frameLocator(frame).locator("#file").setInputFiles({ name: "phishing-test.csv", mimeType: "text/csv", buffer: Buffer.from(PHISHING) });
        await page.waitForTimeout(1200);
        const { x, y } = await at(page.locator(frame));
        return { x, y: y + 34 };
      },
    },
    {
      name: "permissions", who: SEED_ADMIN_EMAIL, path: "/settings/plugins?tab=browse", viewport: { width: 520, height: 800 },
      then: async (page) => {
        await page.getByRole("button", { name: "Look at GitHub Issues" }).click();
        await page.waitForTimeout(1200);
        return at(page.getByRole("dialog"));
      },
    },
    {
      name: "share", who: ingrid, path: `/engagements/${portal}/report`, settle: 3500,
      then: async (page) => {
        const versions = page.getByRole("button", { name: "Delivered versions" });
        if ((await versions.getAttribute("aria-pressed")) !== "true") await versions.click();
        await page.getByRole("button", { name: /^Share by link: version/ }).first().click();
        const box = page.getByRole("dialog", { name: /by link$/ });
        await box.getByLabel("Who it is for").fill("Nora Vik, auditor");
        await box.getByRole("button", { name: "Make the link" }).click();
        await page.waitForTimeout(1500);
        // The links of earlier pictures are left out, and so is the address of this copy.
        await box.locator("li").evaluateAll((all) => all.slice(1).forEach((el) => el.remove()));
        await box.locator("code").first().evaluate((el, from) => { el.textContent = el.textContent!.replace(from, "https://pentest.nordlys.example"); }, APP);
        await box.getByText("The link for").scrollIntoViewIfNeeded();
        return at(box);
      },
    },
    { name: "password", who: ingrid, path: `/engagements/${payments}/settings`, viewport: { width: 720, height: 1800 }, then: (page) => at(page.locator("#pdf-password")) },
  ] satisfies Shot[]).filter((s) => wanted(s.name));

  for (const shot of shots) {
    const storageState = await signIn(shot.who);
    // The side menu is folded away.
    storageState.cookies.push({ name: "sk-sidebar", value: "closed", domain: new URL(APP).hostname, path: "/", expires: -1, httpOnly: false, secure: false, sameSite: "Lax" });
    for (const colorScheme of ["light", "dark"] as const) {
      const context = await browser.newContext({ baseURL: APP, storageState, colorScheme, viewport: shot.viewport ?? { width: SCREEN[0], height: SCREEN[1] }, deviceScaleFactor: SCALE, locale: "en-GB", timezoneId: "Europe/Oslo", reducedMotion: "reduce" });
      const page = await context.newPage();
      const reads = (locale: string | null) => context.request.patch("/api/account", { data: { locale }, headers: { origin: APP } });
      if (shot.language) await reads(shot.language);
      await page.goto(shot.path);
      await page.locator("html[data-hydrated]").waitFor({ state: "attached" });
      // A box is cut out along its edges, and the page puts its own round corners on the picture.
      await page.addStyleTag({ content: "nuxt-devtools-frame { display: none !important } [role=dialog], #pdf-password { border-radius: 0 !important; box-shadow: none !important; border-color: transparent !important }" });
      await page.waitForTimeout(shot.settle ?? 1500);
      const from = await shot.then?.(page);
      const cut = CUTS[shot.name as keyof typeof CUTS];
      await save(context, page, `${shot.name}-${colorScheme}`, 80, cut && from ? { ...from, width: cut[0], height: cut[1], scale: 1 } : undefined);
      if (shot.language) await reads(null);
      await context.close();
    }
  }
  await close();
  await Promise.all([admin.dispose(), lead.dispose()]);
}

/** The page where somebody lets the command line tool in. The app isn't told anything about that tool first: it introduces itself. */
async function connect() {
  const headers = { origin: APP };
  const admin = await request.newContext({ baseURL: APP, storageState: await signIn(SEED_ADMIN_EMAIL), extraHTTPHeaders: headers });
  await admin.patch("/api/agents/connections", { data: { everybody: true } });
  const back = "http://127.0.0.1/callback";
  const { client_id } = await (await admin.post("/api/oauth/register", { data: { client_name: "Flawtrail command line", redirect_uris: [back] } })).json();
  await admin.dispose();
  const asked = new URLSearchParams({ response_type: "code", client_id, redirect_uri: back, code_challenge: "A".repeat(43), code_challenge_method: "S256", resource: `${APP}/api/v1`, scope: "read submit direct", state: "picture" });
  const storageState = await signIn("jonas.berg@nordlys.example");
  for (const colorScheme of ["light", "dark"] as const) {
    const context = await browser.newContext({ baseURL: APP, storageState, colorScheme, viewport: { width: 520, height: 1500 }, deviceScaleFactor: SCALE, locale: "en-GB", reducedMotion: "reduce" });
    const page = await context.newPage();
    await page.goto(`/oauth/authorize?${asked}`);
    await page.locator("html[data-hydrated]").waitFor({ state: "attached" });
    await page.getByRole("group", { name: "Engagements it can reach" }).locator("label").first().click();
    await page.getByText("Write in my name", { exact: true }).click();
    await page.mouse.move(0, 0);
    await page.waitForTimeout(600);
    const from = (await page.getByText("What it can reach").first().boundingBox())!;
    await save(context, page, `connect-${colorScheme}`, 80, { x: from.x - 22, y: from.y - 20, width: CUTS.connect[0], height: CUTS.connect[1], scale: 1 });
    await context.close();
  }
}

/** The four in the README, as PNG for GitHub. */
async function readme() {
  const api = await request.newContext({ baseURL: APP, storageState: await signIn(SEED_ADMIN_EMAIL) });
  const { items } = await (await api.get("/api/engagements?status=all")).json();
  const engagement = (code: string) => `/engagements/${items.find((e: { code: string }) => e.code === code).id}`;
  const { items: findings } = await (await api.get(`/api${engagement("PT-26-011")}/findings`)).json();
  const finding = `${engagement("PT-26-011")}/findings/${findings.find((f: { number: number }) => f.number === 1).id}`;
  await api.dispose();
  const shots = [
    { name: "finding", who: SEED_ADMIN_EMAIL, path: finding },
    { name: "finding-dark", who: SEED_ADMIN_EMAIL, path: finding, colorScheme: "dark" as const },
    { name: "report", who: SEED_ADMIN_EMAIL, path: `${engagement("PT-26-014")}/report` },
    { name: "owner", who: "maria.haugen@nordlys.example", path: "/" },
  ];
  await Promise.all(shots.map(async ({ name, who, path, colorScheme }) => {
    const context = await browser.newContext({ baseURL: APP, storageState: await signIn(who), colorScheme, viewport: { width: 1440, height: 900 }, locale: "en-GB", timezoneId: "Europe/Oslo" });
    const page = await context.newPage();
    await page.goto(path);
    await page.locator("html[data-hydrated]").waitFor({ state: "attached" });
    await page.waitForTimeout(3500);
    await page.screenshot({ path: fileURLToPath(new URL(`../../../docs/images/${name}.png`, import.meta.url)) });
    console.log(`docs/images/${name}.png`);
    await context.close();
  }));
}

/** The sample report under each theme: the pages that differ the most. */
async function paper() {
  const context = await browser.newContext({ viewport: { width: 1000, height: 1200 }, deviceScaleFactor: 1 });
  const page = await context.newPage();
  const pages = page.locator(".sk-page:visible");
  for (const theme of themes) {
    let open = "";
    for (const sheet of [...SHEETS, ...OWN_SHEETS.filter((s) => s.of === theme.key)]) {
      const story = "story" in sheet ? sheet.story : "sample";
      if (story !== open) {
        await page.goto(`${STORYBOOK}/iframe.html?id=document-paged-document--${story}&viewMode=story&args=theme:${theme.key};cover:${theme.cover};draft:!false`);
        await page.getByTestId("paged-info").filter({ hasText: "pages in" }).waitFor();
        open = story;
      }
      const at = "says" in sheet ? pages.filter({ hasText: sheet.says }).first() : pages.first();
      const box = (await at.boundingBox())!;
      await save(context, page, `paper-${theme.key}-${sheet.key}`, 82, { ...box, scale: 720 / box.width / SCALE });
    }
  }
  await context.close();
}

/** A picture that is there already, in another size. */
async function resized(from: URL, type: string, names: string[], { width, height, scale = 1 }: { width: number; height: number; scale?: number }) {
  const context = await browser.newContext({ viewport: { width: 1000, height: 1300 }, deviceScaleFactor: SCALE });
  const page = await context.newPage();
  await page.setContent(`<body style="margin:0"><img src="data:image/${type};base64,${readFileSync(from).toString("base64")}" width="${width}" height="${height}" style="display:block">`);
  await page.locator("img").evaluate((img: HTMLImageElement) => img.decode());
  for (const name of names) await save(context, page, name, 80, { x: 0, y: 0, width, height, scale });
  await context.close();
}

/** The covers again, as small as they are chosen by. */
async function thumbs() {
  for (const { key } of wanted("thumbs") ? PAPER_THEMES : themes) await resized(new URL(`paper-${key}-cover.webp`, OUT), "webp", [`paper-${key}-thumb`], { ...THUMB, scale: 1 / SCALE });
}

/** A page of a report, as the plugin shows it on its own page. */
const attack = () => resized(new URL("../../../plugins/attack/screenshots/report.png", import.meta.url), "png", ["attack-light", "attack-dark"], { width: CUTS.attack[0], height: CUTS.attack[1] });

if (themes.length) await paper();
if (themes.length || wanted("thumbs")) await thumbs();
if (wanted("attack")) await attack();
if (wanted("connect")) await connect();
if (wanted("readme")) await readme();
if (!only.length || only.some((n) => !["paper", "thumbs", "attack", "connect", "readme", ...PAPER_THEMES.map((t) => t.key as string)].includes(n))) await app();
await browser.close();
