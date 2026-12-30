import { describe, expect, it, vi } from "vitest";
import { namesKnown } from "@flawtrail/core";
import { isPentestTerm } from "../server/utils/pentest-vocabulary";
import { spellingEndpoint, spellingIssues } from "../server/utils/spelling";

// What the spelling route makes of LanguageTool's answers, without a server.
const match = (text: string, words: string, over: Record<string, unknown> = {}) => ({
  offset: text.indexOf(words),
  length: words.length,
  message: "Possible spelling mistake found.",
  shortMessage: "Spelling mistake",
  replacements: [],
  rule: { id: "MORFOLOGIK_RULE_EN_GB", issueType: "misspelling", category: { id: "TYPOS", name: "Possible Typo" } },
  context: { text },
  ...over,
});

describe("LanguageTool answers", () => {
  it("become a small shape with nothing else from the server", () => {
    const text = "😀 The aplication";
    const replacements = ["application", "", "x".repeat(300), "a", "b", "c", "d", "e"].map((value) => ({ value, shortDescription: "?" }));
    expect(spellingIssues(text, { software: { name: "LanguageTool" }, matches: [match(text, "aplication", { replacements })] })).toEqual([
      { offset: 7, length: 10, kind: "spelling", rule: "MORFOLOGIK_RULE_EN_GB", label: "Spelling mistake", message: "Possible spelling mistake found.", replacements: ["application", "a", "b", "c", "d"] },
    ]);
  });

  it("sorts issues into spelling, grammar and style", () => {
    const text = "a issue";
    const kind = (issueType: string, category: string) => spellingIssues(text, { matches: [match(text, "a", { rule: { id: "R", issueType, category: { id: category } } })] })[0]!.kind;
    expect(kind("misspelling", "TYPOS")).toBe("spelling");
    expect(kind("misspelling", "MISC")).toBe("grammar");
    expect(kind("style", "STYLE")).toBe("style");
  });

  it("leave out security terms, and lower case at the start of a block", () => {
    const text = "An SSRF by nmap\n\nmissing header. then";
    const upper = { rule: { id: "UPPERCASE_SENTENCE_START", issueType: "typographical", category: { id: "CASING" } } };
    const issues = spellingIssues(text, { matches: [match(text, "SSRF"), match(text, "nmap"), match(text, "missing", upper), match(text, "then", upper)] });
    expect(issues.map((i) => text.slice(i.offset, i.offset + i.length))).toEqual(["then"]);
  });

  it("are refused when they aren't what was asked for", () => {
    expect(() => spellingIssues("text", { error: "secret text" })).toThrow();
    expect(() => spellingIssues("text", { matches: [match("text", "text", { offset: -1 })] })).toThrow();
    expect(spellingIssues("text", { matches: [match("text", "text", { offset: 3 })] })).toEqual([]);
  });
});

describe("the vocabulary", () => {
  it("knows terms in any case, with plurals, possessives and compounds", () => {
    for (const w of ["SSRF", "IDORs", "WAF's", "WAF’s", "Nmap", "kerberoastable", "XSS/CSRF", "OWASP", "CWE", "CVSS", "OAuth", "JWTs"]) expect(isPentestTerm(w), w).toBe(true);
    for (const w of ["aplication", "teh", "s", "", "SSRF-teh"]) expect(isPentestTerm(w), w).toBe(false);
  });
});

describe("the names a text is about", () => {
  it("aren't mistakes, whole or in part, in any case and with an s", () => {
    const known = namesKnown(["Mossgate Museum", "Åse Lunde-Vik", "pay-api.example"]);
    for (const w of ["Mossgate", "Mossgate's", "MOSSGATE’S", "Mossgate Museum", "Åse", "Lunde-Vik", "Vik"]) expect(known(w), w).toBe(true);
    for (const w of ["Mosgate", "Mossgat", "Museum aplication", "", "'s"]) expect(known(w), w).toBe(false);
    expect(namesKnown([])("Mossgate")).toBe(false);
  });
});

describe("LANGUAGETOOL_URL", () => {
  it("accepts web addresses, with or without a path or closing slash", () => {
    expect(spellingEndpoint("http://languagetool:8010")?.href).toBe("http://languagetool:8010/v2/check");
    expect(spellingEndpoint("https://tools.example/lt/")?.href).toBe("https://tools.example/lt/v2/check");
  });

  it("turns the feature off when empty or not a web address", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(spellingEndpoint(undefined)).toBeNull();
    expect(spellingEndpoint(" ")).toBeNull();
    expect(warn).not.toHaveBeenCalled();
    expect(spellingEndpoint("file:///etc/passwd")).toBeNull();
    expect(spellingEndpoint("languagetool")).toBeNull();
    expect(warn).toHaveBeenCalledTimes(2);
    warn.mockRestore();
  });
});
