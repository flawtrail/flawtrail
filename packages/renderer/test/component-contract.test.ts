import { loadTexts } from "@flawtrail/i18n/files";
import { describe, expect, it } from "vitest";
import {
  BUILTIN_CATALOGUE,
  OVERRIDABLE_COMPONENTS,
  SAMPLE_META,
  SAMPLE_REPORT_DATA,
  componentContract,
  componentShape,
  emptyReportData,
  parseThemeTokens,
  type ComponentArg,
  type Contract,
  type ReportData,
} from "@flawtrail/core";
import { BUILTIN_COMPONENTS, createRenderContext, type RenderContextInput } from "../src/index";
import { builtinData } from "../src/components/contract";

// Themes that are out there read these names: what is written about them in
// packages/core/src/component-contract.ts has to be what they get.

loadTexts();

const context = (report: ReportData, more: Partial<RenderContextInput> = {}) => createRenderContext({ tokens: parseThemeTokens({}), meta: SAMPLE_META, report, components: BUILTIN_COMPONENTS, now: new Date("2026-11-20T10:00:00Z"), ...more });

/** Where a value isn't what the contract says, and what of the contract isn't there. */
function wrong(value: unknown, c: Contract, path: string): string[] {
  if (value === null) return c.orNull ? [] : [`${path} is null`];
  if (value === undefined) return [`${path} isn't there`];
  switch (c.type) {
    case "list":
      if (!Array.isArray(value)) return [`${path} isn't a list`];
      return value.flatMap((x, i) => wrong(x, c.items ?? { type: "object", description: "", fields: c.fields }, `${path}[${i}]`));
    case "object": {
      if (typeof value !== "object" || Array.isArray(value)) return [`${path} isn't an object`];
      const fields = c.fields!;
      return [
        ...Object.keys(value).filter((k) => !(k in fields)).map((k) => `${path}.${k} isn't in the contract`),
        ...Object.entries(fields).flatMap(([k, f]) => wrong((value as Record<string, unknown>)[k], f, `${path}.${k}`)),
      ];
    }
    case "yes or no":
      return typeof value === "boolean" ? [] : [`${path} is ${JSON.stringify(value)}`];
    case "number":
      return typeof value === "number" && Number.isFinite(value) ? [] : [`${path} is ${JSON.stringify(value)}`];
    case "color":
      return typeof value === "string" && /^#[0-9a-f]{6}([0-9a-f]{2})?$/i.test(value) ? [] : [`${path} is ${JSON.stringify(value)}`];
    case "text":
      return typeof value === "string" && (!c.options || c.options.includes(value)) ? [] : [`${path} is ${JSON.stringify(value)}`];
  }
}
const check = (name: string, props: Record<string, unknown>, ctx: ReturnType<typeof context>) => wrong(builtinData(name, props, ctx), { type: "object", description: "", fields: componentShape(name)! }, "component");

/** Everything a tester can choose, one property at a time, and nonsense. */
const choices = (a: ComponentArg): unknown[] => {
  const odd = [undefined, null, "", "x".repeat(300), -1, 0, 1e9, "NaN", true, false, [], [{}], [null, 7], { a: 1 }];
  const row = (kind: string) => (kind === "number" ? [null, "", 3, -2, "2.5", 1e300, 1.7e308] : ["", "Text", "2026-11-02", "done", "up"]);
  return [...odd, ...(a.options ?? []).map((o) => o.value), ...(a.columns ? [Array.from({ length: 50 }, (_, i) => Object.fromEntries(a.columns!.map((c, k) => [c.key, c.options?.[i % c.options.length]?.value ?? row(c.kind)[(i + k) % row(c.kind).length]])))] : [])];
};

const [path] = SAMPLE_REPORT_DATA.attackPaths;
const REPORTS: Record<string, ReportData> = {
  "the sample report": SAMPLE_REPORT_DATA,
  "a report without findings": emptyReportData(),
  "a report with little filled in": {
    ...SAMPLE_REPORT_DATA,
    findings: SAMPLE_REPORT_DATA.findings.map((f) => ({ ...f, cvss: null, status: null, system: "", affected: [] })),
    attackPaths: path ? [{ ...path, steps: path.steps.map((s) => ({ ...s, title: "", findingId: "gone" })) }] : [],
    sla: {},
  },
};

