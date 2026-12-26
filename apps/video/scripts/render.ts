// Makes the film:  pnpm --filter @flawtrail/video render [film | pictures | moment…]
//
// Without a word after it: the film, with a still for before it plays, and the pictures,
// put where they are used. "film" and "pictures" make only those. With moments, such as
// 12.5 for twelve and a half seconds from the start: only pictures of those, in out/, to
// look at. The app has to be filmed before (record.ts).
//
// Uses the Chrome in BROWSER, or Remotion's own, which it downloads the first time.
import { execFileSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { bundle } from "@remotion/bundler";
import { getCompositions, openBrowser, renderMedia, renderStill } from "@remotion/renderer";
import { PICTURES } from "../film/pictures.ts";
import { BEAT, FPS, PAGES_FROM } from "../film/time.ts";
import { addSound } from "./sound.ts";

const here = (path: string) => fileURLToPath(new URL(path, import.meta.url));
const wanted = process.argv.slice(2);
/** Seen before it plays: pages of reports. */
const POSTER = ((PAGES_FROM + 0.95) * BEAT) / FPS;

mkdirSync(here("../out"), { recursive: true });
const serveUrl = await bundle({ entryPoint: here("../src/index.ts"), publicDir: here("../dist"), outDir: here("../.remotion") });
const browser = { browserExecutable: process.env.BROWSER || null, chromeMode: "headless-shell" as const, logLevel: "warn" as const };
const common = { serveUrl, ...browser, timeoutInMilliseconds: 120_000 };
const all = await getCompositions(serveUrl, common);
const composition = all.find((c) => c.id === "film")!;
const WEBSITE = "../../website/public";

const still = (seconds: number, name: string, puppeteerInstance?: Awaited<ReturnType<typeof openBrowser>>) =>
  renderStill({ ...common, puppeteerInstance, composition, frame: Math.round(seconds * FPS), output: here(`../out/${name}`), imageFormat: name.endsWith("webp") ? "webp" : "png" });

/** For the website and the networks, which each want a size of their own. */
async function pictures() {
  const to = (name: string) => here(name === "shore" ? `${WEBSITE}/shore.webp` : `../../../brand/social/${name}.png`);
  const names = Object.keys(PICTURES);
  // A few at a time: each opens a page of its own.
  await Promise.all([0, 1, 2].map(async (n) => {
    for (const id of names.filter((_, i) => i % 3 === n)) await renderStill({ ...common, composition: all.find((c) => c.id === id)!, output: to(id), imageFormat: to(id).endsWith("webp") ? "webp" : "png" });
  }));
  cpSync(to("link"), here(`${WEBSITE}/social.png`));
}

/** In parts, one after the other, so that one can also be made again alone: "film 2" makes the second and joins them. */
const PARTS = 6;
const part = (n: number) => here(`../out/film-${n}.mp4`);
async function film(only?: number) {
  for (let n = 1; n <= PARTS; n++) if (!only || n === only) await filmPart(n);
  const parts = Array.from({ length: PARTS }, (_, i) => part(i + 1));
  if (!parts.every((p) => existsSync(p))) return;
  writeFileSync(here("../out/parts.txt"), parts.map((p) => `file '${p.replaceAll("\\", "/")}'\n`).join(""));
  execFileSync("ffmpeg", ["-v", "error", "-y", "-f", "concat", "-safe", "0", "-i", here("../out/parts.txt"), "-c", "copy", here("../out/silent.mp4")]);
  await still(POSTER, "film.webp");
  mkdirSync(here(`${WEBSITE}/film`), { recursive: true });
  cpSync(here("../out/film.webp"), here(`${WEBSITE}/film/film.webp`));
  addSound();
}

async function filmPart(n: number) {
  // Windows may not let go of the last one at once.
  rmSync(part(n), { force: true, maxRetries: 5, retryDelay: 500 });
  const first = (i: number) => Math.round((composition.durationInFrames * i) / PARTS);
  await renderMedia({
    ...common,
    composition,
    codec: "h264",
    frameRange: [first(n - 1), first(n) - 1],
    // Text and flat colours stay sharp at a small size.
    crf: 25,
    x264Preset: "slow",
    pixelFormat: "yuv420p",
    colorSpace: "bt709",
    imageFormat: "png",
    muted: true,
    outputLocation: part(n),
  });
  console.log(`Part ${n} of ${PARTS}`);
}

if (wanted[0] === "pictures") await pictures();
else if (wanted[0] === "film") await film(Number(wanted[1]) || undefined);
else if (wanted.length) {
  const one = await openBrowser("chrome", { ...browser });
  for (const t of wanted) await still(Number(t), `${Number(t).toFixed(2).padStart(5, "0")}.png`, one);
  await one.close({ silent: true });
} else {
  await film();
  await pictures();
}
