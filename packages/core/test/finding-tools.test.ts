import { describe, expect, it } from "vitest";
import { NARRATIVE_KEYS, docToMarkdown, pictureFiles, readToolCsv, readToolJson, type DocNode, type ToolFile, type ToolFinding } from "../src";
import { severityNamed } from "../src/finding-file";
import { readCsv } from "../src/finding-tools/csv";
import { htmlToDoc } from "../src/security/imports/html";
import { DESIGN_ID, LIBRARY_HEAD, PROJECT_ID, TEMPLATE_ID, VECTOR, ghostwriterLibrary, ghostwriterReport, sysreptorProject, sysreptorTemplate } from "./tool-exports";
import { stopwatch } from "./worked";

// Findings and templates from SysReptor and Ghostwriter: everything in them
// ends up somewhere, and nothing in them can do harm.

const md = (doc: DocNode | null) => docToMarkdown(doc!, (n) => `![${n.attrs!.caption}](${n.attrs!.src})`);
const LANGUAGES = ["en", "nb"];
const read = (json: object, textFile?: (path: string) => string | undefined): ToolFile => readToolJson(JSON.stringify(json), LANGUAGES, textFile)!;
/** A project with one finding. */
const finding = (data: object, fields: object | null = []): ToolFinding => read(sysreptorProject({ findings: [{ id: "f", data: { title: "One", ...data } }], project_type: { format: "projecttypes/v2", id: DESIGN_ID, finding_fields: fields } })).findings[0]!;
const reported = (f: object, report: object = {}) => read(ghostwriterReport({ findings: [{ id: 1, title: "One", severity: "Low", ...f }], ...report }));