describe("the contract of the built-in components", () => {
  it("is there for each one that a theme can draw its own way, and for no other", () => {
    for (const { name } of BUILTIN_CATALOGUE) {
      const has = OVERRIDABLE_COMPONENTS.includes(name);
      expect([name, !!componentShape(name), componentContract(name).length > 0, !!builtinData(name, {}, context(SAMPLE_REPORT_DATA))]).toEqual([name, has, has, has]);
    }
    expect(componentShape("constructor")).toBeNull();
    expect(builtinData("constructor", {}, context(SAMPLE_REPORT_DATA))).toBeNull();
  });

  it.each(OVERRIDABLE_COMPONENTS.map((name) => [name]))("%s gives what it says, whatever is chosen", (name) => {
    const { args } = BUILTIN_CATALOGUE.find((c) => c.name === name)!;
    for (const report of Object.values(REPORTS)) {
      const ctx = context(report, { fieldDefs: [{ key: "floor", label: "Floor" }] as never, meta: { ...SAMPLE_META, fields: { floor: "Third" } }, versions: [{ number: 1, name: "", date: "2026-11-20", author: "Kari Nordmann", kind: "delivery", note: "" }] });
      const id = name === "attack-path" ? { id: report.attackPaths[0]?.id } : {};
      expect(check(name, id, ctx)).toEqual([]);
      expect(check(name, name === "field" ? { field: "floor" } : {}, ctx)).toEqual([]);
      for (const a of args) for (const v of choices(a)) expect([a.key, check(name, { ...id, [a.key]: v }, ctx)]).toEqual([a.key, []]);
    }
  });

  it("has slices that follow each other and fill the whole", () => {
    const ctx = context(SAMPLE_REPORT_DATA);
    const { figures } = builtinData("severity-summary", {}, ctx) as unknown as { figures: { share: number; from: number; to: number }[] };
    expect(figures.map((f) => [f.from, f.to])).toEqual([[0, 0], [0, 0.25], [0.25, 0.5], [0.5, 0.75], [0.75, 1]]);
    // Three tenths and such don't add up to 1 on their own.
    const rows = [0.1, 0.2, -4, 0.3, 0.7, 0.1, null].map((value) => ({ label: "x", value }));
    const { points } = builtinData("chart", { rows }, ctx) as unknown as { points: typeof figures };
    points.slice(1).forEach((x, i) => expect(x.from).toBe(points[i]!.to));
    expect([points[0]!.from, points.at(-1)!.to]).toEqual([0, 1]);
    expect(points[2]).toMatchObject({ share: 0, from: points[2]!.to });
    const nothing = builtinData("chart", { rows: [{ label: "x", value: 0 }] }, ctx) as unknown as { points: typeof figures };
    expect(nothing.points[0]).toMatchObject({ share: 0, from: 0, to: 0 });
  });

  it("has an example of everything that isn't a list or an object, and of the right kind", () => {
    const off: string[] = [];
    const walk = (c: Contract, path: string) => {
      if (c.example !== undefined) off.push(...wrong(JSON.parse(c.example), c, path));
      else if (c.type !== "list" && c.type !== "object" && !path.includes(".values.")) off.push(`${path} has no example`);
      if (c.items) walk(c.items, `${path}[]`);
      for (const [key, f] of Object.entries(c.fields ?? {})) walk(f, `${path}.${key}`);
    };
    for (const name of OVERRIDABLE_COMPONENTS) for (const [key, c] of Object.entries(componentShape(name)!)) walk(c, `${name}.${key}`);
    expect(off).toEqual([]);
  });

  it("is a line for each thing, in the words a template uses", () => {
    const lines = componentContract("severity-summary");
    expect(lines.map((l) => l.path)).toEqual(expect.arrayContaining(["component.figures", "component.figures[].share", "component.total", "component.values", "component.values.show"]));
    expect(lines.find((l) => l.path === "component.figures[].severity")).toMatchObject({ type: "text", options: ["critical", "high", "medium", "low", "info"] });
    expect(componentContract("key-takeaways").map((l) => l.path)).toContain("component.points[]");
    expect(componentContract("chart").find((l) => l.path === "component.points[].value")!.type).toBe("number or null");
    expect(lines.every((l) => l.description && !l.description.endsWith("."))).toBe(true);
  });
});
