import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { type Browser, type Page } from "playwright-core";
import { SHARP, VIEW } from "../film/shot.ts";

// The page where people outside the company report a vulnerability is a program of its own,
// github.com/flawtrail/vdp. It is filmed as it is, with the invented power company it has
// among its examples, and the company answers with the program that comes with it.

/** Where the company's keys and reports are: the folder that `pnpm dev nordlys` prints when it starts the page. */
const DESK = process.env.VDP_DESK ?? fileURLToPath(new URL("../../../../flawtrail-vdp/data/dev-nordlys-8470/desk", import.meta.url));

/** The front page, in the browser of somebody who isn't signed in anywhere. */
export async function visit(browser: Browser, size = { viewport: VIEW, deviceScaleFactor: SHARP }): Promise<Page> {
  const { address } = JSON.parse(readFileSync(`${DESK}/keys.json`, "utf8")) as { address: string };
  const page = await (await browser.newContext({ ...size, locale: "en-GB", timezoneId: "Europe/Oslo", colorScheme: "light" })).newPage();
  await page.clock.install();
  await page.goto(`${address}/en`);
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(500);
  return page;
}
/** The company fetches the report, opens it and replies. */
export function answer(number: string, text: string, ...options: string[]): void {
  const desk = (...words: string[]) => execFileSync(process.execPath, [`${DESK}/../../../src/desk/main.ts`, ...words, "--desk", DESK], { stdio: ["ignore", "ignore", "inherit"] });
  desk("fetch");
  desk("reply", number, text, ...options);
}
