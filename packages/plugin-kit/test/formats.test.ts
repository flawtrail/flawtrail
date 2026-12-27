import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { csvHeader, csvRows, decodeText } from "../src/api.ts";
import { fittingFormats, formatProblem, MAX_FORMATS, readFormat } from "../src/formats.ts";
import { closeSandboxes, testPlugin, type TestOptions } from "../src/testing.ts";

// Tables, and the formats that people make for them.

describe("CSV", () => {
  it("reads quotes, line breaks and separators in cells", () => {
    expect([...csvRows(`a,"b, ""c""\r\nd",\r\n\r\n1,2,3\n"x"`, ",")]).toEqual([["a", `b, "c"\r\nd`, ""], ["1", "2", "3"], ["x"]]);
    expect([...csvRows("a,b,", ",")]).toEqual([["a", "b", ""]]);
    expect([...csvRows('a;"b"c;d\r"e";f', ";")]).toEqual([["a", "bc", "d"], ["e", "f"]]);
    expect([...csvRows("", ",")]).toEqual([]);
  });
  it("says when a quote never closes", () => {
    let cut = 0;
    expect([...csvRows(`a;"never closed\nb;c`, ";", 0, () => cut++)]).toEqual([["a", "never closed\nb;c"]]);
    expect([...csvRows(`a;"closed"`, ";", 0, () => cut++)]).toEqual([["a", "closed"]]);
    expect(cut).toBe(1);
  });
  it("finds the names of the columns, whatever stands above them", () => {
    expect(csvHeader("sep=;\nTitle;Risk\nx;y", ["risk", " TITLE "])).toEqual({ separator: ";", row: 1 });
    expect(csvHeader('Report, of today\n\n"Title"\t"Risk  level"\n', ["Title", "Risk level"])).toEqual({ separator: "\t", row: 1 });
    expect(csvHeader("Title;Risk\n", ["Title", "Host"])).toBeNull();
    expect(csvHeader("Title;Risk\n", [])).toBeNull();
    expect(csvHeader(`${"x;y\n".repeat(20)}Title;Risk\n`, ["Title", "Risk"])).toBeNull();
  });
});

describe("the text of a file", () => {
  const text = "Tittel;Mål\nSårbar tjener;kjøkken.example\n";
  const utf16 = Buffer.from(text, "utf16le");
  it.each([
    ["UTF-8", Buffer.from(text)],
    ["UTF-8 with its mark", Buffer.from(`\ufeff${text}`)],
    ["UTF-16", Buffer.concat([Buffer.from([0xff, 0xfe]), utf16])],
    ["UTF-16 the other way round", Buffer.concat([Buffer.from([0xfe, 0xff]), Buffer.from(utf16).swap16()])],
    ["UTF-16 without its mark", utf16],
    ["Windows-1252", Buffer.from(text, "latin1")],
  ])("is read from %s", (_, bytes) => expect(decodeText(bytes)).toBe(text));
  it("stays UTF-8 with one broken byte in it, and in what isn't a table", () => {
    expect(decodeText(Buffer.concat([Buffer.from("æøå "), Buffer.from([0xe6])]))).toBe("æøå \ufffd");
    expect(decodeText(Buffer.from('{"a":"æ"}', "latin1"))).toBe('{"a":"\ufffd"}');
    expect(decodeText(new Uint8Array())).toBe("");
  });
});

