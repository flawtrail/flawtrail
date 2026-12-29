import { describe, expect, it } from "vitest";
import { linesOf } from "../src/finding-markdown";
import { build, docPlainText, docToMarkdown, pictureFiles, placePictures, readFindings, writeFinding, type DocNode, type FileFinding, type FindingToWrite } from "../src/index";
import { stopwatch } from "./worked";

const read = (md: string, name = "notes.md") => readFindings(md, name);
const only = (md: string, name?: string): FileFinding => {
  const { findings } = read(md, name);
  expect(findings).toHaveLength(1);
  return findings[0]!;
};
const text = (d: DocNode | null) => docPlainText(d);

const VECTOR = "CVSS:3.1/AV:N/AC:L/PR:L/UI:N/S:U/C:H/I:N/A:N";

describe("a finding as people write it", () => {
  it("reads properties on top and sections by their names", () => {
    const f = only(`---
title: "Any customer can read another customer's orders"
severity: High
cvss: ${VECTOR}
cwe: CWE-639
owasp: API1:2023
system: PAY
affected:
  - GET /api/v2/orders/{id}
  - 'https://api.example.com/api/*/orders/*'
references: [https://owasp.org/API-Security/, "https://example.com/a_b_c"]
tags: [idor, api]
---

## Description
The **order id** is all it takes.

## Impact
Everything ever ordered.

## Steps to reproduce
1. Sign in as A.
2. Ask for an order of B.

## Recommendation
Check who is asking.
`);
    expect(f).toMatchObject({
      title: "Any customer can read another customer's orders", severity: "high", cvssVector: VECTOR, cwe: "639", owasp: "API1:2023", system: "PAY",
      affected: ["GET /api/v2/orders/{id}", "https://api.example.com/api/*/orders/*"], references: ["https://owasp.org/API-Security/", "https://example.com/a_b_c"], tags: ["idor", "api"], warnings: [], evidence: [],
    });
    expect([f.description, f.impact, f.steps, f.recommendation].map(text)).toEqual(["The order id is all it takes.", "Everything ever ordered.", "Sign in as A.\nAsk for an order of B.", "Check who is asking."]);
  });

  it.each([
    ["in bold", `# SQL injection in search\n**Severity:** Critical\n**CVSS:** 9.8 (CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:H/A:H)\n**CWE:** 89\n**Affected:** https://a.example/search, https://b.example/search\n\n**Description**\nIt is there.\n\n**Fix:** Bind the values.`],
    ["on one line", `# SQL injection in search\n\n**Severity:** Critical · **CVSS:** 9.8 (\`CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:H/A:H\`) · **Status:** Open\n\n- CWE: 89\n- Affected: \`https://a.example/search\`, \`https://b.example/search\`\n\n## Summary\nIt is there.\n## Remediation\nBind the values.`],
    ["in a table", `# SQL injection in search\n| Field | Value |\n|---|---|\n| Severity | Critical |\n| CVSS | CVSS:3.0/AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:H/A:H |\n| CWE | CWE-89 |\n| Hosts | https://a.example/search<br>https://b.example/search |\n\n## Description\nIt is there.\n## Solution\nBind the values.`],
    ["in a table with one row", `# SQL injection in search\n| Severity | CVSS | Weakness | URL |\n|---|---|---|---|\n| Critical | AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:H/A:H | CWE-89 | https://a.example/search, https://b.example/search |\n\nIt is there.\n\nRecommendation:\n\nBind the values.`],
    ["as headings", `SQL injection in search\n=======================\n\n## Severity\nCritical\n## CVSS\nCVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:H/A:H\n## CWE\nCWE-89\n## Affected URLs\n- https://a.example/search\n- <https://b.example/search>\n\n## 1. Technical details:\nIt is there.\n\n## 2. How to fix\nBind the values.`],
    ["in Norwegian", `# SQL injection in search\n**Alvorlighetsgrad:** Kritisk\n**CVSS-vektor:** CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:H/A:H\n**Svakhet:** CWE-89\n\n**Berørte systemer:**\n- https://a.example/search\n- https://b.example/search\n\nIt is there.\n\n## Anbefaling\nBind the values.`],
  ])("reads properties %s", (_, md) => {
    const f = only(md);
    expect(f).toMatchObject({ title: "SQL injection in search", severity: "critical", cvssVector: "CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:H/A:H", cwe: "89", affected: ["https://a.example/search", "https://b.example/search"], warnings: [] });
    expect([text(f.description), text(f.recommendation)]).toEqual(["It is there.", "Bind the values."]);
  });

  it("takes notes without any structure as they are", () => {
    const f = only("Default password on the printer.\n\nadmin / admin works on http://10.0.0.7", "printer-default_password.md");
    expect(f).toMatchObject({ title: "printer default password", severity: "medium", warnings: ["No severity is given, so it is Medium for now."] });
    expect(text(f.description)).toContain("admin / admin works");
    expect(only("## What I did\nA\n## What happened\nB", "x.md").title).toBe("x");
    expect(read("").findings).toEqual([]);
    expect(only("# Only a title").warnings).toContain("It has a title but no text.");
  });

  it("takes numbers and ratings out of a title, and leaves the rest of it alone", () => {
    const title = (t: string) => {
      const f = only(`# ${t}\n## Impact\nx`);
      return [f.title, f.severity];
    };
    expect(title("PT-26-014-F07: Weak TLS")).toEqual(["Weak TLS", "medium"]);
    expect(title("Finding 3 - [High] Weak TLS")).toEqual(["Weak TLS", "high"]);
    expect(title("2.1 Weak `TLS` (Low)")).toEqual(["Weak TLS", "low"]);
    expect(title("Critical: Weak TLS")).toEqual(["Weak TLS", "critical"]);
    for (const t of ["CVE-2024-1234: Remote code execution", "10.0.0.1: SMB signing is off", "2FA can be skipped", "404 pages show the version", "Low-privileged users can export everything", "SHA-1 is used"]) expect(title(t)).toEqual([t, "medium"]);
  });

  it("derives a severity from the score, and says what it couldn't use", () => {
    expect(only(`# A\nCVSS: ${VECTOR}\n\ntext`)).toMatchObject({ severity: "medium", warnings: [] });
    expect(only("# A\nCVSS: 9.1\n\ntext")).toMatchObject({ severity: "critical", cvssVector: "", warnings: ["There is a CVSS score but no vector. Add the vector to keep the score."] });
    expect(only("# A\nSeverity: P1\nCVSS: CVSS:3.1/AV:N/AC:L\n\ntext").warnings).toEqual(["The CVSS vector isn't complete or valid, so it was left out.", "“P1” isn't a severity Flawtrail knows, so it is Medium for now."]);
    expect(only("# A\nSeverity: Low\nOWASP: Top 10\n\ntext").warnings).toEqual(["The OWASP category isn't one Flawtrail knows, so it was left out."]);
    expect(only("# A\nSeverity: Low\nOWASP: Broken Access Control\n\ntext").owasp).toBe("A01:2021");
  });

  it("keeps what it can't place in the description", () => {
    const f = only("# A\nSeverity: low\nTested by: Kim\n\n## Description\nOne.\n\n## Timeline\nTwo.\n\n## Proof of concept\nThree.\n\n## Steps to reproduce\nFour.\n\n## References\n- [Docs](https://a.example/x_(y))\n- CVE-2024-1234\n- The green book, page 12\n");
    expect(docToMarkdown(f.description)).toBe("Tested by: Kim\n\nOne.\n\n### Timeline\n\nTwo.\n\n### References\n\n- The green book, page 12");
    expect(text(f.steps)).toBe("Three.\nFour.");
    expect(f.references).toEqual(["https://a.example/x_(y)", "https://www.cve.org/CVERecord?id=CVE-2024-1234"]);
  });

  it("doesn't take code, or names inside a section, for structure", () => {
    const f = only("# A\nSeverity: high\n## Steps\n```sh\n# Impact\n**Severity:** low\n```\n### Impact\nmore\n**Fix** it now, then **fix: no**.\n## Impact\nReal");
    expect(text(f.steps)).toBe("# Impact\n**Severity:** low\nImpact\nmore Fix it now, then fix: no.");
    expect([f.severity, text(f.impact), f.recommendation]).toEqual(["high", "Real", null]);
  });

  it("leaves comments out, except in code", () => {
    const f = only("# A\nSeverity: low\n<!-- one line -->\n<!-- more\n## Impact\nlines --> after\n\nUse `<!--` or\n```html\n<!-- kept -->\n```\n<!-- never closed");
    expect(text(f.description)).toBe("after\nUse <!-- or\n<!-- kept -->\n<!-- never closed");
  });
});

