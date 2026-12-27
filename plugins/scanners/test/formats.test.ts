import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { decodeText } from "@flawtrail/plugin-kit";
import { fittingFormats } from "../../../packages/plugin-kit/src/formats.ts";
import { closeSandboxes, testPlugin } from "@flawtrail/plugin-kit/testing";
import { areScores, guessFields, guessLabel, guessWords, looksLikeResults, meaningOf, readExample, scoreOf, valuesOf } from "../src/formats/example.ts";
import { findings, readFile, targetsOf } from "../src/formats/findings.ts";
import { checkedFormat, columnNames, type Format, fromFile, idFor, inFile, toFile } from "../src/formats/format.ts";
import type { Kept } from "../src/formats/server.ts";

// A tool that nothing else reads, saved from a Norwegian Excel.
const PHISHING = `Rapport fra Brinefox;;;;;
Tittel;Alvorlighet;Bruker;Beskrivelse;Poeng;Status
Klikket på lenken;Haster;kari@nordlys.example;"Kari åpnet ""Ny lønn"";
og skrev inn passordet.";9,1;Åpen
Klikket på lenken;Haster;ola@nordlys.example;Ola åpnet lenken.;9,1;Åpen
Meldte ikke fra;Lav;ola@nordlys.example;=HYPERLINK("http://x.example");2,0;Åpen
Meldte ikke fra;Lav;liv@nordlys.example;;2,0;Lukket
`;

const format = (o: Partial<Format> = {}): Format =>
  checkedFormat({
    label: "Our phishing tool",
    columns: ["Tittel", "Alvorlighet", "Bruker"],
    known: ["Tittel", "Alvorlighet", "Bruker", "Beskrivelse", "Poeng", "Status"],
    fields: { title: { column: "Tittel" }, severity: { column: "Alvorlighet" }, target: { column: "Bruker" }, description: { column: "Beskrivelse" }, recommendation: { text: "Train people to report." } },
    words: [{ word: "Haster", means: "critical" }, { word: "lav", means: "low" }],
    together: "title",
    ...o,
  });
const read = (text: string, f = format(), informational = true) => readFile(text, f, "our-phishing-tool", informational);

