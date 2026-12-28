import { describe, expect, it } from "vitest";
import type { DocNode } from "@flawtrail/core";
import { normalizeDocument } from "@flawtrail/editor/collab";
import { isBlank, textForAgent, writeForAgent } from "../server/utils/agent-text";

// The texts of a report as an agent reads and writes them: as Markdown, with a mark for
// everything that Markdown has no words for.

const text = (t: string, ...marks: string[]): DocNode => ({ type: "text", text: t, ...(marks.length && { marks: marks.map((type) => ({ type })) }) });
const p = (...content: (DocNode | string)[]): DocNode => ({ type: "paragraph", content: content.map((c) => (typeof c === "string" ? text(c) : c)) });
const doc = (...content: DocNode[]): DocNode => normalizeDocument({ type: "doc", content });
const figure: DocNode = { type: "figure", attrs: { assetId: "a1", caption: "The *order* of B" } };
const chart: DocNode = { type: "componentBlock", attrs: { name: "severity-chart", props: { size: 2 } } };
const chip: DocNode = { type: "componentInline", attrs: { name: "status", props: { label: "Open" } } };
const cell = (type: string, t: string, attrs = {}): DocNode => ({ type, attrs, content: [p(t)] });
const row = (type: string, ...cells: string[]): DocNode => ({ type: "tableRow", content: cells.map((c) => cell(type, c)) });
const table: DocNode = { type: "table", content: [row("tableHeader", "Host", "Open"), row("tableCell", "a.example", "443")] };
const merged: DocNode = { type: "table", content: [{ type: "tableRow", content: [cell("tableHeader", "Host", { colspan: 2 })] }, row("tableCell", "a.example", "443")] };
const types = (d: DocNode) => (d.content ?? []).map((n) => n.type);
const again = (d: DocNode, change: (md: string) => string = (md) => md, ...rest: [Parameters<typeof writeForAgent>[2]?]) => writeForAgent(change(textForAgent(d).markdown), d, ...rest);

const RICH = doc(
  { type: "heading", attrs: { level: 2 }, content: [text("What we found")] },
  p("Any ", text("customer", "bold"), " reads the orders of others. It is ", chip, " today."),
  figure,
  { type: "bulletList", content: [{ type: "listItem", content: [p("First")] }, { type: "listItem", content: [p("Second"), { type: "codeBlock", attrs: { language: "http" }, content: [text("GET /orders/2\n\nHost: a")] }] }] },
  chart,
  table,
  merged,
  { type: "callout", attrs: { tone: "danger" }, content: [p("Fix this first.")] },
  p("The end."),
);

describe("a text as an agent reads it", () => {
  it("is Markdown, with a mark for what stays as it is", () => {
    expect(textForAgent(RICH)).toEqual({
      markdown: [
        "## What we found",
        "Any **customer** reads the orders of others. It is {{keep 1: Component, status}} today.",
        "{{keep 2: Figure, The order of B}}",
        "- First\n- Second\n\n  ```http\n  GET /orders/2\n\n  Host: a\n  ```",
        "{{keep 3: Component, severity-chart}}",
        "| Host | Open |\n| --- | --- |\n| a.example | 443 |",
        "{{keep 4: Table, Hosta.example443}}",
        "{{keep 5: Box, Fix this first.}}",
        "The end.",
      ].join("\n\n"),
      kept: [{ label: "Component, status", inline: true }, { label: "Figure, The order of B", inline: false }, { label: "Component, severity-chart", inline: false }, { label: "Table, Hosta.example443", inline: false }, { label: "Box, Fix this first.", inline: false }],
    });
    expect(textForAgent(null)).toEqual({ markdown: "", kept: [] });
  });
  it("is blank without a word or a picture in it", () => {
    for (const d of [null, undefined, doc({ type: "paragraph" })]) expect(isBlank(d)).toBe(true);
    for (const d of [doc(p("x")), doc(figure), RICH]) expect(isBlank(d)).toBe(false);
  });
});

