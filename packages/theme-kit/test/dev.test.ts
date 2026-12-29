import type { ChildProcess } from "node:child_process";
import { cpSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import type { DevState } from "../src/commands/dev";
import { chrome, closeChrome } from "../src/chrome";
import { devPage, emptyFolder, hasChrome, inPackage } from "./kit";

const folder = join(emptyFolder(), "mossgate");
let running: ChildProcess;
let url = "";
const state = async (): Promise<DevState> => (await fetch(`${url}api/state`)).json() as Promise<DevState>;
const change = (file: string, from: string, to: string): void => {
  const path = join(folder, file);
  const old = readFileSync(path, "utf8");
  expect(old).toContain(from);
  writeFileSync(path, old.replace(from, to));
};
const later = { timeout: 15_000, interval: 100 };

beforeAll(async () => {
  cpSync(inPackage("test/mossgate"), folder, { recursive: true });
  ({ url, running } = await devPage([folder]));
}, 30_000);
afterAll(async () => {
  running?.kill();
  await closeChrome();
});

it("follows what is saved, and keeps the last one that worked", async () => {
  expect(await state()).toMatchObject({ name: "Mossgate", behind: false, problems: [], components: { overrides: ["severity-summary"], own: ["key-figure"] } });
  const primary = async () => ((await (await fetch(`${url}api/report?sample=0`)).json()) as { report: { tokens: { colors: { primary: string } } } }).report.tokens.colors.primary;

  change("theme.json", '"primary": "#3d5a2a"', '"primary": "#2a3d5a"');
  await vi.waitFor(async () => expect(await primary()).toBe("#2a3d5a"), later);

  change("components/severity-summary.vue", "</strong>", "</b>");
  await vi.waitFor(async () => expect(await state()).toMatchObject({ behind: true, problems: expect.arrayContaining([expect.objectContaining({ file: "components/severity-summary.vue", line: 5 })]) }), later);
  expect(await primary()).toBe("#2a3d5a");

  change("components/severity-summary.vue", "</b>", "</strong>");
  await vi.waitFor(async () => expect(await state()).toMatchObject({ behind: false, problems: [] }), later);
}, 60_000);

it("gives the pictures of the theme and of the made-up reports, and nothing else", async () => {
  const logo = await fetch(`${url}api/assets/logo`);
  expect(logo.headers.get("content-type")).toBe("image/svg+xml");
  expect(logo.headers.get("content-security-policy")).toContain("sandbox");
  for (const id of ["nothing", "..%2Ftheme.json", "theme.json"]) expect((await fetch(`${url}api/assets/${id}`)).status).toBe(404);
});

it("has a key in its address for an editor, another one each time, and none otherwise", async () => {
  expect(url).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/$/);
  const keys = [];
  for (let i = 0; i < 2; i++) {
    const { url, running } = await devPage([folder, "--in-editor"]);
    keys.push(/^http:\/\/127\.0\.0\.1:\d+\/\?key=([0-9a-f]{32})$/.exec(url)?.[1]);
    expect((await fetch(url)).status).toBe(200);
    running.kill();
  }
  expect(keys[0]).toBeDefined();
  expect(keys[1]).not.toBe(keys[0]);
}, 30_000);

it.skipIf(!hasChrome)("is light or dark as its address says, and has a button for that when it doesn't", async () => {
  const page = await (await chrome()).newPage();
  const colours = () => page.evaluate(() => (document.documentElement.classList.contains("dark") ? "dark" : "light"));
  const button = () => page.$('button[aria-label^="Use "]');
  await page.emulateMediaFeatures([{ name: "prefers-color-scheme", value: "light" }]);
  await page.goto(url);
  await page.waitForSelector("header h1");
  expect([await colours(), !!(await button())]).toEqual(["light", true]);

  await page.goto("about:blank");
  await page.goto(`${url}#dark`);
  await page.waitForSelector("header h1");
  expect([await colours(), !!(await button())]).toEqual(["dark", false]);
  const goTo = (hash: string) => page.evaluate((h) => new Promise<void>((done) => (addEventListener("hashchange", () => setTimeout(done), { once: true }), (location.hash = h))), hash);
  // A link in the report leads somewhere else in it, and says nothing about colours.
  await goTo("#finding-1");
  expect(await colours()).toBe("dark");
  await goTo("#light");
  expect([await colours(), !!(await button())]).toEqual(["light", false]);
  await page.close();
}, 60_000);

it.skipIf(!hasChrome)("leaves the reader at the same line when something is saved", async () => {
  const page = await (await chrome()).newPage();
  await page.goto(url);
  await page.waitForSelector(".sk-paged > .sk-page:nth-child(3)");
  const place = () => page.$eval('[aria-label="The report"]', (el) => Math.round(el.scrollTop));
  const colour = () => page.$eval(".sk-paged > .sk-page", (el) => getComputedStyle(el).getPropertyValue("--d-primary").trim());
  await page.$eval('[aria-label="The report"]', (el) => (el.scrollTop = 230));
  const before = await colour();
  expect([await place(), before]).toEqual([230, expect.stringMatching(/^#/)]);
  change("theme.json", `"primary": "${before}"`, '"primary": "#5a2a3d"');
  await vi.waitFor(async () => expect(await colour()).toBe("#5a2a3d"), later);
  // The pages are laid out once more after that.
  await page.waitForNetworkIdle();
  await page.evaluate(() => new Promise((done) => setTimeout(done, 500)));
  expect(await place()).toBe(230);
  await page.close();
}, 30_000);