describe("reading a file", () => {
  it("puts rows with the same title together, with every target", () => {
    const r = read(PHISHING);
    expect(r.issues.map((i) => [i.severity, i.title, i.affected])).toEqual([
      ["critical", "Klikket på lenken", ["kari@nordlys.example", "ola@nordlys.example"]],
      ["low", "Meldte ikke fra", ["ola@nordlys.example", "liv@nordlys.example"]],
    ]);
    const [first, second] = r.issues;
    expect(first).toMatchObject({ rule: "klikket på lenken", group: "our-phishing-tool", recommendation: "Train people to report." });
    expect(first!.description).toBe('Kari åpnet "Ny lønn";\nog skrev inn passordet.');
    expect(first!.evidence).toEqual([{ caption: "About ola@nordlys.example", text: "Ola åpnet lenken." }]);
    // A formula is only text.
    expect(second!.description).toContain("=HYPERLINK");
    expect(r).toMatchObject({ skipped: 0, warnings: [] });
  });

  it("reads scores with a decimal comma", () => {
    const r = read(PHISHING, format({ scores: true, fields: { title: { column: "Tittel" }, severity: { column: "Poeng" } } }));
    expect(r.issues.map((i) => i.severity)).toEqual(["critical", "low"]);
    expect(["7,5", "9.8 (Critical)", "10", "10,1", "high", "", "2026-01-01", "1.2.3"].map(scoreOf)).toEqual([7.5, 9.8, 10, undefined, undefined, undefined, undefined, undefined]);
  });

  it("leaves rows out, and says how many and why", () => {
    const closed = read(PHISHING, format({ leaveOut: [{ column: "Status", is: true, values: ["LUKKET"] }] }));
    expect(closed.issues[1]!.affected).toEqual(["ola@nordlys.example"]);
    expect(closed).toMatchObject({ skipped: 1, warnings: ["1 row was left out: the format says so."] });
    expect(read(PHISHING, format({ leaveOut: [{ column: "Status", is: false, values: ["Lukket"] }] })).issues.map((i) => i.affected)).toEqual([["liv@nordlys.example"]]);
    expect(read(PHISHING, format({ words: [{ word: "haster", means: "leave" }, { word: "lav", means: "info" }] }), false)).toMatchObject({
      issues: [],
      skipped: 4,
      warnings: ["2 rows were left out: the format leaves out their severity.", "2 informational rows were left out: include informational issues to import them."],
    });
  });

  it("warns about severities that the format doesn't know", () => {
    const words: Format["words"] = [{ word: "haster", means: "critical" }];
    const r = read(PHISHING, format({ words, otherwise: "high" }));
    expect(r.issues.map((i) => i.severity)).toEqual(["critical", "high"]);
    expect(r.warnings).toEqual(["The format doesn't say what these severities mean: “Lav”. 2 rows got the severity high."]);
    expect(read(PHISHING, format({ words, otherwise: "leave" }))).toMatchObject({ skipped: 2, warnings: ["The format doesn't say what these severities mean: “Lav”. 2 rows were left out."] });
  });

  it("makes a finding of every row when the format says so, and knows them again", () => {
    const r = read(PHISHING + "Meldte ikke fra;Lav;liv@nordlys.example;;2,0;Lukket\n", format({ together: "none" }));
    expect(r.issues).toHaveLength(5);
    expect(new Set(r.issues.map((i) => `${i.rule}|${i.group}`)).size).toBe(5);
    expect(read(PHISHING, format({ together: "none" })).issues.map((i) => i.group)).toEqual(r.issues.slice(0, 4).map((i) => i.group));
  });

  it("goes by the identifier, and by the title where there is none", () => {
    const text = "Id,Name,Risk\nA-1,Old TLS,high\nA-1,Old TLS on mail,high\n,Weak password,low\n";
    const f = format({ columns: ["Id", "Name", "Risk"], known: [], together: "identifier", fields: { title: { column: "Name" }, severity: { column: "Risk" }, identifier: { column: "Id" } }, words: [{ word: "high", means: "high" }, { word: "low", means: "low" }] });
    expect(read(text, f).issues.map((i) => [i.rule, i.title])).toEqual([["a-1", "Old TLS"], ["weak password", "Weak password"]]);
  });

  it("reads links, CVE, CWE and CVSS, and leaves passwords out", () => {
    const text = `Name\tRisk\tLinks\tCVE\tCWE\tVector\tProof\nOld TLS\thigh\tSee https://a.example/x, and https://b.example.\tCVE-2024-12345; cve-2023-1111\tCWE-326: weak\t9.8 (CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:H/A:H)\tpassword=Sommer2026\n`;
    const column = (name: string) => ({ column: name });
    const f = format({ columns: ["Name", "Risk"], known: [], words: [{ word: "high", means: "high" }], fields: { title: column("Name"), severity: column("Risk"), references: column("Links"), cve: column("CVE"), cwe: column("CWE"), cvss: column("Vector"), evidence: column("Proof") } });
    expect(read(text, f).issues[0]).toMatchObject({
      references: ["https://www.cve.org/CVERecord?id=CVE-2024-12345", "https://www.cve.org/CVERecord?id=CVE-2023-1111", "https://a.example/x", "https://b.example"],
      cwe: 326,
      cvss: "CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:H/A:H",
      evidence: [{ caption: "Evidence", text: "password=[left out]" }],
    });
  });

  it("splits several targets in a cell, but no names", () => {
    expect(targetsOf("10.0.0.1, 10.0.0.2;web.nordlys.example")).toEqual(["10.0.0.1", "10.0.0.2", "web.nordlys.example"]);
    expect(targetsOf("Hansen, Kari\r\nOlsen, Ola")).toEqual(["Hansen, Kari", "Olsen, Ola"]);
    expect(targetsOf("")).toEqual([]);
  });

  it("copes with empty and duplicate names, short rows, repeated names and a quote that never closes", () => {
    const text = `Host,,Host,Name,Risk\na.example,x,b.example,One,low\nHost,,Host,Name,Risk\nc.example\n,,,,\nd.example,"y,e.example,Two,low\n`;
    const f = format({ columns: ["Host", "Name", "Risk"], known: columnNames(["Host", "", "Host", "Name", "Risk"]), words: [{ word: "low", means: "low" }], fields: { title: { column: "Name" }, severity: { column: "Risk" }, target: { column: "Host (2)" }, evidence: { column: "Column 2" } } });
    const r = read(text, f);
    expect(r.issues).toMatchObject([{ title: "One", affected: ["b.example"], evidence: [{ caption: "b.example", text: "x" }] }]);
    expect(r.warnings).toEqual(["A quote in the file is never closed, so everything after it was read as one cell. Check that the last findings are there.", "2 rows were left out: there is no title in it."]);
  });

  it("reads a file that somebody chose the format for, when it has what every finding needs", () => {
    const r = read("Alvorlighet;Tittel\nLav;Meldte ikke fra\n");
    expect(r.issues).toHaveLength(1);
    expect(r.warnings).toEqual(["The file doesn't have the columns “Bruker”, “Beskrivelse”, so what is read from them is empty."]);
    expect(() => read("a;b\n1;2\n")).toThrow("This doesn't look like a file for “Our phishing tool”: no line has the columns “Tittel”, “Alvorlighet”.");
  });
});

