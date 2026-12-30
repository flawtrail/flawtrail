import { beforeEach, describe, expect, it, vi } from "vitest";
import { standIn, type Asked } from "../../../packages/db/src/dev/stand-in";

// Recognising files by the formats that people made in a plugin's screen.

type Plugin = { id: string; package: { manifest: { name: string; importers: object[]; settings: [] } } };
const plugins: Plugin[] = [];
const rows: { key: string; value: unknown }[] = [];
vi.mock("../server/utils/plugins/active", () => ({ activePlugins: async () => plugins, activePlugin: async (id: string) => plugins.find((p) => p.id === id) ?? null }));
vi.mock("../server/utils/plugins/run", () => ({ PluginError: class extends Error {}, runPlugin: vi.fn() }));
const log: Asked[] = [];
vi.stubGlobal("db", standIn({ PluginStore: () => rows }, { log }));
vi.stubGlobal("decodeScanText", (data: Buffer) => data.toString("utf8"));
const { chosenImporter, detectImporter } = await import("../server/utils/plugins/files");
const { assetImporters, detectAssets } = await import("../server/utils/plugins/assets");

const importer = (id: string, more: object = {}) => ({ id, label: id, accepts: id, extensions: [".csv"], detect: { root: [], contains: [] }, ...more });
const store = (id: string, label: string, columns: unknown, more: object = {}) => rows.push({ key: `format:${id}`, value: { label, columns, ...more } });
const found = async (text: string, fileName = "export.csv") => {
  const f = await detectImporter(text, { fileName });
  return f && (f.format?.label ?? f.importer.label);
};

beforeEach(() => {
  rows.length = 0;
  plugins.splice(0, plugins.length, { id: "scanners", package: { manifest: { name: "More scanners", settings: [], importers: [importer("known", { detect: { root: ["Scan"], contains: [";QID;"] } }), importer("csv", { formats: "format" })] } } });
});

describe("a file from a format that people made", () => {
  it("is recognised by its columns", async () => {
    store("phishing", "Our phishing tool", ["Tittel", "Alvorlighet"]);
    expect(await found("Rapport;\nAlvorlighet;TITTEL;Bruker\n")).toBe("Our phishing tool");
    expect(await found('<?xml version="1.0"?><Scan>Tittel;Alvorlighet</Scan>')).toBe("known");
  });
  it("goes to the format that knows more of its columns", async () => {
    store("a", "Short", ["Title", "Risk"]);
    store("b", "Long", ["Title", "Risk", "Host"]);
    expect(await found("Title,Risk,Host\n")).toBe("Long");
    expect(await found("Title,Risk\n")).toBe("Short");
  });
  it("needs a choice when two fit, or a scanner fits too", async () => {
    store("a", "Første", ["Title", "Risk"]);
    store("b", "Second", ["Risk", "Title"]);
    await expect(found("Title,Risk\n")).rejects.toThrow("“Første” and “Second” both fit this file. Choose the right one under Scanner and import it again.");
    rows.pop();
    await expect(found("Title;QID;Risk\n")).rejects.toThrow("“known” and “Første” both fit this file.");
    expect(await found("Name;QID;Risk\n")).toBe("known");
  });
  it("says where to describe a table that nobody knows", async () => {
    await expect(found("Name;Risk\n")).rejects.toThrow("an administrator can add the format in Settings, Plugins, More scanners.");
    expect(await found("Name;Risk\n", "scan.json")).toBeNull();
    plugins[0]!.package.manifest.importers.pop();
    expect(await found("Name;Risk\n")).toBeNull();
  });
  it("isn't recognised by one that is turned off or broken", async () => {
    store("a", "Off", ["Title"], { off: true });
    store("b", "Broken", "Title");
    store("c", "x".repeat(61), ["Title"]);
    await expect(found("Title;Risk\n")).rejects.toThrow("doesn't recognise the columns");
  });
  it("only counts what is stored for everybody", async () => {
    await found("Title\n").catch(() => undefined);
    expect(log.at(-1)).toMatchObject({ table: "PluginStore", before: expect.arrayContaining([{ method: "where", args: [{ pluginId: "scanners", scope: "" }] }]) });
  });
});

describe("a file about assets", () => {
  beforeEach(() => void plugins.push({ id: "harbour", package: { manifest: { name: "Harbour", settings: [], importers: [importer("export", { gives: "assets", detect: { root: [], contains: ["\"harbour\""] } })] } } }));

  it("goes into the asset inventory, and never into an engagement as findings", async () => {
    expect((await assetImporters()).map((i) => i.tool)).toEqual(["plugin:harbour:export"]);
    expect((await detectAssets(Buffer.from('{"harbour":[]}')))?.tool).toBe("plugin:harbour:export");
    expect(await detectAssets(Buffer.from("<Scan/>"))).toBeNull();
    await expect(found('{"harbour":[]}')).rejects.toThrow(/doesn't recognise the columns/);
    expect(await found('{"harbour":[]}', "export.json")).toBeNull();
    expect(await chosenImporter("plugin:harbour:export")).toBeNull();
    expect((await chosenImporter("plugin:harbour:export", "assets"))?.importer.id).toBe("export");
    expect(await chosenImporter("plugin:scanners:known", "assets")).toBeNull();
  });
});

describe("the format somebody chose", () => {
  it("has to be there, and on", async () => {
    store("mine", "Mine", ["Title"]);
    store("off", "Off", ["Title"], { off: true });
    expect((await chosenImporter("plugin:scanners:csv:mine"))?.format).toEqual({ id: "mine", label: "Mine", columns: ["Title"], off: false });
    expect((await chosenImporter("plugin:scanners:known"))?.importer.id).toBe("known");
    for (const tool of ["plugin:scanners:csv", "plugin:scanners:csv:off", "plugin:scanners:csv:gone", "plugin:scanners:known:mine", "plugin:scanners:csv:mine:x", "plugin:other:csv:mine", "csv"]) expect(await chosenImporter(tool), tool).toBeNull();
  });
});
