import { existsSync, globSync, readFileSync, statSync } from "node:fs";
import { posix } from "node:path";
import { fileURLToPath } from "node:url";
import { answerFrom, scoreCvss } from "@flawtrail/core";
import { THEMES } from "#film";
import { ALL_PLUGIN_PERMISSIONS } from "@flawtrail/plugin-kit/permissions";
import { buildThemes } from "@flawtrail/plugin-kit/theme-folder";
import { afterEach, describe, expect, it, vi } from "vitest";
import { askLog } from "../app/demo/log";
import log from "../locales/en/log.json";
import plugins from "../locales/en/plugins.json";
import themeTexts from "../locales/en/themes.json";
import { AI_TOOLS } from "../app/utils/ai-tools";
import { FIRST_MINUTE, HIDDEN, INSTALLS, LIBRARIES, RELEASES, SESSIONS } from "../app/utils/terminal";
import { FETCHED, SEALED, TRY_VDP, WRITTEN } from "../app/utils/vdp";
import { type Contributor, type Contributors, saysOf } from "../app/utils/contributors";
import { ASKED } from "../app/utils/asked";
import { DOCS_MCP, askAgent, pageToCopy } from "../app/utils/page-copy";
import { OWN_SHEETS, PAPER, PAPER_THEMES, SHEETS } from "../app/utils/paper";
import { inkOn, mixed, squares, stripes } from "../app/utils/cover-ideas";
import { asksOf } from "../app/utils/plugin-asks";
import { DOES, WHEN, wishOf } from "../app/utils/plugin-wish";
import { NOTHING_LOST } from "../app/utils/missing";
import { LANGUAGES } from "../app/utils/languages";
import { filesOf, pictureIn } from "../app/utils/pictures";
import { search, type Section } from "../app/utils/search";
import { PLUGIN_IDS, RELEASED, adapt, functionOf, linkFrom, sizeOf } from "../content";
import { CHANGELOG, GUIDES, pathOf } from "../guides";
import { installCommands } from "../app/utils/install";
import { eveningPicture, eveningSays } from "../app/utils/evening";
import type { Sponsor, Sponsors } from "../app/utils/sponsors";
import { addUp, isPerson, readPeople } from "../scripts/contributors";
import { NoAnswer, kindOf, plainName } from "../scripts/github";
import { readSponsors } from "../scripts/sponsors";
import { readStars } from "../scripts/stars";
import { type Stars, shortNumber } from "../app/utils/stars";
import { securityTxt } from "../server/utils/security-txt";
import { CHART, COMPANY, HELPERS, LEFT_OUT, REPOSITORIES, SITE, SPONSORING } from "../site";

// What the website says about the product, held against the product.
const here = (path: string) => fileURLToPath(new URL(`../${path}`, import.meta.url));
const pages = globSync("app/pages/**/*.vue", { cwd: here("") }).map((f) => f.replaceAll("\\", "/"));
const text = (file: string) => readFileSync(here(file), "utf8");
const written = [...GUIDES.flatMap((g) => g.guides.map((d) => d.file)), CHANGELOG, ...PLUGIN_IDS.map((id) => `plugins/${id}/README.md`)];