describe("making a format from an example", () => {
  it("finds the separator, the names and what is in the columns", () => {
    const e = readExample(PHISHING);
    expect(e.names).toEqual(["Tittel", "Alvorlighet", "Bruker", "Beskrivelse", "Poeng", "Status"]);
    expect(e.rows).toHaveLength(4);
    expect(guessFields(e)).toEqual({ title: { column: "Tittel" }, severity: { column: "Alvorlighet" }, target: { column: "Bruker" }, description: { column: "Beskrivelse" } });
    expect(guessWords(valuesOf(e, "Alvorlighet"))).toEqual([{ word: "Haster", means: "critical" }, { word: "Lav", means: "low" }]);
    expect(areScores(valuesOf(e, "Poeng"))).toBe(true);
    expect(areScores(valuesOf(e, "Status"))).toBe(false);
    expect(looksLikeResults(e)).toBe(false);
    // Somebody can say that the names are elsewhere.
    expect(e).toMatchObject({ line: 1, lines: ["Rapport fra Brinefox", "Tittel, Alvorlighet, Bruker, Beskrivelse, Poeng, Status", expect.any(String), expect.any(String), expect.any(String), expect.any(String)] });
    expect(readExample(PHISHING, 2).names[0]).toBe("Klikket på lenken");
  });

  it.each([
    ["commas", "Name,Risk,Host\nA,high,x.example\nB,low,y.example\n"],
    ["tabs", "Name\tRisk\tHost\nA\thigh\tx.example\nB\tlow\ty.example\n"],
    ["bars", "Name|Risk|Host\nA|high|x.example\nB|low|y.example\n"],
    ["Excel's own line", "sep=;\nName;Risk;Host\nA, or not;high;x.example\nB;low;y.example\n"],
    ["one separator too many", "Name;Risk;Host\nA;high;x.example;\nB;low;y.example;\n"],
    ["empty columns at the end", "Name;Risk;Host;;\nA;high;x.example;;\nB;low;y.example;;\n"],
  ])("reads %s", (_, text) => {
    const e = readExample(text);
    expect(e.names).toEqual(["Name", "Risk", "Host"]);
    expect(e.rows).toHaveLength(2);
    expect(guessFields(e)).toEqual({ title: { column: "Name" }, severity: { column: "Risk" }, target: { column: "Host" } });
  });

  it("tells the severity and the description by what is in them, when their names don't", () => {
    const text = (state: string) => `Thing,Urgency,Notes,State\nX,Urgent,${"Somebody could read it. ".repeat(3)},${state}\nY,Minor,Short,Closed\n`;
    expect(guessFields(readExample(text("Closed")))).toEqual({ severity: { column: "Urgency" }, description: { column: "Notes" } });
    expect(guessFields(readExample("Name,State\nX,Closed\nY,Fixed\n"))).toEqual({ title: { column: "Name" } });
  });

  it("tells CVSS vectors, CVE and CWE by what is in them", () => {
    const e = readExample("Vulnerability,CVSS,Risk level,Ref,Weakness\nX,CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:H/A:H,Severe,CVE-2024-12345,CWE-79\n");
    expect(guessFields(e)).toEqual({ title: { column: "Vulnerability" }, severity: { column: "Risk level" }, cvss: { column: "CVSS" }, cve: { column: "Ref" }, cwe: { column: "Weakness" } });
  });

  it("knows the words that tools use, and says when it doesn't", () => {
    expect(["URGENT", "Very  high", "1 - Critical", "P2", "Middels", "hoch", "élevée", "Low risk", "(Info)", "Passed", "Purple"].map(meaningOf)).toEqual(["critical", "critical", "critical", "high", "medium", "high", "high", "low", "info", "leave", undefined]);
  });

  it("says what is wrong with a file that isn't a table", () => {
    expect(() => readExample('<?xml version="1.0"?><a/>')).toThrow("This is an XML or JSON file");
    expect(() => readExample('[{"a": 1}]')).toThrow("This is an XML or JSON file");
    expect(() => readExample("")).toThrow("There is no table in this file");
    expect(() => readExample("Name;Risk\n")).toThrow("There is nothing below the names of the columns");
    expect(looksLikeResults(readExample("A;10.0.0.1;high\nB;10.0.0.2;low\n"))).toBe(true);
  });

  it("names it after the file", () => {
    expect(guessLabel("phishing-export_2026-12-01 (3).csv")).toBe("Phishing export");
    expect(guessLabel("2026.csv")).toBe("");
  });

  it("reads the same whatever program saved it", () => {
    const utf16 = (big: boolean) => Buffer.from(PHISHING, "utf16le").subarray()[big ? "swap16" : "subarray"]();
    const files: Uint8Array[] = [Buffer.from(PHISHING), Buffer.from(`\ufeff${PHISHING}`), Buffer.concat([Buffer.from([0xff, 0xfe]), utf16(false)]), Buffer.concat([Buffer.from([0xfe, 0xff]), utf16(true)]), utf16(false), Buffer.from(PHISHING, "latin1"), Buffer.from(PHISHING.replaceAll("\n", "\r\n"))];
    const wanted = read(PHISHING);
    for (const f of files) expect(read(decodeText(f))).toEqual(wanted);
  });
});

