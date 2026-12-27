import { describe, expect, it } from "vitest";
import { flatten, isTranslated, nest, percent, progress, sourceProblems, translationProblems } from "../src/check.ts";
import { isLanguage, repeatedNames } from "../src/check-files.ts";
import type { Texts } from "../src/index.ts";

const english = { title: "Sign in", bye: "Bye {{name}}", guide: "Read <link>the guide</link>", days_one: "{{count}} day", days_other: "{{count}} days", site: "See https://flawtrail.com/docs" };
const wrong = (language: string, texts: Texts) => translationProblems(language, flatten(english), flatten(texts));

describe("a language file", () => {
  it("keeps its shape through flatten and nest", () => {
    const file = { a: { b: "x", c_one: "1", c_other: "2" }, d: "y" };
    expect([...flatten(file).keys()]).toEqual(["a.b", "a.c", "d"]);
    expect(nest(flatten(file))).toEqual(file);
  });
  it("has only names and texts", () => {
    const problems: string[] = [];
    flatten({ "Sign in": "x", n: 1, days: "x", days_one: "y" } as never, problems);
    expect(problems).toHaveLength(3);
  });
  it("is complete in English, with both plural forms", () => {
    expect(sourceProblems(flatten(english))).toEqual([]);
    expect(sourceProblems(flatten({ a: "", b_other: "x", c_one: "x", c_few: "y", c_other: "z" }))).toHaveLength(3);
  });
});

describe("a translation", () => {
  it("may be missing, and may be right", () => {
    expect(wrong("nb", { title: "", days_one: "", days_other: "" })).toEqual([]);
    expect(wrong("nb", { title: "Logg inn", bye: "Ha det, {{name}}", guide: "Les <link>veiledningen</link>", days_one: "Én dag", days_other: "{{count}} dager" })).toEqual([]);
  });
  it.each([
    ["a name that isn't in English", { nope: "x" }],
    ["a value that is missing", { bye: "Ha det" }],
    ["a value that has another name", { bye: "Ha det, {{navn}}" }],
    ["markup that is missing", { guide: "Les veiledningen" }],
    ["markup that isn't allowed", { title: "<b onclick=x>Logg inn</b>" }],
    ["an image", { title: "Logg inn <img src=x>" }],
    ["another address", { site: "Se https://evil.example/docs" }],
    ["an address that isn't in English", { title: "Logg inn på www.evil.example" }],
    ["a character that turns the text around", { title: "Logg \u202einn" }],
    ["half of the plural forms", { days_one: "{{count}} dag", days_other: "" }],
    ["no plural forms", { days: "{{count}} dager" }],
    ["a plural form the language hasn't got", { days_one: "x", days_few: "{{count}} y", days_other: "{{count}} dager" }],
    ["a lone brace", { title: "Logg {inn" }],
  ])("is refused with %s", (_, texts) => expect(wrong("nb", texts)).not.toEqual([]));
  it("needs the plural forms of its own language", () => {
    expect(wrong("pl", { days_one: "{{count}} dzień", days_few: "{{count}} dni", days_other: "{{count}} dnia" })).not.toEqual([]);
    expect(wrong("ja", { days_other: "{{count}}日" })).toEqual([]);
    // French has a form for millions, which nobody has to fill in.
    expect(isTranslated("fr", { one: "x", many: "", other: "y" })).toBe(true);
    expect(isTranslated("pl", { one: "x", few: "", many: "y", other: "z" })).toBe(false);
  });
  it("is 100% only when nothing is missing", () => {
    expect(percent({ texts: 1000, translated: 999 })).toBe(99);
    expect(percent(progress("nb", flatten(english), flatten({ title: "Logg inn" })))).toBe(20);
    expect(percent(progress("nb", flatten({}), undefined))).toBe(100);
  });
});

it("finds a name that is there twice", () => {
  expect(repeatedNames('{ "a": "x: {\\"a\\": 1}", "b": { "a": "y" }, "a": "z" }')).toEqual(["a"]);
});
it("knows the code of a language", () => {
  expect(["nb", "pt-BR", "zh-Hant"].map(isLanguage)).toEqual([true, true, true]);
  expect(["NB", "norsk", "pt_BR", "..", "zz"].map(isLanguage)).toEqual([false, false, false, false, false]);
});