describe("a SysReptor project", () => {
  const file = read(sysreptorProject());
  const [first, second] = file.findings as [ToolFinding, ToolFinding];

  it("is recognised, and says what isn't imported", () => {
    expect(file).toMatchObject({ tool: "SysReptor", kind: "findings", label: "SysReptor project export", name: "Customer portal 2025", notes: ["Only findings are imported. Left out: the rest of the report and 1 note."] });
    expect(read({ format: "findings/v1", id: PROJECT_ID, findings: sysreptorProject().findings })).toMatchObject({ label: "SysReptor findings export", name: "", notes: [] });
  });

  it("puts the fields we know in their place", () => {
    expect(first).toMatchObject({
      title: "Any customer can read another customer's meter readings",
      severity: "high", cvssVector: VECTOR, cwe: "639", owasp: "A01:2021",
      affected: ["https://api.nordlys.example/v2/meters/*", "https://portal.nordlys.example"],
      references: ["https://owasp.org/API-Security/"],
      warnings: [],
    });
    expect(md(first.recommendation)).toBe("Check on the server whose meter it is.\n\n### In short\n\nCheck ownership.");
    expect(md(first.steps)).toContain("```http\nGET /v2/meters/8841 HTTP/1.1");
    // In the order of the report, not of the file.
    expect(second).toMatchObject({ title: "Session cookie without Secure", severity: "low", cvssVector: "", cwe: "" });
  });

  it("keeps every other field under its name in the design", () => {
    const text = md(first.description);
    for (const part of ["**Effort to fix:** A day", "### What Nordlys Energi says\n\nPlanned for **May**.\n\n#### Next", "**Seen in the log:** Yes", "### Accounts used", "**User name:** kari.a", "**Role:** Customer", "**Added later:** Not in the design anymore.", "### References\n\n- Internal guideline 7"]) expect(text).toContain(part);
    // A status isn't made up from it, only kept as text.
    expect(md(second.description)).toContain("**Retest status:** Still open");
    // An account over there means nothing here.
    expect(JSON.stringify(first)).not.toContain("8f0e1a52");
  });

  it("points at pictures and files where they are in the archive", () => {
    expect(pictureFiles(first)).toEqual([`${PROJECT_ID}-images/readings of b.png`, `${PROJECT_ID}-images/proof.png`]);
    expect(first.evidence).toMatchObject([{ kind: "file", caption: "the log", file: `${PROJECT_ID}-files/requests.pdf` }]);
    const figure = JSON.stringify(first.description).match(/\{"type":"figure".*?\}\}/)![0];
    expect(JSON.parse(figure).attrs).toMatchObject({ caption: "Readings of customer B", width: 60 });
    expect(pictureFiles(finding({ description: "![x](/assets/name/logo.png)\n\n![y](/api/v1/pentestprojects/1/images/name/a%2.png)" }))).toEqual([`${DESIGN_ID}-assets/logo.png`, `${PROJECT_ID}-images/a%2.png`]);
  });

  it("reads older exports", () => {
    const old = sysreptorProject({
      format: "projects/v1",
      project_type: { format: "projecttypes/v1", id: DESIGN_ID, finding_field_order: ["business", "title"], finding_fields: { title: { type: "string", label: "Title" }, business: { type: "enum", label: "Business unit", choices: [{ value: "g", label: "Grid" }] } } },
      findings: [{ id: "f", data: { title: "Old", business: "g", cvss: { vector: VECTOR, score: 6.5, level: "medium" } } }],
    });
    expect(read(old).findings[0]).toMatchObject({ title: "Old", cvssVector: VECTOR, severity: "medium" });
    expect(md(read(old).findings[0]!.description)).toBe("**Business unit:** Grid");
  });

  it("takes the severity from the score when there is none, and none for n/a and 0.0", () => {
    expect(finding({ cvss: VECTOR })).toMatchObject({ severity: "medium", cvssVector: VECTOR });
    for (const cvss of ["n/a", "", null, { vector: null, score: 0 }, "0.0"]) expect(finding({ cvss })).toMatchObject({ severity: "medium", cvssVector: "" });
    expect(finding({ cvss: "n/a", severity: "critical", description: "x" })).toMatchObject({ severity: "critical", warnings: [] });
  });

  it("reads a design's own severities by their place", () => {
    const choices = (...labels: string[]) => [{ id: "severity", type: "enum", label: "Severity", choices: labels.map((label, i) => ({ value: `s${i}`, label })) }];
    const five = choices("Catastrophic", "High", "Medium", "Low", "Nice to know");
    expect(finding({ severity: "s0" }, five).severity).toBe("critical");
    expect(finding({ severity: "s4" }, five).severity).toBe("info");
    // Listed the other way around.
    expect(finding({ severity: "s4" }, choices("Nice to know", "Low", "Medium", "High", "Catastrophic")).severity).toBe("critical");
  });
});

describe("SysReptor templates", () => {
  it("become one template for every language we have", () => {
    const { kind, name, findings, notes } = read(sysreptorTemplate());
    expect([kind, name]).toEqual(["templates", ""]);
    expect(findings.map((f) => [f.language, f.title])).toEqual([["en", "Weak TLS configuration"], ["nb", "Svak TLS-konfigurasjon"]]);
    // What isn't translated comes from the main language, and says so.
    expect(findings[1]).toMatchObject({ cwe: "326", tags: ["web", "tls"], warnings: ["Not translated in SysReptor, so taken from the main language: recommendation."] });
    expect(md(findings[1]!.recommendation)).toBe("Turn it off.");
    expect(pictureFiles(findings[0]!)).toEqual([`${TEMPLATE_ID}-images/scan.png`]);
    expect(notes).toEqual(["Reports can't be in de-DE here, so those translations are left out."]);
  });

  it("come in with the main one when we have none of the languages", () => {
    const { findings } = read(sysreptorTemplate({ translations: [{ language: "de-DE", data: { title: "Nebensache" } }, { is_main: true, language: "fr-FR", status: "deprecated", data: { title: "Configuration TLS faible", severity: "low", description: "x" } }] }));
    expect(findings).toHaveLength(1);
    expect(findings[0]).toMatchObject({ title: "Configuration TLS faible", language: "en" });
    expect(findings[0]!.warnings).toEqual(["It is in a language templates can't have here (fr-FR), so it is filed under English.", "It was marked as deprecated in SysReptor."]);
  });

  it("are read from the first version of the format", () => {
    expect(read({ format: "templates/v1", id: TEMPLATE_ID, tags: ["web"], language: "nb-NO", data: { title: "Gammel" } }).findings).toMatchObject([{ title: "Gammel", language: "nb", tags: ["web"] }]);
  });
});