describe("the website", () => {
  it("tells search engines what it is, on every page, within what they show", () => {
    expect(SITE.description).toMatch(/^Open source pentest reporting/);
    expect(SITE.description.length).toBeLessThan(180);
    for (const f of pages) expect(text(f), f).toContain("usePage({");
  });

  it("takes the name of the project from one place", () => {
    for (const f of globSync("app/**/*.{vue,ts}", { cwd: here("") })) {
      const said = text(f).replaceAll(/@flawtrail\/[\w-]+/g, "");
      expect(said, f).not.toMatch(new RegExp(`\\b${SITE.name}\\b`));
    }
  });

  it("has every guide the repository has, with a page of its own", () => {
    const docs = globSync("docs/*.md", { cwd: here("../..") }).map((f) => f.replaceAll("\\", "/"));
    expect(docs.filter((f) => !written.includes(f))).toEqual([]);
    for (const f of written) expect(existsSync(here(`../../${f}`)), f).toBe(true);
    const paths = written.map((f) => pathOf(f));
    expect(new Set(paths).size).toBe(written.length);
  });

  it("hands over a page without what only search engines read", () => {
    const file = '---\ntitle: "Webhooks"\n---\n\n> Index of every page on this site: [llms.txt](x)\n\n[Source code](x)\n\n# Webhooks\n\nA text.\n\n```json\n{"event":"finding.created"}\n```\n\n## Limits\n\nMore.\n\n```json\n{"@context":"https://schema.org"}\n```\n\n## Sitemap\n\nSee the full sitemap.\n';
    expect(pageToCopy(file, "/docs/webhooks")).toBe(`# Webhooks\n\nA text.\n\n\`\`\`json\n{"event":"finding.created"}\n\`\`\`\n\n## Limits\n\nMore.\n\nFrom ${SITE.url}/docs/webhooks\n`);
    expect(askAgent("/docs/webhooks", "Webhooks")).toContain(`${SITE.url}/docs/webhooks.md`);
    expect(DOCS_MCP).toBe(`${SITE.url}/mcp`);
  });

  it("installs a version by its number, because latest is an error while there are only betas", () => {
    expect(readFileSync(here("../../CHANGELOG.md"), "utf8")).toContain(`## ${RELEASED}`);
    expect(RELEASED).toMatch(/^\d+\.\d+\.\d+/);
    const said = Object.values(installCommands("1.2.3-beta.4")).join("\n");
    expect(said).toContain("/releases/download/v1.2.3-beta.4/compose.yaml");
    expect(said).toContain("/tools:1.2.3-beta.4 setup:env");
    expect(said).toContain(`${CHART} \\\n  --version 1.2.3-beta.4 -n pentest`);
    for (const f of globSync("app/**/*.{vue,ts}", { cwd: here("") })) expect(text(f), f).not.toMatch(/releases\/latest|:latest\b/);
  });

  it("puts that number in the commands of the guides, where the repository says VERSION", () => {
    const code = "curl -LO x/vVERSION/compose.yaml\nhelm x --version VERSION # KEEP_VERSION";
    const pre = ["pre", { code }, ["code", {}, ["span", {}, "tools:VERSION"], " KEEP_VERSION"]] as Parameters<typeof adapt>[0];
    adapt(pre, "docs/OPERATIONS.md");
    expect(pre).toEqual(["pre", { code: `curl -LO x/v${RELEASED}/compose.yaml\nhelm x --version ${RELEASED} # KEEP_VERSION` }, ["code", {}, ["span", {}, `tools:${RELEASED}`], " KEEP_VERSION"]]);
  });

  it("follows the links in the texts to where they are here, or to the repository", () => {
    expect(linkFrom("docs/DEMO.md", "OPERATIONS.md#back-up")).toBe("/docs/operations#back-up");
    expect(linkFrom("SECURITY.md", "docs/PLUGIN-DEVELOPMENT.md")).toBe("/docs/plugin-development");
    expect(linkFrom("docs/PLUGINS.md", "../plugins/jira/README.md")).toBe("/plugins/jira");
    expect(linkFrom("docs/PLUGINS.md", "../docker-compose.yml")).toBe(`${SITE.repository}/blob/main/docker-compose.yml`);
    expect(linkFrom("docs/PLUGINS.md", "#trust")).toBe("#trust");
    // As Nuxt Content hands them over, without the .md.
    expect(linkFrom("docs/DEMO.md", "OPERATIONS#back-up")).toBe("/docs/operations#back-up");
    expect(linkFrom("docs/RELEASING.md", "../CLA")).toBe(`${SITE.repository}/blob/main/CLA.md`);
    expect(() => linkFrom("docs/DEMO.md", "NOWHERE.md")).toThrow("isn't there");
    expect(linkFrom("docs/PLUGINS.md", "https://example.com/a.md")).toBe("https://example.com/a.md");
    // GitHub shows the same files, and there a link needs the file.
    for (const f of written)
      for (const [, to] of readFileSync(here(`../../${f}`), "utf8").replaceAll(/```[\s\S]*?```|`[^`\n]*`/g, "").matchAll(/\]\(([^)\s#]+)[^)]*\)/g))
        if (!/^\w+:/.test(to!)) expect(existsSync(here(`../../${posix.join(posix.dirname(f), to!)}`)), `${f}: ${to}`).toBe(true);
  });

  it("connects each AI tool as the guide says", () => {
    const guide = readFileSync(here("../../docs/AGENTS.md"), "utf8").replaceAll("\r\n", "\n");
    const headings = [...guide.matchAll(/^#+ (.+)$/gm)].map((m) => m[1]!.toLowerCase().replaceAll(" ", "-"));
    for (const t of AI_TOOLS) {
      expect(guide, t.name).toContain(t.code);
      expect(headings, t.name).toContain(t.at);
    }
  });

  it("shows the command line and the libraries as the guide does", () => {
    const guide = readFileSync(here("../../docs/COMMAND-LINE.md"), "utf8").replaceAll("\r\n", "\n");
    for (const code of [...INSTALLS.map((i) => i.code), ...LIBRARIES.map((l) => l.install), FIRST_MINUTE, RELEASES]) expect(guide, code).toContain(code);
    // The page takes these out of the guide (GuideCode).
    for (const language of ["yaml", ...LIBRARIES.map((l) => l.language)]) expect(guide.split(`\`\`\`${language}\n`), language).toHaveLength(2);
    // What is typed in the pictures of a terminal is something the tool knows.
    for (const { typed } of [...SESSIONS.flatMap((s) => s.steps), HIDDEN]) expect(typed).toMatch(/^cat |(^|\| )flawtrail (run|new|import|log at) /);
  });

  it("shows the page for vulnerability reports as its guide does", () => {
    const guide = readFileSync(here("../../docs/VDP.md"), "utf8").replaceAll("\r\n", "\n");
    for (const line of [...TRY_VDP.split("\n"), ...FETCHED.map((s) => s.typed)]) expect(guide, line).toContain(line);
    expect(guide.split("```yaml\n")).toHaveLength(2);
    // What stands on the server is not what was written, and what the company reads is.
    const said = FETCHED[0]!.answer.replaceAll(/\s+/g, " ");
    for (const w of Object.values(WRITTEN)) {
      expect(said).toContain(w);
      expect(SEALED).not.toContain(w);
    }
    expect(SEALED).toMatch(/^age-encryption\.org\/v1\n-> mlkem768x25519 /);
  });

  it("installs the chart from where it is published", () => {
    expect(readFileSync(here("../../docs/KUBERNETES.md"), "utf8")).toContain(`helm install flawtrail ${CHART} \\`);
  });

  it("finds sections with every word, headings first", () => {
    const at = (title: string, text: string): Section => ({ to: `/docs/a#${title}`, title, guide: "Install", text });
    const all = [at("Update", "Make a backup first."), at("Back up", "Where a backup goes, such as a bucket."), at("A bucket", "It keeps every backup.")];
    expect(search(all, "bucket").map((f) => f.title)).toEqual(["A bucket", "Back up"]);
    expect(search(all, "  BACKUP first ").map((f) => f.title)).toEqual(["Update"]);
    expect(search(all, "install update")[0]!.title).toBe("Update");
    expect(search(all, "nowhere")).toEqual([]);
    expect(search(all, " ")).toEqual([]);
    const long = search([at("Long", `${"word ".repeat(60)}needle ${"word ".repeat(60)}`)], "needle")[0]!.around;
    expect(long).toMatch(/^\u2026.*needle.*\u2026$/);
  });

  it("says of a plugin made to order what the official ones ask for to do the same", () => {
    const asks = (id: string) => JSON.parse(readFileSync(here(`../../plugins/${id}/plugin.json`), "utf8")).permissions as string[];
    for (const { id: when } of WHEN)
      for (const [does, like] of [["ticket", "jira"], ["message", "slack"]] as const)
        for (const need of wishOf({ when, does, where: "" }).needs) expect([...asks(like), ...(when === "delivered" ? asks("slack") : [])], `${when} ${does}: ${need}`).toContain(need);
    expect(wishOf({ when: "released", does: "ticket", where: " TOPdesk " }).sentence).toBe("When a finding is released, make a ticket in TOPdesk.");
    for (const d of DOES) expect(wishOf({ when: "released", does: d.id, where: "  " }).place, d.id).toBe(d.where);
  });

  it("draws a cover for every name and colour", () => {
    const all = stripes();
    expect(all[0]!.x).toBe(0);
    expect(all.at(-1)!.x + all.at(-1)!.width).toBeCloseTo(210);
    for (const name of ["K", "Nordlys", "Kelpie Security", "Ærlig & Sønner Østfold AS"]) {
      const { across, cell, letters, dots } = squares(name);
      expect(across * cell, name).toBeCloseTo(210);
      expect(dots, name).toHaveLength(7);
      const places = [...letters, ...dots].map((s) => `${s.x} ${s.y}`);
      expect(new Set(places).size, name).toBe(places.length);
      for (const s of [...letters, ...dots]) expect(Math.max(s.x, s.y), name).toBeLessThan(209);
    }
    expect(squares("Nordlys").letters.map((l) => l.letter).join("")).toBe("NORDLYS");
    expect([inkOn("#1b2a5e"), inkOn("#f5c518"), inkOn("#ffffff"), inkOn("#000000")]).toEqual(["#ffffff", "#14141a", "#14141a", "#ffffff"]);
    expect(mixed("#000000", "#ffffff", 0.5)).toBe("#808080");
  });

  it("describes the report themes as the app does", async () => {
    const themes = await buildThemes(here("../../themes"));
    expect(Object.keys(themeTexts.says).sort()).toEqual(PAPER_THEMES.map((t) => t.key).sort());
    for (const [key, says] of Object.entries(themeTexts.says)) expect(says, key).toBe(themes.find((t) => t.theme.id === key)?.theme.description);
    // The film shows one report in all of them, and says so.
    expect([...THEMES].sort()).toEqual(themes.map((t) => t.theme.id).sort());
  });

  it("counts a missing page as the app would", () => {
    expect(scoreCvss(NOTHING_LOST.vector)?.score).toBe(NOTHING_LOST.score);
  });

  it("has every picture it shows, as sharp as the page thinks it is", () => {
    const sheets = [...PAPER_THEMES.flatMap((t) => SHEETS.map((s) => `${t.key}-${s.key}`)), ...OWN_SHEETS.map((s) => `${s.of}-${s.key}`)];
    for (const s of sheets) expect(sizeOf(`apps/website/public/pictures/paper-${s}.webp`), s).toEqual(PAPER);
    const shown = (name: string, where: string) => {
      for (const { src, dots } of filesOf(name)) expect(sizeOf(src.startsWith("/plugins/") ? src.slice(1) : `apps/website/public${src}`).width, `${where}: ${src}`).toBe(dots);
    };
    // In a template, or beside its words in what a page or a text says.
    for (const f of globSync("app/**/*.{vue,ts}", { cwd: here("") }))
      for (const [, tag, listed] of text(f).matchAll(/<(?:Lazy)?AppPicture[^>]*\bname="([\w-]+)"|\{ name: "([\w-]+)", alt:/g))
        shown((tag ?? listed)!, f);
    for (const name of [...ASKED.map((a) => a.name), ...Object.keys(plugins.pictures).map((id) => (id === "bounty" ? "hunting" : id))]) shown(name, "the front page");
    // Of the same screen in another language, called after it.
    for (const { code } of LANGUAGES) for (const a of ASKED) shown(pictureIn(code, a.name), "the front page");
    // The sharper ones for the pages of plugins stand for a picture of the plugin's own.
    for (const file of globSync("public/pictures/plugins/*.webp", { cwd: here("") })) {
      const name = posix.basename(file.replaceAll("\\", "/"), ".webp");
      const its = PLUGIN_IDS.map((id) => `plugins/${id}/screenshots/${name.slice(id.length + 1)}.png`).filter((p, i) => name.startsWith(`${PLUGIN_IDS[i]}-`) && existsSync(here(`../../${p}`)));
      expect(its, name).toHaveLength(1);
      expect(sizeOf(`apps/website/public/pictures/plugins/${name}.webp`).width, name).toBeGreaterThan(sizeOf(its[0]!).width * 1.8);
    }
    // A film that takes longer to fetch than to watch helps nobody.
    expect(statSync(here("public/film/film.mp4")).size).toBeLessThan(8 * 1024 * 1024);
    for (const f of ["public/film/film.webp", "public/social.png"]) expect(existsSync(here(f)), f).toBe(true);
  });

  it("answers whether it was you as the app does", () => {
    const from = (matching: number | null, during: number, open = 0) => answerFrom({ during, matching, open, minutes: 15 });
    for (const a of [from(1, 1), from(0, 1), from(null, 1), from(0, 0, 1), from(0, 0)]) expect(log.answers[a.verdict].title).toBe(a.title);
    // One clock is an hour ahead of the other, and that is a different answer.
    expect(askLog("08:47", "oslo")).toMatchObject({ verdict: "yes", here: "08:47" });
    expect(askLog("08:47", "utc")).toMatchObject({ verdict: "other", here: "09:47" });
    expect(askLog("07:47", "utc")?.about.map((e) => e.tool)).toEqual(["Burp Repeater"]);
    expect(askLog("17:30", "oslo")?.verdict).toBe("nothing");
    // The last hour in UTC is the next day in Oslo.
    expect(askLog("23:30", "utc")?.verdict).toBe("nothing");
    for (const typed of ["", "8:47", "24:00", "soon"]) expect(askLog(typed, "oslo"), typed).toBeNull();
  });

  it("shows how a plugin is written with code that is in one", () => {
    const { code, lines } = functionOf("plugins/example/src/server.ts", "send");
    expect(readFileSync(here("../../plugins/example/src/server.ts"), "utf8").replaceAll("\r\n", "\n")).toContain(code);
    expect(lines).toHaveLength(code.split("\n").length);
    for (const part of Object.keys(plugins.notes)) expect(code, part).toMatch(new RegExp(`flawtrail\\.(<[^>]+>)?${part}\\b`));
    expect(() => functionOf("plugins/example/src/server.ts", "nowhere")).toThrow("has no function");
  });

  it("says in a few words what each plugin asks for", () => {
    for (const p of ALL_PLUGIN_PERMISSIONS) {
      const { reads, changes } = asksOf([p], []);
      expect([!!reads, !!changes], p).toEqual([p.startsWith("read:"), p.startsWith("write:")]);
    }
    expect(asksOf(["read:findings", "read:drafts", "write:triage", "write:accept"], ["{site}", "{server}", "api.example.com"])).toEqual({ reads: "Findings, drafts", changes: "Triage", reaches: ["The address you give it", "api.example.com"] });
    expect(asksOf([], [])).toEqual({ reads: "", changes: "", reaches: [] });
  });

  it("says who is behind it on every page, and where somebody finds the agreements", () => {
    const frame = text("app/layouts/default.vue");
    for (const part of ["COMPANY.name", "COMPANY.number", "COMPANY.address", '"/privacy"', '"/terms"', '"/data-processing"', '"/about"']) expect(frame, part).toContain(part);
    expect(COMPANY.number.replaceAll(" ", "")).toMatch(/^\d{9}$/);
    for (const page of ["terms", "data-processing"]) expect(text(`app/pages/${page}.vue`), page).toMatch(/<PlainPage [^>]*\bagreement>/);
    expect(HELPERS.every((h) => /Norway|EEA/.test(h.where))).toBe(true);
  });

  it("has every heading its agreements promise in their lists", () => {
    for (const page of ["terms", "data-processing"]) {
      const said = text(`app/pages/${page}.vue`);
      const listed = [...said.matchAll(/\{ id: "([\w-]+)", text: "([^"]+)" \}/g)].map((m) => [m[1], m[2]]);
      expect([...said.matchAll(/<h2 id="([\w-]+)">([^<]+)<\/h2>/g)].map((m) => [m[1], m[2]]), page).toEqual(listed);
      expect(listed.length, page).toBeGreaterThan(5);
    }
  });

  it("says where to report a security vulnerability, for less than a year", () => {
    const now = new Date("2027-01-31T10:00:00.123Z");
    const lines = securityTxt(now).trimEnd().split("\n");
    const of = (name: string) => lines.filter((l) => l.startsWith(`${name}: `)).map((l) => l.slice(name.length + 2));
    expect(of("Contact")).toEqual([`${SITE.repository}/security/advisories/new`, `mailto:${SITE.mail}`]);
    const [expires] = of("Expires");
    expect(expires).toMatch(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/);
    const days = (Date.parse(expires!) - now.getTime()) / 86_400_000;
    expect(days).toBeGreaterThan(300);
    expect(days).toBeLessThan(365);
  });

  it("gives its example finding the score its vector has", async () => {
    const { findingFor } = await import("../app/demo/story");
    const { cvss, severity } = findingFor("owner");
    expect(scoreCvss(cvss!.vector)).toMatchObject({ score: cvss!.score });
    expect(severity).toBe("critical");
  });
});

describe("everybody who helped", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });
  const APP = "example/app", MORE = "example/more";
  const WHERE = [{ name: APP, parts: { app: ["src"], guides: ["docs"] } }, { name: MORE, parts: { themes: ["themes"] } }];
  const account = (id: number, login: string, type = "User") => ({ id, login, type, node_id: `N${id}` });
  const [kari, ola, dependabot] = [account(1, "kari"), account(2, "ola-n"), account(3, "dependabot[bot]", "Bot")];
  /** GitHub, as far as the script asks: by the start of the path. A number is an error. */
  function github(answers: Record<string, unknown>, headers = {}) {
    const asked: string[] = [];
    vi.stubGlobal("fetch", async (url: string) => {
      const path = url.replace("https://api.github.com", "");
      asked.push(path);
      const answer = Object.entries(answers).find(([start]) => path.startsWith(start))?.[1] ?? [];
      return typeof answer === "number" ? new Response("{}", { status: answer, headers }) : Response.json(answer);
    });
    return asked;
  }
  const known: Contributor = { id: 2, login: "ola", name: "Ola Nordmann", picture: "2.png", work: { [MORE]: { commits: 4, bugs: 1, parts: ["themes"] } } };

  it("adds up what one person did in all repositories, and leaves tools out", async () => {
    vi.stubEnv("GITHUB_TOKEN", "a-token");
    const asked = github({
      [`/repos/${APP}/contributors`]: [{ ...dependabot, contributions: 90 }, { ...ola, contributions: 3 }, { ...kari, contributions: 2 }],
      [`/repos/${MORE}/contributors`]: [{ ...kari, contributions: 5 }],
      [`/repos/${APP}/issues`]: [{ user: ola, state_reason: "completed" }, { user: ola, state_reason: "not_planned" }, { user: kari, state_reason: null, pull_request: {} }, { user: account(4, "per"), state_reason: "completed" }, { user: null, state_reason: "completed" }],
      [`/repos/${APP}/commits?path=src`]: [{ author: kari }, { author: null }, { author: {} }, { author: dependabot }],
      [`/repos/${APP}/commits?path=docs`]: [{ author: ola }, { author: kari }],
      [`/repos/${MORE}/commits?path=themes`]: [{ author: kari }],
      "/graphql": { data: { nodes: [{ databaseId: 1, name: "Kari Nordmann" }, { databaseId: 2, name: "ola@example.com" }, null] } },
    });
    const people = await readPeople(WHERE, []);
    expect(people.map((p) => [p.login, p.name, saysOf(p)])).toEqual([
      ["kari", "Kari Nordmann", "7 commits to the app, report themes and the guides"],
      ["ola-n", undefined, "3 commits to the guides, and 1 solved bug report"],
      ["per", undefined, "1 solved bug report"],
    ]);
    // However many people there are.
    expect(asked.length).toBeLessThan(10);
  });

  it("counts nobody who isn't a person, or whose login could be something else", () => {
    expect(isPerson(kari)).toBe(true);
    for (const login of ["renovate[bot]", "../../etc", "a/b", "<img src=x>", "javascript:alert(1)", "a b", 'a"b', "", "x".repeat(40), LEFT_OUT[0]!, LEFT_OUT[0]!.toUpperCase()]) expect(isPerson(account(9, login)), login).toBe(false);
    for (const type of ["Bot", "Organization", "Mannequin"]) expect(isPerson(account(9, "somebody", type)), type).toBe(false);
    // Pictures are named after it.
    for (const id of ["1/../../x", 1.5, -1, undefined]) expect(isPerson({ ...kari, id } as never), String(id)).toBe(false);
    expect(LEFT_OUT).toEqual(LEFT_OUT.map((l) => l.toLowerCase()));
  });

  it("keeps a name on one line, and never an email address", () => {
    expect(plainName("  Kari\n\u202eNordmann ")).toBe("Kari Nordmann");
    expect(plainName("kari@example.com")).toBeUndefined();
    expect(plainName(" ")).toBeUndefined();
    expect(plainName(null)).toBeUndefined();
    expect(plainName("a".repeat(500))).toHaveLength(60);
  });

  it("keeps what it knows of a repository it can't read", async () => {
    vi.stubEnv("GITHUB_TOKEN", "");
    github({ [`/repos/${APP}/contributors`]: [{ ...ola, contributions: 3 }], [`/repos/${MORE}`]: 404 });
    vi.spyOn(console, "warn").mockImplementationOnce(() => {});
    const [person, ...others] = await readPeople(WHERE, [known]);
    expect(others).toEqual([]);
    // The same account with a new login is the same person.
    expect(person).toMatchObject({ login: "ola-n", name: "Ola Nordmann", picture: "2.png", work: { [MORE]: known.work[MORE] } });
    expect(saysOf(person!)).toBe("7 commits to report themes, and 1 solved bug report");
    // Somebody who asked to be taken off isn't kept.
    expect(addUp({ [MORE]: undefined }, [{ ...known, login: LEFT_OUT[0]! }])).toEqual([]);
  });

  it("changes nothing when GitHub doesn't answer", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    for (const [status, headers] of [[500, {}], [403, { "x-ratelimit-remaining": "0" }], [429, {}], [404, {}], [401, {}]] as const) {
      github({ "/": status }, headers);
      await expect(readPeople(WHERE, [known]), String(status)).rejects.toThrow(NoAnswer);
    }
    vi.stubGlobal("fetch", async () => { throw new TypeError("fetch failed"); });
    await expect(readPeople(WHERE, [known])).rejects.toThrow(NoAnswer);
    // Only what it was called, an HTML page.
    expect(kindOf(Buffer.from("<html>"))).toBeUndefined();
    vi.restoreAllMocks();
  });

  it("has a list that fits the page", () => {
    const { read, people } = JSON.parse(text("contributors.json")) as Contributors;
    expect(read).toMatch(/^\d{4}-\d\d-\d\d$/);
    expect(people.length).toBeGreaterThan(0);
    expect(text("contributors.json")).not.toMatch(/@/);
    const folders = REPOSITORIES.flatMap((r) => (`https://github.com/${r.name}` === SITE.repository ? Object.values(r.parts).flat() : []));
    for (const f of folders) expect(existsSync(here(`../../${f}`)), f).toBe(true);
    for (const p of people) {
      expect(isPerson({ ...p, type: "User" }), p.login).toBe(true);
      if (p.picture) {
        expect(p.picture).toMatch(new RegExp(`^${p.id}\\.(png|jpg|webp)$`));
        expect(existsSync(here(`public/pictures/contributors/${p.picture}`)), p.picture).toBe(true);
      }
    }
  });
});

