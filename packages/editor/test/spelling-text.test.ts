import { describe, expect, it } from "vitest";
import { getSchema } from "@tiptap/core";
import type { SpellingIssue } from "@flawtrail/core";
import { schemaExtensions } from "../src/schema";
import { BLOCK_SEPARATOR, HIDDEN, checkableText, hasWords, issuesPerText, textBlocks } from "../src/spelling-text";

// What the spelling checker gets to read, and how its answers find their way
// back to positions in the document.
const schema = getSchema(schemaExtensions());
type Inline = Record<string, unknown>;
const text = (t: string, ...marks: Inline[]): Inline => ({ type: "text", text: t, ...(marks.length ? { marks } : {}) });
const paragraph = (...content: Inline[]) => schema.nodeFromJSON({ type: "paragraph", content });
const code = { type: "code" };
const link = { type: "link", attrs: { href: "https://intranet.example" } };
/** The text with placeholders written as #, one for each hidden character. */
const seen = (...content: Inline[]) => checkableText(paragraph(...content)).replaceAll(HIDDEN, "#");
const issue = (offset: number, length: number, kind: SpellingIssue["kind"] = "spelling"): SpellingIssue => ({ offset, length, kind, rule: "R", label: "", message: "", replacements: [] });

describe("the text that is sent", () => {
  it("hides inline code, links and components, and keeps other formatting", () => {
    expect(seen(text("The "), text("id", code), text(" is "), text("very", { type: "bold" }), text(" weak."))).toBe("The ## is very weak.");
    expect(seen(text("See "), text("the wiki", link), text("."))).toBe("See ########.");
    expect(seen(text("a "), { type: "componentInline", attrs: { name: "x", props: {} } }, text(" b"))).toBe("a # b");
  });

  it("hides addresses, hosts and paths, but not the punctuation after them", () => {
    const hidden = (s: string) => seen(text(s)).replace(/#+/g, "#");
    expect(hidden("Open https://portal.example/a?b=1. Then stop.")).toBe("Open #. Then stop.");
    expect(hidden("Mail ola@corp.example, or api.corp.example:8443/v2.")).toBe("Mail #, or #.");
    expect(hidden("On 10.0.12.7:443 and 10.0.0.0/8 and fe80::1 it works.")).toBe("On # and # and # it works.");
    expect(hidden("Read /etc/passwd and C:\\Windows\\win.ini and \\\\srv\\share now")).toBe("Read # and # and # now");
    expect(hidden("Send <b>now</b> to blåbær.example")).toBe("Send #now# to #");
  });

  it("hides attacks that nobody marked as code", () => {
    const hidden = (s: string) => seen(text(s)).replace(/#+/g, "#");
    expect(hidden("<script>alert(1)")).toBe("#");
    expect(hasWords(checkableText(paragraph(text("<script>alert(1)"))))).toBe(false);
    expect(hidden("Type <script>fetch('//x')</script> as the name, or alert(1).")).toBe("Type # as the name, or #.");
    expect(hidden('It runs document.write(atob("PGI+")) and x.y(a, b), and {{7*7}} is 49.')).toBe("It runs # and #, and # is 49.");
    expect(hidden("Send ${jndi:ldap:x} or onerror=alert, then &lt;b.")).toBe("Send # or #, then #b.");
    for (const s of ["The finding(s) in the class(es) are fixed (all of them).", "A call (see below) = one request.", "Wait, a = b."]) expect(hidden(s)).toBe(s);
  });

  it("stays quick on text made to be slow", () => {
    const began = performance.now();
    for (const s of ["a(".repeat(9000), "<script>".repeat(2000), "a=".repeat(9000), "{".repeat(18_000), "&a".repeat(9000)]) checkableText(paragraph(text(s)));
    expect(performance.now() - began).toBeLessThan(1500);
  });

  it("hides identifiers and leaves ordinary words alone", () => {
    const hidden = (s: string) => seen(text(s)).replace(/#+/g, "#");
    expect(hidden("The id_token on srv-db01 (CVE-2026-1234) uses sha256 and getUser")).toBe("The # on # (#) uses # and #");
    for (const s of ["Read/write access, e.g. for the third-party API.", "It took 10 minutes and/or 5 tries: i.e. 50%.", "Kunden får blåbær."]) expect(hidden(s)).toBe(s);
  });

  it("keeps every position, also after emoji and line breaks", () => {
    const p = paragraph(text("😀 see "), text("a👩‍💻b", code), { type: "hardBreak" }, text("teh end"));
    const sent = checkableText(p);
    expect(sent).toHaveLength(p.content.size);
    const at = sent.indexOf("teh");
    expect(p.textBetween(at, at + 3)).toBe("teh");
    expect(sent).not.toContain("👩");
  });

  it("skips code blocks and finds text inside lists, tables and callouts", () => {
    const cell = (t: string) => ({ type: "tableCell", content: [{ type: "paragraph", content: [text(t)] }] });
    const doc = schema.nodeFromJSON({
      type: "doc",
      content: [
        { type: "heading", attrs: { level: 2 }, content: [text("Title")] },
        { type: "codeBlock", content: [text("curl secret")] },
        { type: "bulletList", content: [{ type: "listItem", content: [{ type: "paragraph", content: [text("item")] }] }] },
        { type: "table", content: [{ type: "tableRow", content: [cell("cell")] }] },
        { type: "callout", content: [{ type: "paragraph", content: [text("note")] }] },
      ],
    });
    const blocks = textBlocks(doc);
    expect(blocks.map(({ node }) => checkableText(node))).toEqual(["Title", "item", "cell", "note"]);
    for (const { node, start } of blocks) expect(doc.textBetween(start, start + node.content.size)).toBe(node.textContent);
  });

  it("doesn't bother with blocks that have no words", () => {
    expect(hasWords(HIDDEN.repeat(9))).toBe(false);
    expect(hasWords("7.5 / 10")).toBe(false);
    expect(hasWords("Ny")).toBe(true);
  });
});

describe("handing issues back to their blocks", () => {
  it("moves offsets into each block and drops what crosses the gap", () => {
    const texts = ["😀 teh cat", "a dgo"];
    const joined = texts.join(BLOCK_SEPARATOR);
    const found = issuesPerText(texts, [issue(joined.indexOf("teh"), 3), issue(joined.indexOf("dgo"), 3), issue(joined.indexOf("cat"), 7)]);
    expect(found.map((list) => list.map((i) => i.offset))).toEqual([[3], [2]]);
  });

  it("drops issues that would overwrite something hidden", () => {
    const t = `The ${HIDDEN}${HIDDEN}s are are\nare ${HIDDEN} ,`;
    const comma = t.length - 2;
    expect(issuesPerText([t], [issue(6, 1), issue(4, 3, "grammar"), issue(12, 7, "grammar")])).toEqual([[]]);
    expect(issuesPerText([t], [issue(8, 7, "grammar"), issue(comma, 2, "grammar")])[0]).toHaveLength(2);
  });
});