describe("more than one finding in a file", () => {
  const two = [["Weak TLS", "low"], ["Open redirect", "medium"]];
  const titles = (md: string) => read(md).findings.map((f) => [f.title, f.severity]);

  it.each([
    ["one after the other", "# Weak TLS\nSeverity: low\n## Description\nx\n# Open redirect\nSeverity: medium\n## Description\ny"],
    ["under a title of the file", "# Findings of week 12\nHello\n\n## Weak TLS\nSeverity: low\n### Description\nx\n## Open redirect\nSeverity: medium\n### Impact\ny"],
    ["in a report", "# Report\n## Summary\nAll of it.\n## Scope\n- a.example\n## Findings\n| Number | Title |\n|---|---|\n| 1 | Weak TLS |\n\n### 1. Weak TLS\n**Severity:** Low\n#### Description\nx\n### 2. Open redirect\n**Severity:** Medium\n#### Description\ny\n## Appendix\nTools."],
    ["without any sections", "# Findings\n## [Low] Weak TLS\nx\n## [Medium] Open redirect\ny"],
    ["with properties for all", "---\ntitle: Week 12\nsystem: PAY\n---\n# Weak TLS (Low)\nx\n# Open redirect\ny"],
  ])("finds them %s", (_, md) => {
    expect(titles(md)).toEqual(two);
  });
  it("says when text belongs to none of them", () => {
    expect(read("# Report\nHello\n## A\nSeverity: low\n### Impact\nx\n## B\nSeverity: low\n### Impact\ny").leftover).toBe(true);
    expect(read("# A\n## Impact\nx\n# B\n## Impact\ny").leftover).toBe(false);
    expect(read("Hello\n# A\n## Impact\nx").leftover).toBe(false);
    expect(text(only("Hello\n# A\n## Impact\nx").description)).toBe("Hello");
  });
  it("gives them the properties on top of the file, but not its title", () => {
    expect(read("---\ntitle: T\nsystem: PAY\nseverity: low\n---\n# A\n## Impact\nx\n# B\nSeverity: high\n## Impact\ny").findings.map((f) => [f.title, f.system, f.severity])).toEqual([["A", "PAY", "low"], ["B", "PAY", "high"]]);
  });
});