describe("the stars", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("are those of the repository that the button goes to, short when there are many", async () => {
    const asked: string[] = [];
    vi.stubGlobal("fetch", async (url: string) => (asked.push(url), Response.json({ stargazers_count: 12 })));
    expect(await readStars(SITE.repository)).toBe(12);
    expect(asked).toEqual([`https://api.github.com/repos/${new URL(SITE.repository).pathname.slice(1)}`]);
    for (const answer of [{}, { stargazers_count: "12" }, { stargazers_count: -1 }]) {
      vi.stubGlobal("fetch", async () => Response.json(answer));
      await expect(readStars(SITE.repository)).rejects.toThrow(NoAnswer);
    }
    expect([0, 999, 1000, 1290, 9999, 10_900].map((n) => shortNumber(n))).toEqual(["0", "999", "1k", "1.2k", "9.9k", "10k"]);
    expect(shortNumber(1290, "nb-NO")).toBe("1,2k");
    const { read, stars } = JSON.parse(text("stars.json")) as Stars;
    expect(read).toMatch(/^\d{4}-\d\d-\d\d$/);
    expect(stars).toBeGreaterThanOrEqual(0);
  });
});

describe("everybody who sponsors", () => {
  afterEach(() => vi.unstubAllGlobals());
  const before: Sponsors = { read: "2026-12-01", goal: 7, levels: [{ dollars: 2, says: "A coffee" }], sponsors: [{ id: 1, login: "kari", picture: "1.png" }] };
  const says = (user: unknown) => {
    const asked: string[] = [];
    vi.stubGlobal("fetch", async (_url: string, init: { body: string }) => (asked.push(init.body), Response.json({ data: { user } })));
    return asked;
  };
  const by = (sponsorEntity: unknown) => ({ sponsorEntity });

  it("are those who chose to be seen, with what GitHub says it costs", async () => {
    const asked = says({
      sponsorsListing: { activeGoal: { kind: "TOTAL_SPONSORS_COUNT", targetValue: 9 }, tiers: { nodes: [{ description: "- Your **logo**\n- A badge!\n- Thanks", monthlyPriceInDollars: 25, isOneTime: false }, { description: null, monthlyPriceInDollars: 5, isOneTime: true }, null] } },
      sponsorshipsAsMaintainer: { nodes: [by({ __typename: "User", databaseId: 1, login: "kari", name: "Kari Nordmann" }), by({ __typename: "Organization", databaseId: 2, login: "fernlight", name: "fernlight" }), by(null), null, by({ databaseId: 3, login: "../../x" }), by({ databaseId: "4", login: "ola" }), by({ databaseId: 5, login: LEFT_OUT[0] })] },
    });
    expect(await readSponsors("somebody", before)).toEqual({
      goal: 9,
      levels: [{ dollars: 25, says: "Your logo. A badge! Thanks" }, { dollars: 5, once: true, says: "" }],
      sponsors: [{ id: 1, login: "kari", name: "Kari Nordmann", picture: "1.png" }, { id: 2, login: "fernlight", organisation: true }],
    });
    expect(asked).toHaveLength(1);
    expect(asked[0]).toContain("includePrivate: false");
  });

  it("stay as they are when GitHub doesn't say", async () => {
    for (const user of [null, {}, { sponsorshipsAsMaintainer: null }]) {
      says(user);
      await expect(readSponsors("somebody", before)).rejects.toThrow(NoAnswer);
    }
    // Nobody any more is an answer too.
    says({ sponsorsListing: null, sponsorshipsAsMaintainer: { nodes: [] } });
    expect(await readSponsors("somebody", before)).toEqual({ goal: 7, levels: before.levels, sponsors: [] });
  });

  it("light a window each, in a picture that needs nothing from elsewhere", () => {
    const some = (n: number): Sponsor[] => Array.from({ length: n }, (_, i) => ({ id: i + 1, login: `person-${i}` }));
    const lit = (svg: string) => svg.split('r="26" fill="url(#lamp)"').length - 1;
    for (const [houses, sponsors, windows] of [[7, 0, 0], [7, 1, 1], [7, 7, 7], [7, 12, 12], [7, 200, 21], [500, 3, 3]] as const) expect(lit(eveningPicture(houses, some(sponsors), {})), `${houses}, ${sponsors}`).toBe(windows);
    // When the houses are full the next nine come by boat, and there is a cabin in the hills for each of the others.
    const count = (what: string) => (svg: string) => svg.split(what).length - 1;
    const pictures = [21, 22, 30, 31, 60].map((n) => eveningPicture(7, some(n), {}));
    expect(pictures.map(count('class="boat"'))).toEqual([0, 1, 9, 9, 9]);
    expect(pictures.map(count("h3v3h-3z"))).toEqual([0, 0, 0, 1, 30]);
    // There is room for 28 faces in the README, or for 27 and how many more there are.
    expect(eveningPicture(7, some(28), {})).not.toContain(">more<");
    expect(eveningPicture(7, some(46), {})).toMatch(/>\+19<.*>more</);
    expect([0, 1, 2].map((n) => eveningSays(n).split(". ")[1])).toEqual(["No window is lit yet.", "1 light is on, one for each sponsor.", "2 lights are on, one for each sponsor."]);
    const svg = eveningPicture(7, [{ id: 1, login: "a", name: `<script>alert("1")</script>` }, { id: 2, login: "b" }], { 2: "data:image/png;base64,AAAA" });
    expect(svg).not.toMatch(/<script|(?:href|src)="(?!data:image\/png)|NaN|undefined/);
    expect(eveningPicture(7, some(9), {})).toBe(eveningPicture(7, some(9), {}));
  });

  it("have a list that fits the page, and the same address everywhere", () => {
    const { read, goal, levels, sponsors } = JSON.parse(text("sponsors.json")) as Sponsors;
    expect(read).toMatch(/^\d{4}-\d\d-\d\d$/);
    expect(goal).toBeGreaterThan(0);
    expect(levels.map((l) => l.dollars)).toEqual(levels.map((l) => l.dollars).toSorted((a, b) => a - b));
    for (const s of sponsors) if (s.picture) expect(existsSync(here(`public/pictures/sponsors/${s.picture}`)), s.picture).toBe(true);
    expect(SPONSORING.url).toBe(`https://github.com/sponsors/${SPONSORING.login}`);
    expect(text("../../.github/FUNDING.yml")).toContain(SPONSORING.login);
  });
});