describe("a Ghostwriter report", () => {
  const nmap = (path: string) => (path === "evidence/7/nmap.txt" ? "22/tcp open\n443/tcp open\n" : undefined);
  const file = read(ghostwriterReport(), nmap);
  const [first, second] = file.findings as [ToolFinding, ToolFinding];

  it("is recognised by its shape, and says what isn't imported", () => {
    expect(file).toMatchObject({ tool: "Ghostwriter", kind: "findings", label: "Ghostwriter report", name: "Nordlys Energi internal test" });
    expect(file.notes).toEqual([
      "“Severe” was read as Critical.",
      "“Best Practice” was read as Informational.",
      "Only findings are imported. Left out: 1 observation (Backups are tested every week).",
      "No finding shows this evidence, so it is left out: Unused shot.",
      "Ghostwriter fills in {{ project.start_date }}. Here that stays as it is written, so put the words there yourself.",
    ]);
  });

  it("puts its fields in their place", () => {
    expect(first).toMatchObject({
      severity: "critical", cvssVector: VECTOR, cwe: "521", tags: ["ad", "kerberos", "network"],
      affected: ["dc01.nordlys.example", "dc02.nordlys.example", "10.20.0.7"],
      references: ["https://attack.mitre.org/techniques/T1558/003/", "https://a.example/x_y_z"],
      warnings: [],
    });
    expect(second).toMatchObject({ severity: "info", cvssVector: "" });
    const text = md(first.description);
    for (const part of ["### Background", "Any user of **Nordlys**", "| svc\\_scada | Domain Admins |", "**Host detection techniques:** Event `4769` with RC4.", "### Attack path\n\nPhish\n\nRoast", "**In scope:** Yes", "- The green book"]) expect(text).toContain(part);
  });

  it("makes our own document of its HTML, with links only where they may go", () => {
    expect(md(first.impact)).toBe("Full control of the domain.\n\n- SCADA\n  - historian\n- Mail");
    expect(md(first.recommendation)).toBe("Use [gMSA](https://learn.microsoft.com/gmsa), not this.");
    expect(md(first.steps)).toContain("```bash\nGetUserSPNs.py nordlys.example/kari\n# {{7*7}}\n```");
    expect(md(second.description)).toBe("First line  \nsecond line\n\n- one\n- two");
  });

  it("shows evidence where the text points at it, text as text", () => {
    expect(pictureFiles(first)).toEqual(["evidence/7/cracked.png"]);
    expect(md(first.description)).toContain("see “The password of svc\\_scada”.\n\n![The password of svc_scada](evidence/7/cracked.png)");
    expect(md(first.steps)).toContain("443/tcp open\n   ```\n\n   *Open ports*");
    // Not there: its name is all we have, for saying which one is missing.
    expect(pictureFiles(read(ghostwriterReport()).findings[0]!)).toContain("evidence/7/nmap.txt");
  });

  it("finds evidence that newer versions point at by number", () => {
    const { findings } = reported({ description: '<p>See:</p><div class="richtext-evidence" data-evidence-id="41"></div><p>A <span data-gw-evidence="999">lost one</span></p>' });
    expect(pictureFiles(findings[0]!)).toEqual(["evidence/7/cracked.png"]);
    expect(findings[0]!.warnings).toEqual(["The text points at evidence that isn't in the file."]);
  });

  it("keeps the guidance for the team", () => {
    expect(first.evidence).toMatchObject([{ kind: "note", caption: "Finding guidance", body: "Mention the {{ project.start_date }} of the test.", internal: true }]);
    expect(JSON.stringify(first.description)).not.toContain("Mention the");
  });

  it("reads renamed severities by their weight", () => {
    const severities = ["Red", "Orange", "Yellow", "Green", "Blue"].map((severity, i) => ({ severity, weight: i + 1 }));
    expect(["Red", "Orange", "Yellow", "Green", "Blue"].map((severity) => reported({ severity }, { severities: severities.toReversed() }).findings[0]!.severity)).toEqual(["critical", "high", "medium", "low", "info"]);
    // A word that says it outright wins over its place.
    expect(severityNamed("High", ["Critical", "Very high", "High", "Low"])).toBe("high");
    expect(severityNamed("Plum")).toBeNull();
  });
});

