// Films the app:  pnpm --filter @flawtrail/video record http://localhost:3000 [shot…]
//
// Needs Flawtrail running there with fresh example data (docs/DEMO.md), because the shots
// change it: take a database of its own. A stand-in for Jira answers on localhost:3166, or
// STAND_IN, which has to be in its PLUGIN_ALLOWED_HOSTS. Signs in as the example's people
// with the SEED_ADMIN_PASSWORD in .env. The shot "vdp" needs the VDP page (README.md).
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";
import { APP_FPS, type Facts } from "../film/shot.ts";
import { jira } from "../record/jira.ts";
import { SHOTS, prepare } from "../record/story.ts";

const here = (path: string) => fileURLToPath(new URL(path, import.meta.url));
if (!process.env.SEED_ADMIN_PASSWORD) process.loadEnvFile(here("../../../.env"));
const { SEED_ADMIN_EMAIL: email, SEED_ADMIN_PASSWORD: password } = process.env;
if (!email || !password) throw new Error("Set SEED_ADMIN_EMAIL and SEED_ADMIN_PASSWORD in .env.");
const [base, ...wanted] = process.argv.slice(2);
if (!base) throw new Error("Say where Flawtrail runs, for example http://localhost:3000");
if (!["localhost", "127.0.0.1"].includes(new URL(base).hostname)) throw new Error("Only a Flawtrail on this computer: the shots change what is in it.");

const folder = here("../takes");
mkdirSync(folder, { recursive: true });
const list = `${folder}/state.json`;
/** What the film's times are made from. In the repository, unlike the pictures. */
const facts = here("../film/shots.json");
const browser = await chromium.launch({ channel: "chrome", args: ["--force-color-profile=srgb", "--font-render-hinting=none"] });
const other = await jira();
try {
  const world = await prepare({ base, browser, folder, password }, email);
  if (existsSync(list)) world.finding = (JSON.parse(readFileSync(list, "utf8")) as { finding: string }).finding;
  for (const [name, shot] of Object.entries(SHOTS)) {
    if (wanted.length && !wanted.includes(name)) continue;
    const began = performance.now();
    const taken = await shot(world);
    writeFileSync(`${folder}/${name}.json`, JSON.stringify(taken));
    writeFileSync(list, JSON.stringify({ finding: world.finding }));
    const known = existsSync(facts) ? (JSON.parse(readFileSync(facts, "utf8")) as Record<string, Facts>) : {};
    known[name] = { seconds: taken.frames.length / APP_FPS, marks: taken.marks, clicks: taken.clicks, typed: taken.typed };
    const rounded = (_: string, v: unknown) => (typeof v === "number" ? Math.round(v * 1000) / 1000 : v);
    writeFileSync(facts, `${JSON.stringify(Object.fromEntries(Object.keys(SHOTS).flatMap((s) => (known[s] ? [[s, known[s]]] : []))), rounded, 2)}\n`);
    console.log(`${name}: ${(taken.frames.length / APP_FPS).toFixed(1)} s, ${new Set(taken.frames).size} pictures, took ${Math.round((performance.now() - began) / 1000)} s`);
  }
} finally {
  await browser.close();
  await other.close();
}
