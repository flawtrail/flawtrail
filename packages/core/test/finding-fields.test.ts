import { addTexts } from "@flawtrail/i18n";
import { describe, expect, it } from "vitest";
import {
  FIELD_TYPES,
  MAX_ASKED_FIELDS,
  SAMPLE_REPORT_DATA,
  askedFieldsSchema,
  emptyFields,
  findingFields,
  parseThemeTokens,
  prepareForSharing,
  reportFields,
  sampleReport,
  type AskedField,
} from "../src";
import norwegian from "../../../locales/nb/reports.json";

addTexts("nb", "reports", norwegian);

const asked = (key: string, more: Partial<AskedField> = {}): AskedField => ({ key, label: key, type: "text", options: [], required: false, help: "", ...more });
const own = (key: string, more: Partial<AskedField> = {}) => ({ ...asked(key, more), order: 0 });
const ok = (fields: unknown) => askedFieldsSchema.safeParse(fields).success;

describe("what a theme asks for on findings", () => {
  it("is a short list of well-formed fields", () => {
    expect(askedFieldsSchema.parse([{ key: "floor", label: "Floor" }])).toEqual([asked("floor", { label: "Floor" })]);
    expect(parseThemeTokens({}).findingFields).toEqual([]);
    expect(ok([asked("floor"), asked("floor")])).toBe(false);
    expect(ok([asked("building", { type: "select" })])).toBe(false);
    for (const key of ["Floor", "1st", "a-b", "__proto__", "constructor", ""]) expect(ok([asked(key)]), key).toBe(false);
    const many = Array.from({ length: MAX_ASKED_FIELDS + 1 }, (_, i) => asked(`f${i}`));
    expect(ok(many)).toBe(false);
    expect(ok(many.slice(1))).toBe(true);
  });

  it("comes after the organisation's own, which win where both have one", () => {
    const fields = findingFields([own("ticket"), own("building", { label: "Site", type: "select", options: ["Oslo"] })], [asked("building", { required: true }), asked("floor", { required: true })]);
    expect(fields.map((f) => [f.key, f.label, f.type, f.required, f.asked])).toEqual([
      ["ticket", "ticket", "text", false, false],
      ["building", "Site", "select", true, true],
      ["floor", "floor", "text", true, true],
    ]);
    expect(emptyFields(fields, { building: "Oslo", floor: "" }).map((f) => f.key)).toEqual(["floor"]);
    expect(emptyFields([asked("seen", { type: "boolean", required: true })], { seen: false })).toEqual([]);
  });

  it("is all of the organisation's values that the report gets", () => {
    const fields = findingFields([own("ticket"), own("cost", { type: "number" })], [asked("cost"), asked("visited", { type: "date" }), asked("seen", { type: "boolean" }), asked("empty")]);
    const values = { ticket: "SEC-1", cost: 1200.5, visited: "2026-11-04", seen: false, empty: "", old: "from another theme", list: ["x"] };
    expect(reportFields(fields, values, "en").map((f) => [f.key, f.value, f.text])).toEqual([["cost", 1200.5, "1,200.5"], ["visited", "2026-11-04", "4 November 2026"], ["seen", false, "No"]]);
    expect(reportFields(fields, values, "nb").at(-1)!.text).toBe("Nei");
    expect(reportFields([{ ...asked("list"), order: 0, asked: true }], values, "en")).toEqual([]);
    expect(reportFields(fields, null, "en")).toEqual([]);
  });

  it("has something in every field of the sample", () => {
    const fields = FIELD_TYPES.map((type) => asked(type, { type, options: type === "select" ? ["One", "Two"] : [] }));
    for (const f of sampleReport({ findingFields: fields }).findings) expect(f.fields!.map((x) => x.key)).toEqual([...FIELD_TYPES]);
    expect(sampleReport({ findingFields: [] })).toBe(SAMPLE_REPORT_DATA);
  });

  it("loses the company's name when the theme is shared", () => {
    const { tokens, changes } = prepareForSharing(parseThemeTokens({ findingFields: [asked("site", { label: "Nordlys Energi site", type: "select", options: ["Nordlys Energi, Oslo", "Other"], help: "Ask kari@nordlys.no" })] }), { names: ["Nordlys Energi"], fonts: {}, pictures: [] });
    expect(JSON.stringify(tokens.findingFields)).not.toMatch(/nordlys/i);
    expect(tokens.findingFields[0]).toMatchObject({ key: "site", type: "select", options: ["Fjellvakt Security, Oslo", "Other"] });
    expect(changes.map((c) => c.label)).toContain("Fields on findings");
  });
});