describe("Ghostwriter's library", () => {
  it("is read with its quotes, line breaks and any separator", () => {
    for (const separator of [",", ";", "\t"]) {
      const file = readToolCsv(ghostwriterLibrary(separator))!;
      expect(file).toMatchObject({ kind: "templates", label: "Ghostwriter finding library" });
      expect(file.findings.map((f) => [f.title, f.category, f.severity, f.cwe])).toEqual([['Reflected "XSS"', "Web", "high", "79"], ["LLMNR is on", "Network", "low", ""]]);
      expect(md(file.findings[0]!.description)).toBe("First, second; third\n\nMore\n\n**Finding guidance:** Pick the right context.");
      expect(file.findings[0]!.tags).toEqual(["xss", "web"]);
    }
  });

  it("isn't mistaken for another table", () => {
    expect(readToolCsv("title,severity\nA,high")).toBeNull();
    expect(readToolCsv("")).toBeNull();
    expect(readToolCsv(LIBRARY_HEAD.join(","))).toMatchObject({ findings: [] });
  });

  it("reads tables the way spreadsheets write them", () => {
    expect(readCsv('a,b\r\n"1,\n""x""",2\r\n\r\n3,', 10)).toEqual([["a", "b"], ['1,\n"x"', "2"], ["3", ""]]);
    expect(readCsv("a;b\n1,5;2", 10)).toEqual([["a", "b"], ["1,5", "2"]]);
    expect(readCsv('a,b\n"never closed,2\n3', 10)).toEqual([["a", "b"], ["never closed,2\n3"]]);
    expect(readCsv("a\n1\n2\n3\n4", 2)).toHaveLength(3);
  });
});