describe("recognising files", () => {
  const fits = (text: string, formats: Record<string, string[]>) => fittingFormats(text, Object.entries(formats).map(([label, columns]) => ({ label, columns }))).map((f) => f.label);

  it("goes by the names of the columns, in any order", () => {
    expect(fits("Extra;host;TITLE;Risk\n", { a: ["Title", "Risk"], b: ["Title", "Owner"] })).toEqual(["a"]);
    expect(fits("Report\n\nTitle,Risk\n", { a: ["Title", "Risk"] })).toEqual(["a"]);
    expect(fits("The title and the risk\n", { a: ["Title", "Risk"] })).toEqual([]);
  });
  it("takes the one that knows the file better, and gives both when neither does", () => {
    expect(fits("Title;Risk;Host\n", { a: ["Title", "Risk"], b: ["Title", "Risk", "Host"] })).toEqual(["b"]);
    expect(fits("Title;Risk;Host\n", { a: ["Title", "Risk"], b: ["Title", "Host"] })).toEqual(["a", "b"]);
  });
});

describe("a format from outside", () => {
  it("is the same after a trip through a file", () => {
    const f = format({ leaveOut: [{ column: "Status", is: true, values: ["", "Lukket"] }] });
    expect(fromFile(toFile(f))).toEqual(f);
    expect(fromFile(toFile({ ...f, off: true })).off).toBe(false);
  });

  it.each([
    ["not JSON", "Name;Risk\n", "That isn't a format"],
    ["other JSON", '{"label": "x"}', "That isn't a format"],
    ["a newer one", '{"flawtrail-csv-format": 2}', "made with a newer version"],
    ["no title", JSON.stringify({ "flawtrail-csv-format": 1, ...format(), fields: { severity: { text: "low" } } }), "it doesn't say where the title is"],
    ["another severity", JSON.stringify({ "flawtrail-csv-format": 1, ...format(), fields: { title: { text: "x" }, severity: { text: "awful" } } }), "the severity is \"awful\""],
    ["another meaning", JSON.stringify({ "flawtrail-csv-format": 1, ...format(), words: [{ word: "x", means: "constructor" }] }), "what a word means"],
    ["no columns", JSON.stringify({ "flawtrail-csv-format": 1, ...format(), columns: [] }), "so they can't be recognised"],
    ["a line break in its name", JSON.stringify({ "flawtrail-csv-format": 1, ...format(), label: "a\nb" }), "its name isn't a text"],
    ["too many rules", JSON.stringify({ "flawtrail-csv-format": 1, ...format(), leaveOut: Array(21).fill({ column: "a", values: ["b"] }) }), "a list of at most 20"],
    ["too much", JSON.stringify({ "flawtrail-csv-format": 1, ...format(), fields: { ...format().fields, impact: { text: "x".repeat(5001) } } }), "longer than 5000 characters"],
  ])("is refused with %s", (_, text, why) => expect(() => fromFile(text)).toThrow(why));

  it("loses what doesn't belong in it", () => {
    const f = fromFile(JSON.stringify({ "flawtrail-csv-format": 1, ...format(), script: "x", fields: { ...format().fields, __proto__x: { text: "y" }, constructor: { text: "z" } } }));
    expect(Object.keys(f)).not.toContain("script");
    expect(Object.keys(f.fields)).toEqual(["title", "severity", "target", "description", "recommendation"]);
  });

  it("gets an id from its name", () => {
    expect(idFor("Vårt phishing-verktøy", [])).toBe("vart-phishing-verktoy");
    expect(idFor("Our tool", ["our-tool"])).toBe("our-tool-2");
    expect(idFor("東京", [])).toBe("format");
    expect(idFor("x".repeat(60), [])).toHaveLength(36);
  });
  it("knows which names stand in the file", () => {
    expect(columnNames(["Host", "", " Host ", "host", "Column 2"])).toEqual(["Host", "Column 2", "Host (2)", "host (3)", "Column 2 (2)"]);
    expect(inFile(["Host", "Column 2", "Host (2)", "CVSS (3)"])).toEqual(["Host", "CVSS (3)"]);
  });
});

