import { describe, expect, it } from "vitest";
import { applyMapping, asKept, effectivePolicy, hiddenTypes, mappingSchema, onlyOwn, ownParts, partOf, pathsIn, policySchema, POLICY_PARTS, readParts, typePolicy, valueAt } from "../src/inventory";

describe("a source's own fields", () => {
  const record = { name: "portal-01", support_group: { display_value: "Platform" }, "u.env": "P", location: { rack: "B12", "row.no": 4 }, ports: [{ port: 443 }, { port: 22 }], empty: null };

  it("are found by their path in what it sent", () => {
    expect(valueAt(record, "support_group.display_value")).toBe("Platform");
    expect(valueAt(record, "u.env")).toBe("P");
    expect(valueAt(record, "location.row.no")).toBe(4);
    expect(valueAt(record, "ports.port")).toEqual([443, 22]);
    expect(valueAt(record, "ports.1.port")).toBe(22);
    expect(valueAt(record, "empty")).toBeNull();
    for (const path of ["nothing", "location.nothing", "name.length", "ports.9", "ports.nothing", "constructor", "__proto__.toString", ""]) expect(valueAt(record, path)).toBeUndefined();
    expect(valueAt("text", "length")).toBeUndefined();
  });

  it("get the names and values they have here, and what isn't mapped stays", () => {
    const { fields } = mappingSchema.parse({ fields: [{ from: "u.env", to: "environment", values: { P: "Production" } }, { from: "support_group.display_value", to: "support_team" }, { from: "gone", to: "rack" }] });
    const given = { support_team: "from the source itself", rack: "A1", "u.env": "T" };
    const out = applyMapping(given, record, { fields });
    // Its own field comes before the record, and the mapping before a field that happens to have the name.
    expect(out.fields).toEqual({ environment: "T", support_team: "Platform", rack: "A1" });
    expect(out.mapped).toEqual([{ from: "u.env", to: "environment", raw: "T", value: "T" }, { from: "support_group.display_value", to: "support_team", raw: "Platform", value: "Platform" }]);
    expect(given).toHaveProperty("rack", "A1");
  });

  it("can swap names, and are turned one by one in a list", () => {
    const { fields } = mappingSchema.parse({ fields: [{ from: "a", to: "b" }, { from: "b", to: "a" }, { from: "zones", to: "zone", values: { "1": "Red", true: "Yes" } }] });
    expect(applyMapping({ a: 1, b: 2, zones: [1, true, "3"] }, null, { fields }).fields).toEqual({ a: 2, b: 1, zone: ["Red", "Yes", "3"] });
  });
});

describe("the fields to choose from in a record", () => {
  it("are paths that lead to a value, with the first one that is there", () => {
    const record = { name: "portal-01", "u.env": "P", empty: "", none: null, ports: [{ port: 443 }, { port: 22, tls: false }], tags: ["web"] };
    expect(pathsIn(record)).toEqual([{ path: "name", sample: "portal-01" }, { path: "u.env", sample: "P" }, { path: "ports.port", sample: "443" }, { path: "ports.tls", sample: "false" }, { path: "tags", sample: "web" }]);
    for (const { path } of pathsIn(record)) expect(valueAt(record, path)).toBeDefined();
    expect(pathsIn("text")).toEqual([]);
  });

  it("are never more than somebody can look through, nor deeper", () => {
    let deep: unknown = "x";
    for (let i = 0; i < 5000; i++) deep = { a: deep };
    expect(pathsIn(deep)).toEqual([]);
    expect(pathsIn(Object.fromEntries(Array.from({ length: 900 }, (_, i) => [`f${i}`, "x".repeat(500)])))).toHaveLength(300);
    expect(pathsIn({ long: "x".repeat(500) })[0]!.sample).toHaveLength(80);
  });
});

describe("the settings in parts", () => {
  const usual = policySchema.parse({});

  it("cover all of the settings", () => {
    const parts = POLICY_PARTS.map((p) => p.split(".")[0]);
    expect([...new Set(parts)].sort()).toEqual(Object.keys(usual).sort());
  });

  it("are read whole and refused when something in them is wrong", () => {
    expect(readParts({ history: { keep: "changes", changes: 5 } })).toEqual({ parts: { history: { keep: "changes", changes: 5, months: 12 } } });
    expect(readParts({ "types.ip": { staleDays: 3 } })).toMatchObject({ parts: { "types.ip": { staleDays: 3, shown: true } } });
    expect(readParts({ history: { keep: "changes", changes: 0 } })).toMatchObject({ error: expect.stringContaining("history.changes") });
  });

  it("are kept for a customer only where they differ", () => {
    const own = onlyOwn(usual, { history: { ...usual.history, changes: 5 }, tags: { ...usual.tags }, "types.domain": typePolicy(usual, "domain") });
    const row = asKept({}, own);
    expect(row).toEqual({ history: { ...usual.history, changes: 5 } });
    expect(ownParts(row)).toEqual(["history"]);
    expect(partOf(effectivePolicy({}, row), "history")).toMatchObject({ changes: 5 });
    const both = asKept(row, { "types.ip": { ...typePolicy(usual, "ip"), shown: false } });
    expect(ownParts(both)).toEqual(["history", "types.ip"]);
    expect(hiddenTypes(effectivePolicy({}, both))).toEqual(["ip"]);
    expect(asKept(both, { history: undefined, "types.ip": undefined })).toEqual({});
  });
});
