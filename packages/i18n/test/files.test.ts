import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { checkFiles } from "../src/check-files.ts";
import { LOCALES, WEBSITE } from "../src/files.ts";
import { filledIn, textModules, texts, textsUsed, waitForTexts } from "../src/vite.ts";

it("the language files are in order", () => {
  expect(checkFiles()).toEqual([]);
  expect(checkFiles(WEBSITE, "apps/website/locales")).toEqual([]);
});

describe("the check", () => {
  let dir: string;
  beforeEach(() => cpSync(LOCALES, (dir = mkdtempSync(join(tmpdir(), "locales-"))), { recursive: true }));
  afterEach(() => rmSync(dir, { recursive: true, force: true }));
  const put = (path: string, content: string) => writeFileSync(join(dir, path), content);

  it("takes a language with only the reports in it", () => {
    mkdirSync(join(dir, "de"));
    put("de/reports.json", "{}");
    expect(checkFiles(dir)).toEqual([]);
  });
  it.each([
    ["a file that isn't JSON", "nb/ui.json", "{", "not valid JSON"],
    ["a list", "nb/ui.json", "[]", "one object"],
    ["an unknown name", "nb/ui.json", '{"nope":"x"}', "no such text"],
    ["an unknown file", "nb/nope.json", "{}", "no such file"],
    ["a change in English without a sync", "en/ui.json", '{"close":"Shut"}', "pnpm i18n:sync"],
  ])("finds %s", (_, path, content, what) => {
    put(path, content);
    expect(checkFiles(dir).join("\n")).toContain(what);
  });
  it("finds a folder that isn't a language", () => {
    mkdirSync(join(dir, "norsk"));
    expect(checkFiles(dir).join("\n")).toContain("isn't the code of a language");
  });
  it("says in which folder it is, and knows the files of the app only", () => {
    put("en/prices.json", '{"free":"Free"}');
    put(".synced/prices.json", '{"free":"Free"}');
    expect(checkFiles(dir)).toEqual(["locales/en/prices.json: a new area needs a line in packages/i18n/src/areas.ts"]);
    expect(checkFiles(dir, "apps/website/locales")).toEqual([]);
    put("nb/prices.json", '{"nope":"x"}');
    expect(checkFiles(dir, "apps/website/locales").join("\n")).toMatch(/^apps\/website\/locales\/nb\/prices\.json: /);
  });
});

describe("what is built", () => {
  const load = (id: string) => {
    const p = textModules();
    return p.load!.call({ addWatchFile: () => {} }, p.resolveId!(id)!)!;
  };
  it("has a text in English where a translation is missing", () => {
    const dir = mkdtempSync(join(tmpdir(), "locales-"));
    for (const l of ["en", "nb"]) mkdirSync(join(dir, l));
    writeFileSync(join(dir, "en/ui.json"), '{"a":"A","b":{"c":"C"}}');
    writeFileSync(join(dir, "nb/ui.json"), '{"a":"","b":{"c":"Å"}}');
    expect(filledIn("nb", "ui", dir)).toEqual({ a: "A", b: { c: "Å" } });
    rmSync(dir, { recursive: true });
  });
  it("offers each area of each language by itself", () => {
    expect(load("#texts/load")).toContain('"nb/home": () => import("#texts/nb/home")');
    expect(load("#texts/nb/home")).toMatch(/^export default \{"/);
    expect(textModules().resolveId!("vue")).toBeUndefined();
  });
  it("knows which texts a file uses", () => {
    expect(textsUsed('$t("ui.close") + $t(`terms.severity.${s}`) + can("settings.manage") + "ui.nope"')).toEqual(["ui.close", "terms.severity."]);
    expect(textsUsed('key.startsWith("errors.")')).toEqual([]);
    expect(textsUsed("$t(`errors.${name}`)")).toEqual(["errors."]);
  });
  it("waits for the texts of what is fetched later", () => {
    const waits = (code: string) => expect(waitForTexts(code)).toMatch(/import\([^)]*\)\.then\(async \((\w)\) => \(await __textsReady\(\), \1\.default \|\| \1\)\)/);
    waits('const a_lazy = __defineAsyncComponent(() => import("/a.vue").then(c => c.default || c));');
    waits('"default": defineAsyncComponent(() => import("/layouts/default.vue").then((m) => m.default || m))');
    const other = 'const { x } = await import("./x"); import("./y").then((m) => m.y);';
    expect(waitForTexts(other)).toBe(other);
  });
  it("has a file ask for its areas, and puts them into what is only in English", () => {
    const run = (mode: "fetched" | "english", ssr = false) => {
      const [, find, need] = texts(mode);
      find!.transform!('$t("ui.close")', "/app/a.vue");
      return need!.transform!("code", "/app/a.vue", { ssr })?.code;
    };
    expect(run("fetched")).toContain('__needTexts("ui")');
    expect(run("fetched", true)).toBeUndefined();
    expect(run("english")).toContain('import __texts0 from "#texts/en/ui"');
  });
  it("leaves out a folder that has texts of its own", () => {
    const [, find, need] = texts("english", "C:\\site\\app");
    const areas = (id: string) => (find!.transform!('$t("ui.close")', id), need!.transform!("code", id, {})?.code);
    expect(areas("C:/site/app/a.vue")).toBeUndefined();
    expect(areas("C:/site/app-of-others/a.vue")).toContain('"#texts/en/ui"');
  });
});