describe("the plugin", () => {
  const boss = { id: "u1", name: "Kari", managesPlugins: true };
  const options: { person: { id: string; name: string; managesPlugins?: boolean } } = { person: boss };
  let plugin: Awaited<ReturnType<typeof testPlugin>>;
  const call = <T>(name: string, input: unknown = null) => plugin.call(name, input) as Promise<T>;
  beforeAll(async () => {
    plugin = await testPlugin(fileURLToPath(new URL("..", import.meta.url)), options);
  });
  beforeEach(() => {
    plugin.seen.storage.clear();
    options.person = boss;
  });
  afterAll(closeSandboxes);

  it("keeps, changes, switches off and deletes formats", async () => {
    const id = await call<string>("saveFormat", { format: format() });
    expect(id).toBe("our-phishing-tool");
    expect(await call("saveFormat", { format: format({ label: "Another one" }) })).toBe("another-one");
    await expect(call("saveFormat", { format: format({ label: "our PHISHING tool" }) })).rejects.toThrow("There is a format with the name");
    expect(await call("saveFormat", { id, format: format({ label: "Phishing" }) })).toBe(id);
    await call("switchFormat", { id: "another-one", off: true });
    expect((await call<Kept[]>("listFormats")).map((k) => [k.id, k.format.label, k.format.off])).toEqual([["another-one", "Another one", true], [id, "Phishing", false]]);
    await call("deleteFormat", { id });
    await expect(call("saveFormat", { id, format: format() })).rejects.toThrow("Somebody deleted this format");
    await expect(call("switchFormat", { id, off: true })).rejects.toThrow("Somebody deleted this format");
    expect(await call<Kept[]>("listFormats")).toHaveLength(1);
  });

  it("checks what it is given, and who gives it", async () => {
    await expect(call("saveFormat", { format: { label: "x" } })).rejects.toThrow("This format can't be used");
    await expect(call("saveFormat", null)).rejects.toThrow("This format can't be used");
    options.person = { id: "u2", name: "Ola" };
    await expect(call("saveFormat", { format: format() })).rejects.toThrow("Only people who manage plugins can change this.");
    expect(plugin.seen.storage.size).toBe(0);
  });

  it("imports with a format", async () => {
    const id = await call<string>("saveFormat", { format: format() });
    const r = await plugin.import("csv", "phishing.csv", PHISHING, true, id);
    expect(r).toEqual(read(PHISHING));
    await expect(plugin.import("csv", "phishing.csv", PHISHING, true, "gone")).rejects.toThrow("This format isn't there any more");
  });
});

it("shows the same in the form as the import makes", () => {
  const { header, rows } = readExample(PHISHING);
  expect(findings({ header, rows }, format(), "our-phishing-tool", true)).toEqual(read(PHISHING));
});
