import { describe, expect, it } from "vitest";
import { COMMON_SYNONYMS, build, docPlainText, reusableText, similarity, titleWords, withoutSynonyms, writtenParts, type DocNode, type SimilarFacts } from "../src";

const about = (title: string, more: Partial<SimilarFacts> = {}): SimilarFacts => ({ title, cwe: "", systemId: null, ...more });
const alike = (a: SimilarFacts, b: SimilarFacts) => similarity(a, b, COMMON_SYNONYMS);

describe("found before", () => {
  it("reads a title without its small words, in the singular", () => {
    expect([...titleWords("Any merchant can refund another merchant's payments")]).toEqual(["merchant", "refund", "another", "payment"]);
    expect([...titleWords("Passordet kan gjettes på innloggingen")]).toEqual(["passordet", "gjette", "innloggingen"]);
    expect([...titleWords("Access policies")]).toEqual(["access", "policy"]);
  });

  it("knows that two names are the same thing", () => {
    expect(alike(about("Stored XSS in the comment field"), about("Stored cross-site scripting in comments"))).toBeGreaterThan(0.5);
    expect(withoutSynonyms("2FA and multi-factor", COMMON_SYNONYMS)).toMatch(/^(synonym\d+) and \1$/);
    // Whatever somebody has written as a term, it comes to an end.
    expect(withoutSynonyms("synonym0 synonym0", [["synonym0", "x"]])).toBe("synonym0 synonym0");
  });

  it("finds the same problem, and not whatever shares a word with it", () => {
    const refund = about("Any merchant can refund another merchant's payments", { cwe: "639", systemId: "s1" });
    expect(alike(refund, about("Merchants can refund payments of others"))).toBeGreaterThan(0.5);
    expect(alike(refund, about("Refund form has no CSRF token", { cwe: "352" }))).toBe(0);
    expect(alike(refund, about("Invoices of others can be read", { cwe: "639" })), "the same CWE alone is not enough").toBe(0);
    expect(alike(refund, about("Invoices of others can be read", { cwe: "639", systemId: "s1" })), "on the same system it is").toBeGreaterThan(0);
    expect(alike(about("One"), about("Two"))).toBe(0);
    expect(alike(about(""), about(""))).toBe(0);
    expect(alike(about("One", { templateId: "t" }), about("Two", { templateId: "t" }))).toBeGreaterThan(0);
  });

  it("puts the surest first", () => {
    const me = about("TLS 1.0 is still accepted", { cwe: "327", systemId: "s1" });
    const same = alike(me, about("TLS 1.0 still accepted", { cwe: "327", systemId: "s1" }));
    const elsewhere = alike(me, about("TLS 1.0 still accepted", { cwe: "327", systemId: "s2" }));
    expect(same).toBeGreaterThan(elsewhere);
    expect(elsewhere).toBeGreaterThan(alike(me, about("SSL 3 is accepted")));
  });

  it("takes the text along without its comments and pictures", () => {
    const text: DocNode = {
      type: "doc",
      content: [
        { type: "paragraph", content: [{ type: "text", text: "The portal ", marks: [{ type: "bold" }] }, { type: "text", text: "trusts the id.", marks: [{ type: "comment", attrs: { id: "c1" } }, { type: "italic" }] }] },
        build.figure({ assetId: "a1", caption: "Kystbanken's portal" }),
        build.ul("One"),
        { type: "blockquote", content: [build.figure({ assetId: "a2" })] },
        { type: "componentBlock", attrs: { name: "own", props: { picture: { assetId: "a3" } } } },
      ],
    };
    const out = reusableText(text)!;
    expect(JSON.stringify(out)).not.toMatch(/comment|assetId|figure|Kystbanken/);
    expect(docPlainText(out)).toBe("The portal trusts the id.\nOne");
    expect(out.content!.map((n) => n.type)).toEqual(["paragraph", "bulletList", "blockquote"]);
    expect(out.content![2]!.content).toEqual([{ type: "paragraph" }]);
    expect(text.content).toHaveLength(5);
    expect(reusableText({ type: "doc", content: [build.figure({ assetId: "a1", caption: "Only a picture" })] })).toBeNull();
    expect(reusableText(null)).toBeNull();
    expect(writtenParts({ description: text, impact: { type: "doc", content: [{ type: "paragraph" }] }, steps: null })).toEqual(["description"]);
    // A picture without a caption is something that somebody put there.
    expect(writtenParts({ impact: { type: "doc", content: [build.figure({ assetId: "a1" })] } })).toEqual(["impact"]);
  });
});
