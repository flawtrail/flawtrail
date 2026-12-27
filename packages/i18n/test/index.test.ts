import { beforeAll, describe, expect, it } from "vitest";
import { addTexts, fill, isText, languageInEnglish, languageName, localeOf, matchLanguage, pieces, pluralOf, text, wantedLanguages, type TextKey } from "../src/index.ts";

const key = (k: string) => k as TextKey;

beforeAll(() => {
  addTexts("en", "home", { title: "Home", only: "Only in English", left_one: "{{count}} day", left_other: "{{count}} days", hello: "Hello {{name}}" });
  addTexts("nb", "home", { title: "Hjem", only: "", left_one: "{{count}} dag", left_other: "{{count}} dager" });
  addTexts("pl", "home", { left_one: "{{count}} dzień", left_few: "{{count}} dni", left_many: "{{count}} dni!", left_other: "{{count}} dnia" });
  addTexts("fr", "home", { left_one: "{{count}} jour", left_many: "", left_other: "{{count}} jours" });
});

describe("a text", () => {
  it("is in the language, and in English when it isn't translated", () => {
    expect(text("nb", key("home.title"))).toBe("Hjem");
    expect(text("nb", key("home.only"))).toBe("Only in English");
    expect(text("nb", key("home.hello"), { name: "Aisha" })).toBe("Hello Aisha");
    expect(text("de", key("home.title"))).toBe("Home");
    expect(text("nb", key("home.nowhere"))).toBe("home.nowhere");
  });
  it("has the plural form of the language", () => {
    expect([0, 1, 2].map((count) => text("en", key("home.left"), { count }))).toEqual(["0 days", "1 day", "2 days"]);
    expect([1, 3, 5, 22].map((count) => text("pl", key("home.left"), { count }))).toEqual(["1 dzień", "3 dni", "5 dni!", "22 dni"]);
    // A form that is only for millions may be left empty.
    expect(text("fr", key("home.left"), { count: 1_000_000 })).toBe("1000000 jours");
    expect(pluralOf("pl", 3)).toBe("few");
  });
  it("never reads a value as a part of the text", () => {
    expect(fill("{{a}} and {{b}}", { a: "{{b}}", b: "$& <b>x</b>" })).toBe("{{b}} and $& <b>x</b>");
    expect(fill("{{constructor}} {{missing}}", {})).toBe("{{constructor}} {{missing}}");
    expect(fill("Remove {{name}}?", { name: undefined })).toBe("Remove ?");
    expect(fill("{{n}}", { n: 1234 }, (n) => n.toLocaleString("en-GB"))).toBe("1,234");
  });
  it("doesn't find what every object has", () => {
    for (const k of ["home.constructor", "home.__proto__.toString", "constructor.name", "home"]) expect(isText(k)).toBe(false);
    expect(isText("home.title")).toBe(true);
    expect(isText("home.left")).toBe(true);
  });
  it("comes in pieces, for a link in it", () => {
    expect(pieces("Read <link>the guide</link>, {{name}}.", ["link", "name"])).toEqual([{ text: "Read " }, { name: "link", text: "the guide" }, { text: ", " }, { name: "name", text: null }, { text: "." }]);
    expect(pieces("Read <link>the guide</link>.", [])).toEqual([{ text: "Read <link>the guide</link>." }]);
  });
});

describe("languages", () => {
  const have = ["en", "nb", "pt-BR", "pt-PT", "zh-Hant"];
  it("are found from what a browser asks for", () => {
    expect(["no", "nb-NO", "nn", "en-US", "pt", "pt-PT", "zh-TW", "zh-CN", "de", "", "x y"].map((t) => matchLanguage(t, have))).toEqual(["nb", "nb", null, "en", "pt-BR", "pt-PT", "zh-Hant", null, null, null, null]);
    expect(wantedLanguages("de;q=0.7, nb-NO, *;q=0.1, en;q=0.9, fr;q=0")).toEqual(["nb-NO", "en", "de"]);
    expect(wantedLanguages(null)).toEqual([]);
  });
  it("say by their code what they are called and how they write dates", () => {
    expect(["en", "nb", "de", "pt-BR", "", null, "not a language"].map(localeOf)).toEqual(["en-GB", "nb-NO", "de-DE", "pt-BR", "en-GB", "en-GB", "en-GB"]);
    expect(languageName("nb")).toBe("Norsk bokmål");
    expect(languageInEnglish("nb")).toBe("Norwegian Bokmål");
  });
});
