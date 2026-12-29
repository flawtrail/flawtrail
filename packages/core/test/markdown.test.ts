import { describe, expect, it } from "vitest";
import { build, docToMarkdown, markdownToBlocks, markdownToDoc, type DocNode } from "../src/index";
import { stopwatch } from "./worked";

// The assistant answers in a small markdown subset; it becomes document blocks.
describe("assistant markdown", () => {
  it("turns paragraphs, bold and italic into document content", () => {
    expect(markdownToBlocks("First **bold** and *soft*.\n\nSecond.")).toEqual([
      {
        type: "paragraph",
        content: [
          { type: "text", text: "First " },
          { type: "text", text: "bold", marks: [{ type: "bold" }] },
          { type: "text", text: " and " },
          { type: "text", text: "soft", marks: [{ type: "italic" }] },
          { type: "text", text: "." },
        ],
      },
      { type: "paragraph", content: [{ type: "text", text: "Second." }] },
    ]);
  });

  it("reads what a backslash protects as plain text", () => {
    const text = (md: string) => markdownToBlocks(md)[0]?.content;
    expect(text(String.raw`\*.example.com and \*.test.com`)).toEqual([{ type: "text", text: "*.example.com and *.test.com" }]);
    expect(text(String.raw`**a \* b** \_x\_`)).toEqual([{ type: "text", text: "a * b", marks: [{ type: "bold" }] }, { type: "text", text: " _x_" }]);
    // Within code, and before anything else, it is just a backslash.
    expect(text("`a\\*b` C:\\temp")).toEqual([{ type: "text", text: "a\\*b", marks: [{ type: "code" }] }, { type: "text", text: " C:\\temp" }]);
  });
  it.each(["*.example.com and *.test.com", "__init__ and svc_admin_", "\\\\server\\share", "# not a heading", "- not a list", "7. not a list", "[x](y) <b> `code`"])("gives back %s after writing and reading it", (words) => {
    const doc: DocNode = { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: words }] }] };
    expect(markdownToBlocks(docToMarkdown(doc))).toEqual(doc.content);
  });
  it("isn't kept busy by text full of signs", () => {
    const worked = stopwatch();
    for (const s of ["*a ", "_a", "\\*", "**\\a", "*\\"]) markdownToBlocks(s.repeat(20_000));
    expect(worked()).toBeLessThan(2000);
  });

  it("recognises bullet and numbered lists", () => {
    const [bullets, numbers] = markdownToBlocks("- one\n- two\n\n1. first\n2) second");
    expect(bullets!.type).toBe("bulletList");
    expect(bullets!.content).toHaveLength(2);
    expect(numbers!.type).toBe("orderedList");
    expect(JSON.stringify(numbers)).toContain("second");
  });

  it("flattens headings to paragraphs and keeps markup as literal text", () => {
    const blocks = markdownToBlocks("# Not a heading\n\n<script>alert(1)</script>");
    expect(blocks).toEqual([
      { type: "paragraph", content: [{ type: "text", text: "Not a heading" }] },
      { type: "paragraph", content: [{ type: "text", text: "<script>alert(1)</script>" }] },
    ]);
  });
});

describe("code in assistant markdown", () => {
  it("keeps fenced code as it is, between the steps around it", () => {
    const blocks = markdownToBlocks("1. Sign in.\n2. Send:\n\n   ```http\n   GET /a HTTP/1.1\n\n   # not a heading\n   ```\n3. See `id` in the answer.");
    expect(blocks.map((b) => b.type)).toEqual(["orderedList", "codeBlock", "orderedList"]);
    expect(blocks[1]).toEqual({ type: "codeBlock", attrs: { language: "http" }, content: [{ type: "text", text: "GET /a HTTP/1.1\n\n# not a heading" }] });
    expect(blocks[2]!.attrs).toEqual({ start: 3 });
    expect(JSON.stringify(blocks[2])).toContain('"marks":[{"type":"code"}]');
  });

  it("joins items split by blank lines and lines that continue an item", () => {
    const blocks = markdownToBlocks("Do this:\n- one\n  and more\n\n- two\n\nDone.");
    expect(blocks.map((b) => b.type)).toEqual(["paragraph", "bulletList", "paragraph"]);
    expect(blocks[1]!.content).toHaveLength(2);
    expect(JSON.stringify(blocks[1])).toContain("one and more");
  });

  it("leaves names with underscores and sums alone, and closes code that never ends", () => {
    expect(JSON.stringify(markdownToBlocks("the payment_id_field is 2 * 3 * 4"))).not.toContain("marks");
    expect(markdownToBlocks("```\nabc")[0]).toMatchObject({ type: "codeBlock", content: [{ text: "abc" }] });
  });
});

