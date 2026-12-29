// The banner at the top of the README of each of our other repositories, light and dark,
// and the picture a link to it shows elsewhere: `node brand/banners.ts plugins some-folder`
// writes banner-light.png, banner-dark.png and social.png to that folder. The first two
// belong in the repository's .github, the third under Settings → General → Social preview.
// Needs Chrome, and `pnpm install` for the fonts.
//
// They belong to the one of this repository (social/github-readme-*.png): the same size,
// name, colours and shore. In front of the shore stands something of that repository, as it
// really is. Words are large enough for a phone, where a banner is a quarter of its size.
import { mkdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const here = (path: string) => fileURLToPath(new URL(path, import.meta.url));
const data = (type: string, path: string) => `data:${type};base64,${readFileSync(path).toString("base64")}`;

/** The logo's mark. The dot says how far a finding has come. */
const mark = (size: number, dot: "found" | "fixing" | "fixed" = "found") =>
  `<svg class="mark" viewBox="0 0 48 48" width="${size}" height="${size}"><path d="M11 42V20A12 12 0 0 1 23 8h15M11 36a12 12 0 0 1 12-12h1"/><circle cx="35.2" cy="24" r="5.2" style="fill:var(--sk-mark-${dot})"/></svg>`;

const icons = ["jira", "github", "slack", "hackerone", "bounty", "scanners", "attack", "bloodhound", "azure-devops", "teams", "cve-lookup", "planner"];
/** From dark to light, so that each can be told from the one behind it. */
const covers = ["mosaic", "stripes", "fathom", "perimeter"];

interface Banner {
  says: string;
  shows: () => string;
  style: string;
  /** The headline of the picture of a link, where it stands alone. */
  link?: string;
}
const BANNERS: Record<string, Banner> = {
  "plugins": {
    says: "Plugins and report themes",
    link: "Plugins and report themes",
    shows: () => `
      <div class="icons">${icons.map((id) => `<img src="${data("image/svg+xml", here(`../plugins/${id}/icon.svg`))}">`).join("")}</div>
      <div class="covers">${covers.map((id) => `<img src="${data("image/webp", here(`../apps/website/public/pictures/paper-${id}-cover.webp`))}">`).join("")}</div>`,
    style: `
      .icons { left: 704px; top: 50px; display: grid; grid-template-columns: repeat(4, 84px); gap: 24px; }
      .icons img { width: 84px; border-radius: 20px; box-shadow: 0 6px 16px -6px rgb(20 20 60 / 0.45); }
      .covers { left: 1160px; top: 50px; display: flex; }
      .covers img { width: 256px; height: 362px; margin-right: -200px; border-radius: 6px; box-shadow: -8px 6px 22px -6px rgb(12 12 45 / 0.5); }`,
  },
  "flawtrail-go": {
    says: "For Go and the terminal",
    link: "Go library and CLI",
    shows: () => `<pre class="dark panel"><i>$</i> flawtrail log at 08:47\n<b>We were working then</b></pre>`,
    style: `pre { left: 736px; top: 96px; font-size: 48px; }`,
  },
  "flawtrail-python": {
    says: "For Python",
    link: "Pentest findings from Python",
    shows: () => `<pre class="panel"><em>with</em> engagement.<u>log</u>(<q>"ffuf"</q>):\n    ...  <i># your own work</i>\nfinding.evidence.<u>add</u>(<q>"shot.png"</q>)</pre>`,
    style: `pre { left: 704px; top: 76px; font-size: 40px; }`,
  },
  // A request becomes a finding, over the path that the logo is made of.
  "flawtrail-burp": {
    says: "For Burp Suite",
    link: "Burp Suite extension",
    shows: () => `
      <svg class="way" viewBox="0 0 400 200" width="400" height="200"><path d="M20 0v40a72 72 0 0 0 72 72h136"/></svg>
      <pre class="panel"><u>GET</u> /api/orders/7\n<q>200</q> <i>OK</i></pre>
      <div class="panel finding"><p>Invoices of other customers can be read</p><span>Medium</span></div>
      <svg class="dot" viewBox="0 0 48 48" width="48" height="48"><circle cx="24" cy="24" r="20"/></svg>`,
    style: `
      pre { left: 712px; top: 42px; font-size: 42px; }
      .way { left: 790px; top: 190px; overflow: visible; fill: none; stroke: var(--sk-mark); stroke-width: 26; stroke-linecap: round; }
      .dot { left: 1050px; top: 278px; fill: var(--sk-mark-found); }
      .finding { left: 1112px; top: 158px; width: 436px; padding: 26px 30px 30px; }
      .finding p { font: 700 36px/1.2 "Manrope Variable"; letter-spacing: -0.035em; }
      .finding span { display: inline-block; margin-top: 18px; padding: 4px 18px; border-radius: 10px; background: var(--sk-sev-medium-soft); color: var(--sk-sev-medium-ink); font: 600 32px/1.3 "Inter Variable"; }`,
  },
  // Two parts of the page, as whoever found something sees them.
  "vdp": {
    says: "Security reports from anyone",
    link: "Security reports from anyone",
    shows: () => `
      <div class="panel page"><h2>Found a<br>vulnerability?</h2><b>Report it</b></div>
      <div class="panel times"><p>Fixed within</p>${[["critical", "Critical", "7 days"], ["high", "High", "30 days"], ["medium", "Medium", "90 days"]].map(([s, word, time]) => `<div><span style="background:var(--sk-sev-${s}-soft);color:var(--sk-sev-${s}-ink)">${word}</span>${time}</div>`).join("")}</div>`,
    style: `
      .page { left: 728px; top: 66px; width: 420px; height: 268px; padding: 42px 38px; }
      .page h2 { font: 800 49px/1.1 "Manrope Variable"; letter-spacing: -0.045em; }
      .page b { display: inline-block; margin-top: 24px; padding: 0 26px; border-radius: 14px; background: var(--sk-accent); color: var(--sk-accent-ink); font: 600 32px/62px "Inter Variable"; letter-spacing: -0.02em; }
      .times { left: 1176px; top: 40px; width: 376px; height: 320px; padding: 22px 0 0; font: 600 32px/1.2 "Inter Variable"; letter-spacing: -0.02em; }
      .times p { padding: 0 30px 16px; font-weight: 500; color: var(--sk-muted); }
      .times div { display: flex; align-items: center; justify-content: space-between; height: 78px; padding: 0 30px; border-top: 2px solid var(--sk-line); }
      .times span { padding: 4px 16px; border-radius: 10px; }`,
  },
  // One server, and on it an installation of its own for each customer.
  "hosting": {
    says: "Hosted for customers",
    shows: () => `<div class="server">${([["acme", "found"], ["north", "fixing"], ["example", "fixed"]] as const).map(([name, dot]) => `<div class="panel">${mark(96, dot)}<p>${name}</p></div>`).join("")}</div>`,
    style: `
      .server { left: 700px; top: 66px; display: flex; gap: 22px; padding: 26px 26px 60px; border-radius: 22px; background: #2b2d5c; box-shadow: 0 14px 40px -12px rgb(12 12 45 / 0.55); }
      .server::after { content: ""; position: absolute; left: 40px; right: 40px; bottom: 26px; height: 8px; border-radius: 4px; background: repeating-linear-gradient(90deg, #7a7dc4 0 34px, transparent 34px 52px); }
      .server .panel { display: grid; justify-items: center; align-content: center; gap: 6px; width: 246px; height: 182px; box-shadow: none; }
      .server p { font: 700 42px/1.2 "Manrope Variable"; letter-spacing: -0.035em; }`,
  },
};

const font = (name: string, file: string) => {
  const from = createRequire(here("../apps/video/package.json"));
  return `@font-face { font-family: "${name} Variable"; font-weight: 100 900; src: url(${data("font/woff2", from.resolve(`@fontsource-variable/${file}/files/${file}-latin-wght-normal.woff2`))}); }`;
};

type Look = "light" | "dark" | "social";
const SIZE = { light: [1600, 400], dark: [1600, 400], social: [1280, 640] } as const;

/** What a banner shows stands below the headline here, instead of beside it. */
const AS_LINK = `
    body { width: 1280px; height: 640px; }
    .shore { mask-image: linear-gradient(to right, transparent 760px, black 1130px); }
    .name { left: 84px; top: 58px; height: auto; display: block; }
    .name h1 { gap: 14px; font-size: 62px; }
    .name p { margin-top: 26px; font: 800 72px/1.1 "Manrope Variable"; letter-spacing: -0.05em; color: var(--sk-ink); }
    .shows { left: 0; top: 0; transform-origin: 0 0; }`;
/** As large as there is room for, from the left edge of the headline. */
function fit() {
  const all = document.querySelector<HTMLElement>(".shows")!, boxes = [...all.children].map((e) => e.getBoundingClientRect());
  const left = Math.min(...boxes.map((b) => b.left)), top = Math.min(...boxes.map((b) => b.top));
  const width = Math.max(...boxes.map((b) => b.right)) - left, height = Math.max(...boxes.map((b) => b.bottom)) - top;
  const scale = Math.min(1112 / width, 306 / height);
  all.style.transform = `translate(84px, ${276 + (306 - height * scale) / 2}px) scale(${scale}) translate(${-left}px, ${-top}px)`;
}

function page(banner: Banner, look: Look): string {
  const { says, shows, style, link } = banner, dark = look === "dark", social = look === "social";
  return `<!doctype html><html class="${dark ? "dark" : "light"}"><style>
    ${readFileSync(here("../packages/design/src/styles/tokens.css"), "utf8")}
    ${font("Inter", "inter")}${font("Manrope", "manrope")}${font("JetBrains Mono", "jetbrains-mono")}
    * { margin: 0; box-sizing: border-box; }
    body { position: relative; width: 1600px; height: 400px; overflow: hidden; background: ${dark ? "#1c1d38" : "#eeedff"}; color: var(--sk-ink); font-family: "Inter Variable"; }
    body > *, .shows > * { position: absolute; }
    .shore { inset: 0; mask-image: linear-gradient(to right, transparent 650px, black 1000px); }
    .name { left: 96px; top: 0; height: 100%; display: flex; flex-direction: column; justify-content: center; }
    .name h1 { display: flex; align-items: center; gap: 21px; font: 800 104px/1.04 "Manrope Variable"; letter-spacing: -0.045em; }
    .name p { margin-top: 21px; font-size: 42px; font-weight: 500; line-height: 20px; white-space: nowrap; letter-spacing: -0.02em; color: var(--sk-ink-2); }
    .mark { fill: none; stroke: var(--sk-mark); stroke-width: 6.5; stroke-linecap: round; stroke-linejoin: round; }
    .mark circle { stroke: none; }
    .panel { border-radius: 18px; background: var(--sk-panel); color: var(--sk-ink); box-shadow: 0 14px 40px -12px rgb(12 12 45 / 0.45), 0 0 0 1px ${dark ? "rgb(255 255 255 / 0.1)" : "rgb(28 32 53 / 0.08)"}; }
    pre { padding: 34px 38px 36px; font-family: "JetBrains Mono Variable"; font-weight: 500; line-height: 1.5; font-feature-settings: "calt" 0; }
    pre :is(i, em, u, q) { font-style: normal; text-decoration: none; quotes: none; }
    pre i { color: var(--sk-code-quiet); } pre em { color: var(--sk-code-tag); } pre u { color: var(--sk-code-name); } pre q { color: var(--sk-code-string); }
    ${style}
    ${social ? AS_LINK : ""}
  </style><body>
    <img class="shore" src="${data("image/png", here(social ? "social/link.png" : `social/github-readme-${look}.png`))}">
    <div class="name"><h1>${mark(social ? 78 : 129)}Flawtrail</h1><p>${(social && link) || says}</p></div><div class="shows">${shows()}</div>
  </body></html>`;
}

const [name = "", folder = ""] = process.argv.slice(2);
const banner = BANNERS[name];
if (!banner || !folder) {
  console.error(`node brand/banners.ts <${Object.keys(BANNERS).join(" | ")}> <folder>`);
  process.exit(1);
}
const { chromium } = createRequire(here("../apps/web/package.json"))("@playwright/test") as typeof import("@playwright/test");
const browser = await chromium.launch({ channel: "chrome" });
try {
  mkdirSync(folder, { recursive: true });
  for (const look of ["light", "dark", "social"] as const) {
    const [width, height] = SIZE[look];
    const tab = await browser.newPage({ viewport: { width, height } });
    await tab.setContent(page(banner, look));
    await tab.evaluate(() => document.fonts.ready);
    if (look === "social") await tab.evaluate(fit);
    await tab.screenshot({ path: join(folder, look === "social" ? "social.png" : `banner-${look}.png`) });
  }
} finally {
  await browser.close();
}