describe("a text that an agent sends back", () => {
  it("changes nothing when it is the same", () => {
    expect(again(RICH)).toEqual({ doc: RICH, putBack: [], gone: [] });
  });

  it("changes what is different, and leaves the rest with all it had", () => {
    const seen = doc({ type: "paragraph", content: [{ type: "text", text: "Read this", marks: [{ type: "highlight", attrs: { color: "#ff0" } }, { type: "comment", attrs: { threadId: "t1" } }] }] }, p("Old words."), figure, p("Last."));
    const now = again(seen, (md) => md.replace("Old words.", "New **words**.\n\nAnd one more."));
    expect(now.doc).toEqual(doc(seen.content![0]!, p("New ", text("words", "bold"), "."), p("And one more."), figure, p("Last.")));
  });

  it("moves a part, and puts back one that isn't mentioned", () => {
    const seen = doc(figure, p("One."), chart, p("Two."));
    expect(types(again(seen, () => "One.\n\nTwo.\n\n{{keep 2}}\n\n{{ keep 1 : Figure }}").doc)).toEqual(["paragraph", "paragraph", "componentBlock", "figure"]);
    const without = again(seen, () => "Something else.");
    expect(types(without.doc)).toEqual(["figure", "paragraph", "componentBlock"]);
    expect(without).toMatchObject({ putBack: ["Figure, The order of B", "Component, severity-chart"], gone: [] });
    expect(types(again(seen, () => "").doc)).toEqual(["figure", "componentBlock"]);
  });

  it("keeps a part of a sentence where the agent leaves it, and says when it went", () => {
    const seen = doc(p("It is ", chip, " now."));
    expect(again(seen, () => "Since May it is {{keep 1}}.").doc).toEqual(doc(p("Since May it is ", chip, ".")));
    expect(again(seen, () => "It is open.")).toEqual({ doc: doc(p("It is open.")), putBack: [], gone: ["Component, status"] });
  });

  it("says what is wrong with a mark", () => {
    const seen = doc(figure, p("One."));
    expect(() => again(seen, () => "{{keep 2}}")).toThrow("{{keep 2}} isn't in this text. It has only {{keep 1}}.");
    expect(() => again(seen, () => "{{keep 1}}\n\n{{keep 1}}")).toThrow("{{keep 1}} is there twice.");
    for (const md of ["See {{keep 1}} here.", "- {{keep 1}}", "> {{keep 1}}"]) expect(() => again(seen, () => md), md).toThrow("{{keep 1}} has to stand on a line of its own");
    expect(() => again(doc(p("One.")), () => "{{keep 1}}")).toThrow("It has no parts to keep.");
    // In code it is only text.
    expect(again(seen, () => "{{keep 1}}\n\n`{{keep 1}}`\n\n```\n{{keep 9}}\n```").doc.content).toHaveLength(3);
  });

  it("writes a table and code anew, and keeps the end of a line", () => {
    const now = again(RICH, (md) => md.replace("| a.example | 443 |", "| a.example | 443 |\n| b.example | 22 |").replace("GET /orders/2", "GET /orders/3").replace("The end.", "The end.\nReally."));
    expect(now.doc.content!.find((n) => n.type === "table")!.content).toHaveLength(3);
    expect(now.doc.content!.at(-1)).toEqual(doc(p("The end.", { type: "hardBreak" }, "Really.")).content![0]);
    expect(JSON.stringify(now.doc)).toContain("GET /orders/3");
    expect(JSON.stringify(now.doc)).not.toContain("GET /orders/2");
  });

  it("is text and nothing else, whatever is in it", () => {
    const hostile = ['<img src=x onerror="alert(1)">', "<script>alert(1)</script>", "[here](javascript:alert(1))", "[here](data:text/html,x)", "[mine](/settings)", "**`<b>`** ***a** b*", "##### deep"].join("\n\n");
    const { doc: made } = writeForAgent(hostile, null);
    expect(types(made)).toEqual(["paragraph", "paragraph", "paragraph", "paragraph", "paragraph", "paragraph", "heading"]);
    expect(JSON.stringify(made)).not.toMatch(/"link"|"href"|"src"/);
    expect(JSON.stringify(writeForAgent("[docs](https://docs.example/a)", null).doc)).toContain('"href":"https://docs.example/a"');
    for (const md of ["![x](https://evil.example/a.png)", "![x](/api/assets/a2)", "> ![x](evidence:e1)"]) expect(() => writeForAgent(md, null), md).toThrow("A picture can't be put in this text");
    expect(isBlank(writeForAgent(" \n\n ", null).doc)).toBe(true);
    expect(types(writeForAgent(">\n\nafter", null).doc)).toEqual(["paragraph"]);
  });

  it("isn't kept busy by very many blocks", () => {
    const lines = (from: number) => Array.from({ length: 9000 }, (_, i) => `n${(i * 7 + from) % 9000}`).join("\n\n");
    const started = performance.now();
    writeForAgent(lines(3), writeForAgent(lines(0), null).doc);
    expect(performance.now() - started).toBeLessThan(8000);
  });
});
