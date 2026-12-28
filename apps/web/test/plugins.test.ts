import { inflateRawSync } from "node:zlib";
import { describe, expect, it, vi } from "vitest";
import { WEBHOOK_EVENTS } from "@flawtrail/core";
import { ALL_PLUGIN_EVENTS } from "@flawtrail/plugin-kit";
import { zip } from "../server/utils/zip";
import { standIn } from "../../../packages/db/src/dev/stand-in";

vi.mock("@flawtrail/db", async (original) => ({ ...(await original<object>()), loadReportSource: vi.fn() }));
const component = (name: string, template = "<div/>") => ({ name, label: name, description: "", icon: "box", inline: false, template, css: "", args: [] });
let library = [component("card", '<div><card-row /></div>'), component("card-row"), component("other")];
vi.stubGlobal("db", standIn({ ComponentDefinition: () => library }));
const { componentsOf, pinComponents } = await import("../server/utils/report");

describe("events", () => {
  // Their details come from the webhooks' list of what is safe to pass on.
  it("a plugin can only listen to what webhooks know too", () => {
    expect(ALL_PLUGIN_EVENTS.filter((e) => !(WEBHOOK_EVENTS as readonly string[]).includes(e))).toEqual([]);
  });
});

describe("components of a delivered report", () => {
  const used = (name: string) => ({ type: "componentBlock", attrs: { name, props: {} } });
  it("keeps the ones it uses, also inside findings and other components", async () => {
    const inReport = await componentsOf({ content: { type: "doc", content: [used("card")] }, data: {} });
    expect(inReport.map((c) => c.name).sort()).toEqual(["card", "card-row"]);
    const inFinding = await componentsOf({ content: { type: "doc", content: [] }, data: { findings: [{ description: { type: "doc", content: [used("other")] } }] } });
    expect(inFinding.map((c) => c.name)).toEqual(["other"]);
  });
  it("renders with those, whatever they became since", async () => {
    const kept = await componentsOf({ content: { type: "doc", content: [used("other")] }, data: {} });
    library = [component("card"), component("other", "<b>new</b>")];
    expect(pinComponents(library, kept).find((c) => c.name === "other")!.template).toBe("<div/>");
  });
});

describe("ZIP files", () => {
  it("hold what was put in, under the right names", () => {
    const files = [{ path: "findings/Æ.md", data: Buffer.from("text ".repeat(200)) }, { path: "one.bin", data: Buffer.from([1, 2, 3]) }];
    const z = zip(files);
    const end = z.length - 22;
    expect(z.readUInt32LE(end)).toBe(0x06054b50);
    expect(z.readUInt16LE(end + 10)).toBe(2);
    let at = z.readUInt32LE(end + 16);
    for (const f of files) {
      expect(z.readUInt32LE(at)).toBe(0x02014b50);
      const [method, packed, size, name, offset] = [z.readUInt16LE(at + 10), z.readUInt32LE(at + 20), z.readUInt32LE(at + 24), z.readUInt16LE(at + 28), z.readUInt32LE(at + 42)];
      expect(z.subarray(at + 46, at + 46 + name).toString("utf8")).toBe(f.path);
      expect(size).toBe(f.data.length);
      expect(z.readUInt32LE(offset)).toBe(0x04034b50);
      const start = offset + 30 + z.readUInt16LE(offset + 26);
      const body = z.subarray(start, start + packed);
      expect((method ? inflateRawSync(body) : body).equals(f.data)).toBe(true);
      at += 46 + name;
    }
    expect(at).toBe(end);
  });
});