describe("files that mean harm", () => {
  // Each takes well under a second here. Something that hangs takes minutes.
  const quick = <T>(what: () => T): T => {
    const worked = stopwatch();
    const out = what();
    expect(worked()).toBeLessThan(5000);
    return out;
  };

  it("say so when they are cut off, and are left alone when they are something else", () => {
    expect(() => readToolJson(JSON.stringify(sysreptorProject()).slice(0, -20), LANGUAGES)).toThrow("The file is damaged or cut off. Export it again.");
    for (const other of ["[]", "null", "7", '"x"', "{}", '{"findings":[]}', '{"format":"projects"}', '{"format":["projects/v2"]}']) expect(readToolJson(other, LANGUAGES)).toBeNull();
    expect(() => read(ghostwriterReport({ findings: Array.from({ length: 2001 }, () => ({})) }))).toThrow("more than 2,000 findings");
  });

  it("can't change what other objects have", () => {
    const text = JSON.stringify(sysreptorProject()).replace('"data":{', '"data":{"__proto__":{"polluted":true},"constructor":{"prototype":{"polluted":true}},"hasOwnProperty":1,"toString":"x",');
    expect(readToolJson(text, LANGUAGES)!.findings).toHaveLength(2);
    const report = JSON.stringify(ghostwriterReport()).replace('"extra_fields":{', '"extra_fields":{"__proto__":{"polluted":true},').replace('"severity":"Severe"', '"severity":"__proto__"');
    expect(readToolJson(report, LANGUAGES)!.findings).toHaveLength(2);
    expect(({} as { polluted?: boolean }).polluted).toBeUndefined();
    expect(readToolCsv(ghostwriterLibrary(",").replace('"tags"', '"__proto__"'))!.findings).toHaveLength(2);
  });

  it("never leave markup or an address that runs something", () => {
    const nasty = '<script>alert(1)</script><p onclick="x()">Text <a href=" java&#x09;script:alert(1)">a</a> <a href="data:text/html,x">b</a><img src=x onerror=alert(1)></p><iframe src="https://a.example"></iframe><svg><a xlink:href="javascript:alert(1)">c</a></svg><style>p{}</style><form action="/logout"><input></form>';
    for (const f of [reported({ description: nasty, references: nasty, affected_entities: nasty, extra_fields: { x: nasty } }).findings[0]!, finding({ description: nasty, other: nasty, references: ["javascript:alert(1)"] })]) {
      const marks = JSON.stringify(f).match(/"href":"[^"]*"/g) ?? [];
      for (const m of marks) expect(m).toMatch(/^"href":"(?:https?|mailto):/);
      expect(f.references.every((r) => /^https?:/.test(r))).toBe(true);
    }
    expect(md(reported({ description: nasty }).findings[0]!.description)).not.toMatch(/alert\(1\)<|onclick|iframe|p\{\}/);
  });

  it("are read in time, however large or deep", () => {
    const deep = (n: number) => `${"<div><ul><li><blockquote>".repeat(n)}x${"</blockquote></li></ul></div>".repeat(n)}`;
    quick(() => reported({ description: deep(5000) }));
    quick(() => reported({ description: `<table>${"<tr><td>".repeat(20_000)}` }));
    quick(() => reported({ description: "<".repeat(1_000_000), impact: "{{".repeat(500_000), mitigation: "{{.".repeat(300_000), references: "<a href='".repeat(100_000) }));
    quick(() => reported({ description: `<p>${"a".repeat(10_000_000)}</p>`, replication_steps: "<!--".repeat(200_000), affected_entities: `<p>${"b,".repeat(2_000_000)}` }));
    quick(() => finding({ description: "`".repeat(300_000), impact: "[".repeat(300_000), recommendation: "![](".repeat(100_000), other: "*_".repeat(200_000) }));
    quick(() => finding({ description: "```highlight-manual\n" + "§".repeat(500_000), impact: "highlight-manual " + "§<".repeat(200_000) }));
    quick(() => finding({ affected_components: Array.from({ length: 200_000 }, (_, i) => `host${i}`), references: Array.from({ length: 100_000 }, () => "https://a.example"), cwe: "9".repeat(1_000_000), cvss: "CVSS:3.1/".repeat(100_000) }));
    quick(() => readToolCsv(`${LIBRARY_HEAD.join(",")}\n${'"'.repeat(3_000_001)}`));
    quick(() => readToolCsv(`${LIBRARY_HEAD.join(",")}\n${",".repeat(5_000_000)}`));
    for (const line of ["a\n\n", "# a\n", "- a\n", "> a\n\n", "---\n", "|a|\n"]) quick(() => finding({ description: line.repeat(80_000), other: line.repeat(80_000) }));
    for (const tag of ["<p>a", "<hr>", "<h1>a", "<li>a", "<td>a", "<pre>a"]) quick(() => reported({ description: `${"<div>".repeat(200)}${tag.repeat(80_000)}` }));
    // JSON in JSON in JSON.
    const nested = `${'{"a":['.repeat(50_000)}1${"]}".repeat(50_000)}`;
    expect(quick(() => readToolJson(`{"format":"projects/v2","id":"x","findings":[{"data":{"title":"One","other":${nested}}}],"project_type":{"finding_fields":[{"id":"other","type":"object","properties":${nested}}]}}`, LANGUAGES))!.findings).toHaveLength(1);
    expect(quick(() => readToolJson(`{"client":{},"findings":[{"title":"One","extra_fields":${nested},"tags":${nested}}],"evidence":${nested}}`, LANGUAGES))!.findings).toHaveLength(1);
  }, 60_000);

  it("keep numbers and texts within what a finding can have", () => {
    const f = finding({ title: "T".repeat(5000), cvss: { vector: "x", score: 1e308 }, severity: "S".repeat(10_000), affected_components: Array.from({ length: 900 }, (_, i) => `host${i}`), cwe: "CWE-99999999999999999999" });
    expect(f.title.length).toBeLessThanOrEqual(300);
    expect(f).toMatchObject({ cvssVector: "", cwe: "" });
    expect(f.affected.length).toBeLessThanOrEqual(500);
    expect(reported({ cvss_score: 1e999, cvss_vector: "∞" }).findings[0]).toMatchObject({ cvssVector: "", severity: "low" });
  });

  it("never end in anything but findings or a sentence", () => {
    // The same every time, so a failure can be looked at again.
    let seed = 11;
    const next = (n: number) => (seed = Math.imul(seed ^ (seed >>> 15), 0x2c1b3c6d) + 0x6d2b79f5) >>> 0 && Math.floor(((seed >>> 0) / 2 ** 32) * n);
    const odd = [null, undefined, 0, -1, 1e308, "", " ", "x", true, [], {}, [[]], [null], { a: { b: [1] } }, "<p>", "{{.}}", "![](/images/name/%)", "/files/name/", "CWE-", "\u0000\uD800", ["a", 1, null, {}], { vector: 1, score: "x" }];
    const change = (v: unknown, depth = 0): unknown => {
      if (next(14) === 0) return odd[next(odd.length)];
      if (Array.isArray(v)) return v.map((x) => change(x, depth + 1));
      if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).flatMap(([k, x]) => (next(30) === 0 ? [] : [[next(40) === 0 ? "constructor" : k, change(x, depth + 1)]])));
      return v;
    };
    let whole = 0;
    for (let i = 0; i < 600; i++) {
      const original = [sysreptorProject(), sysreptorTemplate(), ghostwriterReport()][i % 3]!;
      const text = JSON.stringify(change(original)) ?? "null";
      let file: ToolFile | null;
      try {
        file = readToolJson(text, LANGUAGES, () => "text");
      } catch (e) {
        throw new Error(`${i}: ${(e as Error).stack}\n${text.slice(0, 2000)}`);
      }
      for (const f of file?.findings ?? []) {
        whole++;
        expect(f.title, text).toBeTruthy();
        expect(["critical", "high", "medium", "low", "info"]).toContain(f.severity);
        for (const k of NARRATIVE_KEYS) expect(f[k]?.type ?? "doc").toBe("doc");
      }
    }
    expect(whole).toBeGreaterThan(300);
  });
});

describe("HTML as a document", () => {
  const doc = (html: string) => md(htmlToDoc(html, { full: true }));

  it("keeps headings, lists, tables, code and marks", () => {
    expect(doc("<h1>A</h1><h4>B</h4><p><b>b</b> <i>i</i> <s>s</s> <code>c</code></p>")).toBe("# A\n\n#### B\n\n**b** *i* ~~s~~ `c`");
    expect(doc("<table><tr><th>A</th><th>B</th></tr><tr><td>1<br>2</td></tr></table>")).toContain("| A | B |");
    expect(doc("<ol><li>one<ul><li>two</li></ul></li></ol><blockquote><p>q</p></blockquote><hr>")).toBe("1. one\n   - two\n\n> q\n\n---");
  });

  it("puts right what was never closed", () => {
    expect(doc("<p>one<p>two<ul><li>a<li>b")).toBe("one\n\ntwo\n\n- a\n- b");
    expect(doc("</div></p>text</b>")).toBe("text");
  });
});
