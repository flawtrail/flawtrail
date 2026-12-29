import { cpSync, existsSync, globSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { Texts } from "@flawtrail/i18n";
import { flatten, nest, type Text } from "@flawtrail/i18n/check";
import { checkFiles } from "@flawtrail/i18n/check-files";
import { readAll, WEBSITE } from "@flawtrail/i18n/files";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { SCENES } from "#film";
import { bringTexts, useTexts } from "../app/composables/useTexts";
import { addressIn, alternatesOf, LANGUAGES, languageOf, otherLanguages, TRANSLATED, versionsOf, type Language } from "../app/utils/languages";
import { HOSTED_IN } from "../app/utils/prices";
import { COMPANY, SITE } from "../site";
import { LOCALES, pagesIn, textFiles, untranslated } from "../translated";

// The languages of the website, and what a new one takes: a folder and a line in LANGUAGES.
const here = (path: string) => fileURLToPath(new URL(`../${path}`, import.meta.url));
const files = readAll(LOCALES);
const words = (texts: Record<string, Texts>) => new Map(Object.entries(texts).flatMap(([file, t]) => [...flatten(t)].map(([name, text]) => [`${file}.${name}`, text] as const)));
/** What useTexts gives at an address. */
const at = (path: string) => (vi.stubGlobal("useRoute", () => ({ path })), vi.stubGlobal("languageOf", (p: string) => languageOf(p, all)));
let all: readonly Language[] = LANGUAGES;
afterEach(() => vi.unstubAllGlobals());

describe("the texts", () => {
  it("are in order, as pnpm i18n:check sees it", () => {
    expect(LOCALES.replaceAll("\\", "/").replace(/\/$/, "")).toBe(WEBSITE.replaceAll("\\", "/"));
    expect(checkFiles(LOCALES, "apps/website/locales")).toEqual([]);
  });

  it("are all translated on the pages that a language says it has", () => {
    for (const { code, pages } of LANGUAGES) for (const page of Object.keys(pages) as (keyof typeof TRANSLATED)[]) expect(untranslated(code, page), `${code}/${page}`).toEqual([]);
  });

  it("are all used", () => {
    const names: Record<string, RegExp[]> = {};
    for (const f of globSync("app/**/*.{vue,ts}", { cwd: here("") })) {
      const code = readFileSync(here(f), "utf8");
      const literals = [...code.matchAll(/(["'`])((?:\w+|\$\{[^{}]+\})(?:\.(?:\w+|\$\{[^{}]+\}))*)\1/g)].map((m) => new RegExp(`^${m[2]!.replaceAll(/\$\{[^{}]+\}/g, "[^.]+").replaceAll(/\.(?!\])/g, "\\.").replaceAll("[^\\.]", "[^.]")}$`));
      for (const [, file] of code.matchAll(/useTexts\("(\w+)"\)/g)) (names[file!] ??= []).push(...literals);
    }
    const unused = Object.entries(files.en!).flatMap(([file, texts]) => [...flatten(texts).keys()].filter((name) => !names[file]?.some((n) => n.test(name))).map((name) => `${file}.${name}`));
    expect(unused).toEqual([]);
  });

  it("say what site.ts, the prices and the film say", () => {
    const home = files.en!.home as { title: string; description: string };
    const filled = (s: string) => s.replaceAll("{{site}}", SITE.name);
    expect(filled(home.title)).toBe(SITE.what);
    expect(filled(home.description)).toBe(SITE.description);
    expect((files.en!.frame as { country: string }).country).toBe(COMPANY.country);
    expect(JSON.stringify(files.en!.pricing)).toContain(HOSTED_IN);
    const scenes = (files.en!.film as { scenes: Record<string, { title: string; text: string }> }).scenes;
    for (const [name, { title, text }] of Object.entries(scenes)) expect(SCENES.find((s) => s.name === name), name).toMatchObject({ title: filled(title), line: filled(text) });
  });

  it("end addresses with words that can be in one", () => {
    for (const [code, { privacy, accessibility }] of Object.entries(files)) for (const page of [privacy, accessibility]) {
      const ids = [...flatten(page ?? {})].filter(([name]) => name.endsWith(".id")).map(([, id]) => id as string);
      expect(new Set(ids).size, code).toBe(ids.length);
      for (const id of ids) expect(id, code).toMatch(/^[\p{Ll}\d]+(-[\p{Ll}\d]+)*$/u);
    }
  });

  it("are filled in as the language of the page writes numbers", () => {
    bringTexts("en", { pricing: files.en!.pricing! });
    bringTexts("nb", { pricing: files.nb!.pricing! });
    at("/pricing");
    expect(useTexts("pricing")("euros", { amount: 1290 })).toBe("€1,290");
    at("/no/priser");
    expect(useTexts("pricing")("euros", { amount: 1290 })).toBe("1\u00a0290 euro");
  });
});

describe("the list of languages", () => {
  it("knows the language of an address, and the same page in the others", () => {
    expect(["/", "/pricing", "/nothing", "/docs/no", "/no", "/no/", "/no/priser", "/no/nowhere"].map((p) => languageOf(p).code)).toEqual(["en", "en", "en", "en", "nb", "nb", "nb", "nb"]);
    expect(versionsOf("/no/priser").map((v) => v.to)).toEqual(["/pricing", "/no/priser"]);
    expect(versionsOf("/no/").map((v) => v.to)).toEqual(["/", "/no"]);
    expect(versionsOf("/docs")).toEqual([]);
    const nb = languageOf("/no");
    expect(["/", "/#trail", "/pricing", "/docs", "/docs/security#keys"].map((p) => addressIn(nb, p))).toEqual(["/no", "/no#trail", "/no/priser", "/docs", "/docs/security#keys"]);
  });

  it("offers the one other language, on pages that it has and on those it hasn't", () => {
    expect(otherLanguages("/about")).toEqual([{ code: "nb", name: "Norsk", to: "/no/om", same: true }]);
    expect(otherLanguages("/no/om")).toEqual([{ code: "en", name: "English", to: "/about", same: true }]);
    expect(otherLanguages("/docs/agents")).toEqual([{ code: "nb", name: "Norsk", to: "/no", same: false }]);
  });

  it("has no address twice, and each under the front page of its language", () => {
    const addresses = LANGUAGES.flatMap((l) => Object.values(l.pages));
    expect(new Set(addresses).size).toBe(addresses.length);
    for (const l of LANGUAGES) for (const path of Object.values(l.pages)) expect(languageOf(path), path).toBe(l);
    for (const { content } of pagesIn(here("app/pages"))) expect(existsSync(/import Page from "([^"]+)"/.exec(content)![1]!)).toBe(true);
  });
});

describe("a third language", () => {
  // Esperanto, with every text in ⟦…⟧: the front page and the prices, and one text of the frame left out.
  const eo: Language = { code: "eo", name: "Esperanto", pages: { home: "/eo", pricing: "/eo/prezoj" } };
  const three = [...LANGUAGES, eo];
  let dir: string;
  const invented = (texts: Texts, without = "") => nest(new Map([...flatten(texts)].map(([name, text]): [string, Text] => [name, name === without ? "" : typeof text === "string" ? `⟦${text}⟧` : { one: `⟦${text.one}⟧`, other: `⟦${text.other}⟧` }])));
  const put = (file: string, texts: Texts) => writeFileSync(join(dir, "eo", `${file}.json`), JSON.stringify(texts));
  beforeAll(() => {
    cpSync(LOCALES, (dir = mkdtempSync(join(tmpdir(), "website-locales-"))), { recursive: true });
    mkdirSync(join(dir, "eo"));
    for (const file of [...TRANSLATED.home, ...TRANSLATED.pricing]) put(file, invented(files.en![file]!));
    put("frame", invented(files.en!.frame!, "links.why"));
    all = three;
  });
  afterAll(() => {
    all = LANGUAGES;
    rmSync(dir, { recursive: true });
  });
  /** What a page imports, as Vite gets it. */
  const load = (id: string) => {
    const plugin = textFiles(dir, three);
    return plugin.load.call({ addWatchFile: () => {} }, plugin.resolveId(id)!)!;
  };
  const texts = (id: string) => JSON.parse(load(id).replace(/^export default /, "").replace(/;$/, "")) as Texts;

  it("is taken by the check", () => {
    expect(checkFiles(dir, "apps/website/locales")).toEqual([]);
  });

  it("has its pages from the same files, each with its own texts only", () => {
    const pages = pagesIn("app/pages", three);
    expect(pages.map((p) => p.path)).toEqual(["/", "/pricing", "/about", "/privacy", "/accessibility", "/no", "/no/priser", "/no/om", "/no/personvern", "/no/tilgjengelighet", "/eo", "/eo/prezoj"]);
    const prices = pages.at(-1)!.content;
    expect(prices).toContain('import Page from "app/pages/pricing.vue"');
    expect([...prices.matchAll(/"#locales\/([^"]+)"/g)].map((m) => m[1])).toEqual(["eo/frame", "eo/pricing"]);
    expect(load("#locales")).toContain('"eo": () => import("#locales/eo")');
    expect(Object.keys(texts("#locales/eo"))).toEqual(["frame", "missing"]);
  });

  it("is offered beside the other two, and search engines hear of it", () => {
    expect(otherLanguages("/pricing", three).map((l) => [l.name, l.to, l.same])).toEqual([["Norsk", "/no/priser", true], ["Esperanto", "/eo/prezoj", true]]);
    expect(otherLanguages("/no/om", three).map((l) => [l.name, l.to, l.same])).toEqual([["English", "/about", true], ["Esperanto", "/eo", false]]);
    const heard = (path: string) => alternatesOf(path, "https://example.com", three).map((l) => `${l.hreflang} ${l.href}`);
    expect(heard("/eo/prezoj")).toEqual(["en https://example.com/pricing", "nb https://example.com/no/priser", "eo https://example.com/eo/prezoj", "x-default https://example.com/pricing"]);
    expect(heard("/about")).toEqual(["en https://example.com/about", "nb https://example.com/no/om", "x-default https://example.com/about"]);
    expect(heard("/docs")).toEqual([]);
    expect(["/pricing", "/about"].map((p) => addressIn(eo, p, three))).toEqual(["/eo/prezoj", "/about"]);
  });

  it("shows English where the frame isn't translated", () => {
    bringTexts("eo", { frame: texts("#locales/eo/frame"), pricing: texts("#locales/eo/pricing") });
    at("/eo/prezoj");
    const t = useTexts("frame");
    expect([t("links.docs"), t("links.why")]).toEqual(["⟦Docs⟧", `Why ${SITE.name}`]);
    expect(useTexts("pricing")("hosted.for", { count: 1 })).toMatch(/^⟦.*⟧$/);
  });

  it("isn't built with a page that lacks a text", () => {
    expect(untranslated("eo", "pricing", dir)).toEqual([]);
    put("pricing", invented(files.en!.pricing!, "hosted.title"));
    expect(untranslated("eo", "pricing", dir)).toEqual(["pricing.hosted.title"]);
    expect(untranslated("eo", "about", dir).length).toBe(words({ about: files.en!.about! }).size);
  });
});