// A plugin's README, written by someone nobody knows.
describe("full Markdown", () => {
  const blocks = (md: string) => markdownToBlocks(md, { full: true });
  const text = (value: string, ...marks: object[]) => ({ type: "text", text: value, ...(marks.length && { marks }) });
  const link = (href: string) => ({ type: "link", attrs: { href } });

  it("reads headings, links, pictures, tables and quotes", () => {
    expect(blocks("## Set *it* up\nOpen [the **docs**](https://a.example/x) or <https://b.example>.\n\n---\n![The panel](./screenshots/panel.png \"In a finding\") ![](b.png)\n\n> Careful\n> now")).toEqual([
      { type: "heading", attrs: { level: 2 }, content: [text("Set "), text("it", { type: "italic" }), text(" up")] },
      { type: "paragraph", content: [text("Open "), text("the ", link("https://a.example/x")), text("docs", { type: "bold" }, link("https://a.example/x")), text(" or "), text("https://b.example", link("https://b.example")), text(".")] },
      { type: "horizontalRule" },
      { type: "image", attrs: { src: "./screenshots/panel.png", alt: "The panel", caption: "In a finding" } },
      { type: "image", attrs: { src: "b.png", alt: "", caption: "" } },
      { type: "blockquote", content: [{ type: "paragraph", content: [text("Careful now")] }] },
    ]);
    const [table] = blocks("| To | What |\n|:--|---|\n| a\\|b | `x` |\n| only one |\nAfter");
    expect(table!.content!.map((r) => r.content!.map((c) => [c.type, c.content![0]!.content!.map((t) => t.text).join("")]))).toEqual([
      [["tableHeader", "To"], ["tableHeader", "What"]],
      [["tableCell", "a|b"], ["tableCell", "x"]],
      [["tableCell", "only one"], ["tableCell", ""]],
    ]);
  });
  it("keeps a list inside a list", () => {
    const shape = (n: { type: string; text?: string; content?: object[] }): unknown => (n.type === "text" ? n.text : n.type === "paragraph" ? (n.content as { text: string }[]).map((t) => t.text).join("") : [n.type, ...(n.content ?? []).map((c) => shape(c as never))]);
    const li = (...x: unknown[]) => ["listItem", ...x];
    expect(blocks("- a\n  - b\n    more\n      - c\n\n  1. d\n- e\n\n1. f\n   - g").map(shape)).toEqual([
      ["bulletList", li("a", ["bulletList", li("b more"), li("c")], ["orderedList", li("d")]), li("e")],
      ["orderedList", li("f", ["bulletList", li("g")])],
    ]);
    expect(markdownToBlocks("- a\n  - b").map(shape)).toEqual([["bulletList", li("a"), li("b")]]);
  });
  it("reads struck out text, line breaks and code with a backtick in it", () => {
    expect(blocks("~~old **way**~~ new")[0]!.content).toEqual([text("old ", { type: "strike" }), text("way", { type: "bold" }, { type: "strike" }), text(" new")]);
    expect(blocks("one  \ntwo\\\nthree\nfour  ")[0]!.content).toEqual([text("one"), { type: "hardBreak" }, text("two"), { type: "hardBreak" }, text("three four")]);
    expect(blocks("- one  \n  two")[0]!.content![0]!.content![0]!.content).toEqual([text("one"), { type: "hardBreak" }, text("two")]);
    expect(blocks("`` echo `id` `` and ``a`b``")[0]!.content).toEqual([text("echo `id`", { type: "code" }), text(" and "), text("a`b", { type: "code" })]);
  });
  it("links only to the web, and shows no picture in the middle of a sentence", () => {
    expect(blocks("[a](javascript:alert) [b](../other.md) [c](data:text/html,x) and ![d](d.png)")).toEqual([{ type: "paragraph", content: ["a", " ", "b", " ", "c", " and ", "d"].map((t) => text(t)) }]);
  });
  it("leaves all of that out for the assistant", () => {
    const md = "[a](https://a.example)\n![b](b.png)\n> c\n~~e~~  \n| d |\n|---|";
    expect(JSON.stringify(markdownToBlocks(md))).not.toMatch(/link|"image"|blockquote|table|strike|hardBreak/);
  });
  it("puts quotes in quotes together, however many", () => {
    expect(blocks("> > a\n>> b\n>     c")).toEqual([{ type: "blockquote", content: [{ type: "paragraph", content: [text("a b c")] }] }]);
    expect(blocks(`${"> \u00a0".repeat(6000)}a`)).toEqual([{ type: "blockquote", content: [{ type: "paragraph", content: [text("a")] }] }]);
  });
  it("takes no time over a file made to be slow", () => {
    const worked = stopwatch();
    markdownToBlocks(`- a\n${" \n".repeat(100_000)}- b`);
    for (const s of ["[", "![", "[a](", "[a](b \"", "**a", "*a ", "|", "|-", "> ", "# ", "<https://", "`", "``", "``a` ", "~~", "~~a", "a  ", "_a", "- ", " "]) {
      blocks(s.repeat(100_000 / s.length));
      blocks(`${s}\n`.repeat(100_000 / (s.length + 1)));
    }
    expect(worked()).toBeLessThan(2000);
  });
});

