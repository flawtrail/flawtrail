// Makes the logo that moves: `node brand/animate.ts` writes the SVGs and the styles
// of ProductMark, and with "webp" also the pictures for places that take no SVG
// (needs Chrome and ffmpeg).
// The finding goes up the trail and leaves the F behind it. Then its dot turns
// amber while it is being fixed, and green once somebody has tested the fix.
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const here = (path: string) => fileURLToPath(new URL(path, import.meta.url));

/** The way of the dot, from the foot of the F to where it stays: up 6, a quarter of a circle, 12.2 to the right. */
const UP = 6;
const ARC = (Math.PI / 2) * 12;
const WAY = UP + ARC + 12.2;
const STEM = 22 + ARC + 15;
function placeAt(d: number): [number, number] {
  if (d <= UP) return [11, 42 - d];
  if (d >= UP + ARC) return [23 + d - UP - ARC, 24];
  const a = (d - UP) / 12;
  return [23 - 12 * Math.cos(a), 36 - 12 * Math.sin(a)];
}
const ease = (x: number) => (x < 0.5 ? 4 * x ** 3 : 1 - (-2 * x + 2) ** 3 / 2);
const n = (x: number) => String(+x.toFixed(2));

const STEPS = 24;
/** Keyframes of the drawing, between two moments of the whole (0 to 100). As points on the way, so that every browser does the same. */
export function drawing(from: number, to: number) {
  const steps = Array.from({ length: STEPS + 1 }, (_, i) => i / STEPS);
  const at = (x: number) => `${n(from + (to - from) * x)}%`;
  return {
    dot: steps.map((x) => { const [px, py] = placeAt(WAY * ease(x)); return `${at(x)}{transform:translate(${n(px - 35.2)}px,${n(py - 24)}px)}`; }).join(""),
    // Both are drawn behind the dot. The arm is shorter than the way, so it ends by itself.
    arm: steps.map((x) => `${at(x)}{stroke-dashoffset:${n(WAY * (1 - ease(x)))}}`).join(""),
    stem: steps.map((x) => `${at(x)}{stroke-dashoffset:${n(STEM * (1 - ease(x)))}}`).join(""),
  };
}

const SECONDS = 8;
const p = (s: number) => `${n((s / SECONDS) * 100)}%`;
const DRAWN = 1.25;
const FIXING = 2.9;
const FIXED = 4.5;
const GONE = 7.5;

interface Look { file: string; source: string; found: string; fixing: string; fixed: string }
const LOOKS: Look[] = [
  { file: "logo-animated-light", source: "logo-light", found: "#db4439", fixing: "#f0a830", fixed: "#0e9a6b" },
  { file: "logo-animated-dark", source: "logo-dark", found: "#ec6659", fixing: "#f0b85a", fixed: "#4fd1a5" },
  { file: "mark-animated-light", source: "mark-light", found: "#db4439", fixing: "#f0a830", fixed: "#0e9a6b" },
  { file: "mark-animated-dark", source: "mark-dark", found: "#ec6659", fixing: "#f0b85a", fixed: "#4fd1a5" },
];

