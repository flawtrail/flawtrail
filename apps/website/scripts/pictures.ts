// The pictures of the app and of finished reports on the website, and those in the README. Run it again when the
// app looks different, or has another name:
//
//   the app with example data (pnpm db:seed) and the Planning plugin, on APP;
//     for "bounty" also reports from a bug bounty in the inbox, and for "hunting"
//     the Bug bounty plugin with a few reports
//   Storybook, on STORYBOOK
//   pnpm --filter @flawtrail/website pictures [name…]
import { mkdirSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { chromium, request, type BrowserContext, type Page } from "@playwright/test";
import { OWN_SHEETS, PAPER_THEMES, SHEETS } from "../app/utils/paper.ts";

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
// Screens of plugins are frames of their own, and those are drawn at the scale of the browser, not of the context.
const SCALE = 7 / 6;
const browser = await chromium.launch({ channel: process.env.E2E_CHANNEL, args: [`--force-device-scale-factor=${SCALE}`] });

async function app() {
  const example = (name: string, at = "nordlys") => `${name}@${at}.example`;
  const admin = await request.newContext({ baseURL: APP, storageState: await signIn(SEED_ADMIN_EMAIL) });
  const { items: engagements } = await (await admin.get("/api/engagements?status=all")).json();
  const engagement = (code: string) => `/engagements/${engagements.find((e: { code: string }) => e.code === code).id}`;
  const payments = engagement("PT-26-014");
  const { items: findings } = await (await admin.get(`/api${payments}/findings`)).json();
  const { items: customers } = await (await admin.get("/api/customers")).json();
  const customer = `/customers/${customers.find((c: { key: string }) => c.key === "FJELL").id}`;
  const themes = await (await admin.get("/api/themes")).json();
  const theme = (themes.items ?? themes).find((t: { isDefault: boolean }) => t.isDefault).id;
  await admin.dispose();

  const shots = [
    { name: "finding", who: example("lars.eriksen", "fjordsecurity"), path: `${payments}/findings/${findings.find((f: { number: number }) => f.number === 1).id}` },
    { name: "triage", who: example("aisha.rahman"), path: `${engagement("PT-26-016")}/triage` },
    { name: "paths", who: example("lars.eriksen", "fjordsecurity"), path: `${payments}/paths` },
    { name: "report", who: example("ingrid.solberg"), path: `${payments}/report`, settle: 3500 },
    { name: "theme", who: SEED_ADMIN_EMAIL, path: `/settings/themes/${theme}`, settle: 3500 },
    { name: "owner", who: example("maria.haugen"), path: "/" },
    { name: "retests", who: example("ingrid.solberg"), path: "/retests" },
    { name: "customers", who: example("ingrid.solberg"), path: customer },
    { name: "bounty", who: SEED_ADMIN_EMAIL, path: "/inbox" },
    { name: "hunting", who: SEED_ADMIN_EMAIL, path: "/plugins/bounty/reports", settle: 2500 },
    { name: "insights", who: example("ingrid.solberg"), path: "/insights" },
    { name: "planner", who: example("ingrid.solberg"), path: "/plugins/planner/planning", settle: 2500 },
  ].filter((s) => wanted(s.name));

  for (const shot of shots) {
    const storageState = await signIn(shot.who);
    await Promise.all((["light", "dark"] as const).map(async (colorScheme) => {
      const context = await browser.newContext({ baseURL: APP, storageState, colorScheme, viewport: { width: 1440, height: 900 }, deviceScaleFactor: SCALE, locale: "en-GB", timezoneId: "Europe/Oslo" });
      const page = await context.newPage();
      await page.goto(shot.path);
      await page.locator("html[data-hydrated]").waitFor({ state: "attached" });
      await page.waitForTimeout(shot.settle ?? 1500);
      await save(context, page, `${shot.name}-${colorScheme}`, 80);
      await context.close();
    }));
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
  for (const theme of PAPER_THEMES) {
    let open = "";
    for (const sheet of [...SHEETS, ...OWN_SHEETS.filter((s) => s.of === theme.key)]) {
      const story = "story" in sheet ? sheet.story : "sample";
      if (story !== open) {
        await page.goto(`${STORYBOOK}/iframe.html?id=document-paged-document--${story}&viewMode=story&args=preset:${theme.key};cover:${theme.cover};draft:!false`);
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

if (wanted("paper")) await paper();
if (wanted("readme")) await readme();
if (!only.length || only.some((n) => n !== "paper" && n !== "readme")) await app();
await browser.close();