describe("content as Markdown", () => {
  const { p, h, ul, ol, tasks, table, code, quote, figure, link, b, i, text } = build;
  const doc = (...content: DocNode[]): DocNode => ({ type: "doc", content });

  it("writes the blocks people use", () => {
    expect(
      docToMarkdown(doc(h(2, "Steps"), p("Open ", b("the page"), " and ", i("wait"), ". See ", link("docs", "https://x.example/a(b)"), "."), ol("One", "Two"), ul("a", [p("b"), ul("c")]), tasks([true, "done"]), table([["Host", "Port"], ["a|b", "443"]]), quote("Said"))),
    ).toBe(
      ["## Steps", "Open **the page** and *wait*. See [docs](https://x.example/a%28b%29).", "1. One\n2. Two", "- a\n- b\n  - c", "- [x] done", "| Host | Port |\n| --- | --- |\n| a\\|b | 443 |", "> Said"].join("\n\n"),
    );
  });
  it("keeps text from turning into formatting", () => {
    expect(docToMarkdown(doc(p("# not a heading"), p("7. not a list"), p("<script> *x* [y](z)"), p(text("a`b", "code"))))).toBe("\\# not a heading\n\n7\\. not a list\n\n\\<script> \\*x* [y\\](z)\n\n``a`b``");
    expect(docToMarkdown(doc(code("http", "a\n```\nb")))).toBe("````http\na\n```\nb\n````");
    expect(docToMarkdown(doc(p(link("x", "javascript:alert(1)"))))).toBe("x");
  });
  it("puts no backslash where nothing would change", () => {
    const same = ["__data.json and _app", "Open snake_case_name in src/__init.py", "*.example.com and 2 * 3 * 4", "https://a.example/_x_/a_b?q=*&r=*1", "Set-Cookie: __Host-id=1; Path=/", "a < b, List [1] (see 2) & more", "Try ~/a and C:\\Users\\kim", "It costs 5. No - 6!", "| not a table |"];
    for (const words of same) expect(docToMarkdown(doc(p(words))), words).toBe(words);
    expect(docToMarkdown(doc(p("__init__.py"), p("*.a.example and api*.b.example"), p("--- "), p("C:\\*"), p("&lt;")))).toBe("\\_\\_init__.py\n\n\\*.a.example and api*.b.example\n\n\\---\n\nC:\\\\*\n\n\\&lt;");
  });
  it("writes steps that were numbered by hand as steps", () => {
    const br = { type: "hardBreak" };
    expect(docToMarkdown(doc(p("1. Open the page"), p("2. Send:"), code("http", "GET / HTTP/1.1"), p("3. Look"), p("5. In 2026."), p("2026. A year")))).toBe("1. Open the page\n\n2. Send:\n\n```http\nGET / HTTP/1.1\n```\n\n3. Look\n\n5\\. In 2026.\n\n2026\\. A year");
    expect(docToMarkdown(doc({ type: "paragraph", content: [text("1. Sign in"), br, text("2. Wait"), br, text("- a dash")] }))).toBe("1. Sign in  \n2. Wait  \n\\- a dash");
  });
  it.each([
    "Files: __data.json, __init__.py, snake_case, _private_ and *.example.com, *.example.org",
    "See https://a.example/_next_/a_b?q=*&r=*1 and [the *docs*](https://b.example/x_y_).",
    "Host: a.example\nX-Forwarded-For: 127.0.0.1\nSet-Cookie: __Secure-a=_b_; Path=/*",
    "It writes <script>alert(`1`)</script> and <img src=x onerror=alert(1)>, or &lt;b&gt; as text.",
    "1. Open `/a_b`.\n2. Send:\n\n```http\nGET /*?a=_b_ HTTP/1.1\n\n# *x*\n```\n\n3. Look at **the answer**.\n   It says ***yes***.",
    "## What\n\n- one\n  - two_a_\n- ~~three~~ \\*four\\*\n\n> A quote\n> 1. with a step\n\n---\n\nC:\\temp\\*.log and \\\\server\\share",
    "| Name | Value |\n|---|---|\n| `a|b` | x \\| y |\n| *.a_b_ | **z** |",
    "2 * 3 * 4 = 24, a*b*c, ~5 ~6~ and `` a`b `` with a lone ` too",
  ])("says the same after writing and reading it: %s", (md) => {
    const once = markdownToDoc(md, { full: true, breaks: true });
    expect(markdownToDoc(docToMarkdown(once), { full: true, breaks: true })).toEqual(once);
  });
  it("isn't kept busy by a long text full of signs", () => {
    const worked = stopwatch();
    for (const s of ["*a ", "_a", "a_ ", "`", "a` ", "~~", "\\", "[", "](", "https://", "1. ", "&", "<a", "- : | "]) docToMarkdown(doc(p(s.repeat(100_000 / s.length)), p(...Array.from({ length: 5000 }, () => b(s)))));
    for (const s of ["-", "- ", "|-", "* ", "_ "]) docToMarkdown(doc(p(`${s.repeat(100_000 / s.length)}a`)));
    expect(worked()).toBeLessThan(2000);
  });
  it("lets the caller place pictures, and copes with nothing", () => {
    expect(docToMarkdown(doc(figure({ assetId: "a1", caption: "Login" })), (n) => `![${n.attrs?.caption}](${n.attrs?.assetId}.png)`)).toBe("![Login](a1.png)");
    expect(docToMarkdown(null)).toBe("");
  });
});