function animated(look: Look): string {
  const svg = readFileSync(here(`logo/${look.source}.svg`), "utf8");
  const viewBox = /viewBox="([^"]+)"/.exec(svg)![1]!;
  const colour = /stroke="([^"]+)"/.exec(svg)![1]!;
  const name = /<path (transform="[^"]+" )(d="[^"]+")([^>]*)\/>/.exec(svg);
  const k = drawing((0.2 / SECONDS) * 100, (DRAWN / SECONDS) * 100);
  const css = `
.ft{animation:${SECONDS}s linear infinite both}
.ft-all{animation-name:ft-all}.ft-stem{stroke-dasharray:${n(STEM)} 99;animation-name:ft-stem}.ft-arm{stroke-dasharray:${n(WAY)} 99;animation-name:ft-arm}
.ft-way{animation-name:ft-way}.ft-dot{animation-name:ft-dot;transform-origin:35.2px 24px}
.ft-ring{transform-origin:35.2px 24px;fill:none;stroke-width:1.6;opacity:0}.ft-one{stroke:var(--fixing);animation-name:ft-one}.ft-two{stroke:var(--fixed);animation-name:ft-two}
.ft-name{animation-name:ft-name}
@keyframes ft-all{0%,${p(GONE)}{opacity:1}${p(GONE + 0.4)},to{opacity:0}}
@keyframes ft-stem{0%{stroke-dashoffset:${n(STEM)}}${k.stem}to{stroke-dashoffset:0}}
@keyframes ft-arm{0%{stroke-dashoffset:${n(WAY)}}${k.arm}to{stroke-dashoffset:0}}
@keyframes ft-way{0%{transform:translate(-24.2px,18px)}${k.dot}to{transform:none}}
@keyframes ft-dot{0%{transform:scale(0);fill:var(--found)}${p(0.2)},${p(FIXING)}{transform:scale(1);fill:var(--found)}${p(FIXING + 0.3)},${p(FIXED)}{fill:var(--fixing)}${p(FIXED + 0.3)},to{transform:scale(1);fill:var(--fixed)}}
@keyframes ft-one{0%,${p(FIXING)}{transform:scale(1);opacity:0}${p(FIXING + 0.04)}{transform:scale(1);opacity:.7}${p(FIXING + 0.7)},to{transform:scale(1.8);opacity:0}}
@keyframes ft-two{0%,${p(FIXED)}{transform:scale(1);opacity:0}${p(FIXED + 0.04)}{transform:scale(1);opacity:.7}${p(FIXED + 0.7)},to{transform:scale(1.8);opacity:0}}
@keyframes ft-name{0%,${p(0.85)}{opacity:0;transform:translateX(-5px);animation-timing-function:cubic-bezier(.2,.7,.2,1)}${p(1.6)},to{opacity:1;transform:none}}
@media (prefers-reduced-motion:reduce){.ft{animation:none}}
`.replaceAll("\n", "");
  // A ring only shows once the dot is where it stays.
  const rings = `<circle class="ft ft-ring ft-one" cx="35.2" cy="24" r="5.2"/><circle class="ft ft-ring ft-two" cx="35.2" cy="24" r="5.2"/>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${viewBox}" style="--found:${look.found};--fixing:${look.fixing};--fixed:${look.fixed}"><title>Flawtrail</title><style>${css}</style><g class="ft ft-all"><g fill="none" stroke="${colour}" stroke-width="6.5" stroke-linecap="round" stroke-linejoin="round"><path class="ft ft-stem" d="M11 42V20A12 12 0 0 1 23 8h15"/><path class="ft ft-arm" d="M11 42V36A12 12 0 0 1 23 24h1"/></g>${rings}<g class="ft ft-way"><circle class="ft ft-dot" cx="35.2" cy="24" r="5.2" fill="${look.found}"/></g>${name ? `<g class="ft ft-name"><path ${name[1]}${name[2]}${name[3]}/></g>` : ""}</g></svg>\n`;
}

/** For ProductMark in packages/ui: the drawing alone, once. */
function drawnOnce(): string {
  const k = drawing(0, 100);
  const frames = (name: string, steps: string) => `@keyframes ${name} { ${steps.replaceAll("}", "} ").trim()} }\n`;
  return `/* Written by brand/animate.ts: the logo draws itself once. */
.sk-mark-drawn > :nth-child(1) { animation: sk-mark-stem 1.1s linear 0.15s backwards; stroke-dasharray: ${n(STEM)} 99; }
.sk-mark-drawn > :nth-child(2) { animation: sk-mark-arm 1.1s linear 0.15s backwards; stroke-dasharray: ${n(WAY)} 99; }
.sk-mark-drawn > :nth-child(3) { animation: sk-mark-way 1.1s linear 0.15s backwards; }
${frames("sk-mark-stem", k.stem)}${frames("sk-mark-arm", k.arm)}${frames("sk-mark-way", k.dot)}@media (prefers-reduced-motion: reduce) { .sk-mark-drawn > :nth-child(n) { animation: none; } }
`;
}

async function pictures() {
  const { chromium } = createRequire(here("../apps/web/package.json"))("@playwright/test") as typeof import("@playwright/test");
  const browser = await chromium.launch({ channel: "chrome" });
  const FPS = 25;
  try {
    await Promise.all(
      LOOKS.map(async ({ file }) => {
        const [, , w, h] = /viewBox="(\S+) (\S+) (\S+) (\S+)"/.exec(readFileSync(here(`logo/${file}.svg`), "utf8"))!.slice(1).map(Number) as [number, number, number, number];
        const [width, height] = [Math.round(w * 2) * 2, h * 4];
        const page = await browser.newPage({ viewport: { width, height } });
        await page.setContent(`<style>body{margin:0}svg{display:block;width:${width}px;height:${height}px}</style>${readFileSync(here(`logo/${file}.svg`), "utf8")}`);
        const folder = mkdtempSync(join(tmpdir(), "logo-"));
        for (let i = 0; i < SECONDS * FPS; i++) {
          await page.evaluate((ms) => { for (const a of document.getAnimations()) { a.pause(); a.currentTime = ms; } }, (i / FPS) * 1000);
          await page.screenshot({ path: join(folder, `${String(i).padStart(4, "0")}.png`), omitBackground: true });
        }
        execFileSync("ffmpeg", ["-v", "error", "-y", "-framerate", String(FPS), "-i", join(folder, "%04d.png"), "-c:v", "libwebp_anim", "-pix_fmt", "yuva420p", "-quality", "82", "-loop", "0", here(`logo/${file}.webp`)]);
        rmSync(folder, { recursive: true });
        await page.close();
      }),
    );
  } finally {
    await browser.close();
  }
}

if (import.meta.main) {
  for (const look of LOOKS) writeFileSync(here(`logo/${look.file}.svg`), animated(look));
  writeFileSync(here("../packages/ui/src/styles/drawn-mark.css"), drawnOnce());
  if (process.argv.includes("webp")) await pictures();
}