describe("a format", () => {
  it("needs a name, columns and an id", () => {
    expect(readFormat("format:our-tool", { label: " Our tool ", columns: ["Title"], more: 1 })).toEqual({ id: "our-tool", label: "Our tool", columns: ["Title"], off: false });
    for (const [key, value] of [["format:a", null], ["format:a", { label: "", columns: ["a"] }], ["format:a", { label: "a", columns: [] }], ["format:a", { label: "a", columns: [""] }], ["format:A b", { label: "a", columns: ["a"] }], ["format:", { label: "a", columns: ["a"] }]] as const) {
      expect(readFormat(key, value), key).toBeNull();
      expect(formatProblem(key, value)).not.toBe("");
    }
  });
  it("fits a file with all of its columns, and goes before one that knows fewer of them", () => {
    const fits = (...columns: string[][]) => fittingFormats("Title;Risk;Host\n", columns.map((c) => ({ columns: c }))).map((f) => f.columns.length);
    expect(fits(["Title"], ["title", "RISK"], ["Title", "Owner"])).toEqual([2]);
    expect(fits(["Title", "Risk"], ["Risk", "Host"])).toEqual([2, 2]);
    expect(fits(["Title", "Risk"], ["Risk", "Title"])).toEqual([2, 2]);
  });
});

describe("storing formats", () => {
  const folder = mkdtempSync(join(import.meta.dirname, "tmp-formats-"));
  const file = (path: string, text: string) => writeFileSync(join(folder, path), text);
  beforeAll(() => {
    for (const dir of ["src", "views"]) mkdirSync(join(folder, dir));
    file("plugin.json", JSON.stringify({ id: "tables", name: "Tables", version: "1.0.0", api: 1, description: "Reads tables.", publisher: "Someone", license: "MIT", importers: [{ id: "csv", label: "CSV", accepts: "CSV", extensions: [".csv"], formats: "format" }], views: [{ id: "formats", title: "Formats", place: "settings" }], settingsCalls: ["ask"] }));
    file("views/formats.html", "<p>Formats</p>");
    file("src/server.ts", `import { definePlugin } from "@flawtrail/plugin-kit";
export default definePlugin({
  calls: { async ask({ input: [method, ...args] }, flawtrail) { try { return (await flawtrail.storage[method](...args)) ?? null; } catch (e) { return e.code; } } },
  importers: { csv: ({ format }) => ({ issues: [{ rule: "a", title: String(format), severity: "low" }] }) },
});`);
  });
  afterAll(async () => {
    rmSync(folder, { recursive: true, force: true });
    await closeSandboxes();
  });
  const mine = { label: "Mine", columns: ["Title"] };
  async function tables(options: TestOptions = {}) {
    const p = await testPlugin(folder, options);
    return { ...p, ask: (method: string, ...args: unknown[]) => p.call("ask", [method, ...args]) };
  }

  it("is for whoever manages plugins", async () => {
    const p = await tables({ person: { id: "u1", name: "Ada", managesPlugins: true }, engagements: [{ id: "e1" }] });
    expect(await p.ask("set", "format:mine", mine)).toBeNull();
    expect(await p.ask("list", "format:")).toEqual([{ key: "format:mine", value: mine, finding: null, engagement: null }]);
    expect(await p.ask("set", "format:mine", { label: "Mine" })).toBe("invalid");
    expect(await p.ask("set", "format:mine", mine, { engagement: "e1" })).toBe("invalid");
    expect(await p.ask("delete", "format:mine")).toBeNull();
    expect(p.seen.storage.size).toBe(0);
  });
  it("isn't for anybody else, who can still read them", async () => {
    const p = await tables({ person: { id: "u2", name: "Ola" } });
    for (const [method, ...value] of [["set", mine], ["add", mine], ["delete"]] as [string, ...unknown[]][]) expect(await p.ask(method, "format:mine", ...value), method).toBe("forbidden");
    expect(await p.ask("set", "other", 1)).toBeNull();
    expect(await p.ask("list")).toEqual([]);
  });
  it("has an end", async () => {
    const p = await tables({ person: { id: "u1", name: "Ada", managesPlugins: true } });
    for (let i = 0; i < MAX_FORMATS; i++) p.seen.storage.set(`x${i}`, { key: `format:f${i}`, value: mine, finding: null, engagement: null, until: Infinity });
    expect(await p.ask("set", "format:one-more", mine)).toBe("limit");
  });
  it("is given to the importer", async () => {
    expect((await (await tables()).import("csv", "a.csv", "Title\nx", false, "mine")).issues[0]!.title).toBe("mine");
  });
});