describe("pictures and evidence", () => {
  it("finds pictures however they are written, and keeps their place", () => {
    const f = only(`# A
Severity: low
## Steps
1. Open the page ![Signed in as Kim](img/one.png) and wait.
2. See:
   ![](<img/two with space.png>)
3. ![[Pasted image 2024.png|400]]
4. Done \`![not](one.png)\`

| a | b |
|---|---|
| x ![](four.png "In a table") | y |
| z | w |

<img src="five.png" alt="Five" width="300"/>
![six][ref]

[ref]: data:image/png;base64,iVBORw0KGgo=
`);
    expect(pictureFiles(f)).toEqual(["img/one.png", "img/two with space.png", "Pasted image 2024.png", "four.png", "five.png", "data:image/png;base64,iVBORw0KGgo="]);
    expect(f.steps!.content!.map((n) => (n.type === "figure" ? n.attrs!.caption : n.type))).toEqual(["orderedList", "Signed in as Kim", "orderedList", "", "", "orderedList", "table", "In a table", "Five", "six"]);
    expect(f.steps!.content![5]!.attrs).toEqual({ start: 4 });
    expect(text(f.steps)).toContain("![not](one.png)");
  });

  it("puts uploads in, and leaves out what isn't there", () => {
    const f = only("# A\n## Impact\n![One](a.png)\n> ![Two](b.png)\n\n![Three](https://a.example/c.png)");
    const doc = placePictures(f.impact, (src) => (src === "a.png" ? "asset1" : null))!;
    expect(doc.content).toEqual([
      expect.objectContaining({ type: "figure", attrs: expect.objectContaining({ assetId: "asset1", src: null, caption: "One" }) }),
      { type: "paragraph", content: [{ type: "text", text: "Three", marks: [{ type: "link", attrs: { href: "https://a.example/c.png" } }] }] },
    ]);
    expect(placePictures(only("# A\n## Impact\n![One](a.png)").impact, () => null)).toBeNull();
  });

  it("reads evidence with its captions", () => {
    const f = only(`# A
Severity: low
## Evidence
Another customer's order:
\`\`\`http
GET /orders/8 HTTP/1.1
Host: a.example

HTTP/1.1 200 OK

{}
\`\`\`
![](shots/order.png)
The order as Kim sees it
### Refund

Request:

\`\`\`http
POST /refund HTTP/2
\`\`\`

Response:

\`\`\`
{"ok": true}
\`\`\`

It took three tries before it worked, which is why the times in the log are apart. Kim has the originals.
Ask for them.

- [Full log](files/log.pdf)
- [Not a file](https://a.example)

### Scan
\`\`\`
443 open
\`\`\`
## Internal evidence
\`\`\`
password: hunter2
\`\`\`
`);
    expect(f.evidence.map(({ kind, caption, request, response, body, file, internal }) => ({ kind, caption, request, response, body, file, internal }))).toEqual([
      { kind: "http", caption: "Another customer's order", request: "GET /orders/8 HTTP/1.1\nHost: a.example", response: "HTTP/1.1 200 OK\n\n{}", body: "", file: "", internal: false },
      { kind: "image", caption: "The order as Kim sees it", request: "", response: "", body: "", file: "shots/order.png", internal: false },
      { kind: "http", caption: "Refund", request: "POST /refund HTTP/2", response: "", body: "", file: "", internal: false },
      { kind: "text", caption: "", request: "", response: "", body: '{"ok": true}', file: "", internal: false },
      expect.objectContaining({ kind: "note", body: expect.stringMatching(/^It took three.*Ask for them\.$/s) }),
      expect.objectContaining({ kind: "file", caption: "Full log", file: "files/log.pdf" }),
      expect.objectContaining({ kind: "note", body: "- [Not a file](https://a.example)" }),
      expect.objectContaining({ kind: "text", caption: "Scan", body: "443 open" }),
      expect.objectContaining({ kind: "text", body: "password: hunter2", internal: true }),
    ]);
  });
});

describe("a finding written and read again", () => {
  const { p, h, ul, ol, table, code, quote, figure, link, b, i, text: t } = build;
  const doc = (...content: DocNode[]): DocNode => ({ type: "doc", content });
  const finding: FindingToWrite = {
    ref: "PT-26-014-F07",
    title: '3. "Quotes" & <tags>: a `tick`, #1',
    severity: "high",
    cvssVector: VECTOR,
    cwe: "639",
    owasp: "API1:2023",
    system: "Payments API",
    affected: ["GET /api/*/orders/*", "back`tick", "C:\\temp\\x", "a, b"],
    references: ["https://a.example/x_(y)?a=1&b=2"],
    tags: ["idor", "week 12"],
    description: doc(p("Plain ", b("bold"), " ", i("italic"), " ", t("code `x`", "code"), " ", link("docs", "https://a.example/"), " ", t("gone", "strike")), h(1, "Impact"), p("**Severity:** low"), p({ type: "text", text: "one" }, { type: "hardBreak" }, { type: "text", text: "two" }), quote("Said")),
    impact: null,
    steps: doc(ol("Open", "Send:"), code("http", "GET / HTTP/1.1\n\n## Impact\n```\nx"), figure({ assetId: "a1", caption: "The [login] page" }), figure({ assetId: "gone", caption: "Lost" }), p("# not a heading")),
    recommendation: doc(ul("One", [p("Two"), ul("Three")]), table([["Host", "Port"], ["a|b", "443"]])),
    evidence: [
      { kind: "http", caption: "An order", request: "GET /1 HTTP/1.1\nHost: a", response: "HTTP/1.1 200 OK\n\n````", body: "", file: "", internal: false },
      { kind: "image", caption: "A picture", request: "", response: "", body: "", file: "../evidence/x.png", internal: false },
      { kind: "note", caption: "A note", request: "", response: "", body: "Kim called on Monday.\nThey know about it.\n\n  1. The log is gone after a week,\n  2. so ask today: 3 * 4 = 12", file: "", internal: false },
      { kind: "text", caption: "1. Not a number", request: "", response: "", body: "443 open\n\n# x", file: "", internal: true },
    ],
  };
  const md = writeFinding(finding, (id) => (id === "a1" ? "../evidence/a1.png" : null));

  it("gives the same back", () => {
    const f = only(md, "x.md");
    const { ref: _, ...same } = finding;
    expect(f).toMatchObject({ ...same, description: expect.anything(), steps: expect.anything(), recommendation: expect.anything(), warnings: [] });
    expect(pictureFiles(f)).toEqual(["../evidence/a1.png"]);
    // As far as Markdown can say it: the heading is a level down, the lost picture its caption.
    const placed = placePictures(f.steps, () => "a1");
    expect(docToMarkdown(placed, (n) => `[${n.attrs!.caption}]`)).toBe(docToMarkdown({ type: "doc", content: finding.steps!.content!.map((n) => (n.attrs?.assetId === "gone" ? p(i("Lost")) : n)) }, (n) => `[${n.attrs!.caption}]`));
    expect(docToMarkdown(f.description)).toBe(docToMarkdown(finding.description).replace("# Impact", "### Impact"));
    expect(docToMarkdown(f.recommendation)).toBe(docToMarkdown(finding.recommendation));
    expect(writeFinding({ ...f, ref: finding.ref, steps: placed }, () => "../evidence/a1.png")).toBe(md);
  });
  it("writes plain text as it is, unless that would be read as something else", () => {
    const note = (body: string) => {
      const [e] = only(writeFinding({ ...finding, evidence: [{ kind: "note", caption: "A note", request: "", response: "", body, file: "", internal: false }] })).evidence;
      return [e!.kind, e!.body === body];
    };
    for (const body of ["One line.", "Two\nlines", "With an empty\n\nline", "A * star, a _ line and `code`"]) expect(note(body), body).toEqual(["note", true]);
    // As a block nothing of it is lost.
    for (const body of ["## Impact\nnone", "**Severity:** low\n\n**Impact**\n\nx", "```\ncode", "![A picture](x.png)", "<!-- gone -->", "Request:\n\nx\n\n---\n\n", "[A file](x.pdf)"]) expect(note(body)[1], body).toBe(!body.endsWith("\n"));
  });
  it("starts with properties other tools can read", () => {
    expect(md.split("\n").slice(0, 9)).toEqual(["---", 'ref: "PT-26-014-F07"', 'title: "3. \\"Quotes\\" & <tags>: a `tick`, #1"', "severity: high", `cvss: "${VECTOR}"`, 'cwe: "639"', 'owasp: "API1:2023"', 'system: "Payments API"', "affected:"]);
  });
});

it("takes no time over a file made to be slow", () => {
  const worked = stopwatch();
  for (const s of ["![", "![a](", "![[", "<img ", "<!--", "**a", "| ", "- a: ", "a: b · ", "# ", "## Impact ", "`", "[a]: b ", "(", "CVSS:3.1/AV:N", "1.1 "]) {
    read(s.repeat(50_000 / s.length));
    read(`# A\n${`${s}\n`.repeat(50_000 / (s.length + 1))}`);
    read(`---\n${`${s}\n`.repeat(50_000 / (s.length + 1))}---\nx`);
    read(`# A\n## Evidence\n${`${s}\n`.repeat(50_000 / (s.length + 1))}`);
  }
  linesOf(`${" ".repeat(200_000)}a`);
  expect(worked()).toBeLessThan(8000);
});
