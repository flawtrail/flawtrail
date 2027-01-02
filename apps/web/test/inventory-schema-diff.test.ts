import { describe, expect, it } from "vitest";
import { compareOperations } from "../server/utils/inventory/schema-diff";

describe("saved OpenAPI operations", () => {
  it("matches named parameters and simple sets without treating a reorder as an edit", () => {
    const first = { in: "query", name: "id", required: true, schema: { type: "integer" } };
    const second = { in: "path", name: "id", schema: { type: "string" } };
    const a = { parameters: [first, second], required: ["id", "foo"], enum: [null, 5, "5"] };
    const b = { enum: ["5", null, 5], required: ["foo", "id"], parameters: [second, first] };
    expect(compareOperations(a, b, 1, false).total).toBe(0);
    const changed = { ...b, parameters: [second, { ...first, required: false }] };
    expect(compareOperations(a, changed, 1, true).changes).toEqual([{
      kind: "changed", beforePath: "/parameters/0/required", path: "/parameters/1/required", before: "true", after: "false",
    }]);
  });

  it("distinguishes a removed null, escapes pointers and reverses direction", () => {
    const a = { "a~/b": null, field: { type: "string" } };
    const b = { field: { type: "integer" }, new: { content: { "application/json": {} } } };
    const diff = compareOperations(a, b, 1, false);
    expect(diff.counts).toEqual({ added: 1, removed: 1, changed: 1 });
    expect(diff.changes[0]).toMatchObject({ path: "/a~0~1b", before: "null", kind: "removed" });
    expect(compareOperations(b, a, 1, true).changes[0]).toMatchObject({ path: "/a~0~1b", kind: "added" });
  });

  it("pages large changes and only previews permitted values for agents", () => {
    const a = Object.fromEntries(Array.from({ length: 500 }, (_, i) => [i, { description: "private" }]));
    const first = compareOperations({}, a, 1, true);
    expect(first).toMatchObject({ nextPage: 2, total: 500 });
    expect(first.changes).toHaveLength(25);
    expect(JSON.stringify(first)).not.toContain("private");
    const last = compareOperations({}, a, 20, true);
    expect(last.nextPage).toBeNull();
    expect(last.changes[24]?.path).toBe("/99");
    const note = "private".repeat(200);
    const b = { description: note, type: note, minimum: 5 };
    expect(compareOperations({}, b, 1, false).changes[0]?.after).toHaveLength(300);
    expect(JSON.stringify(compareOperations({}, b, 1, true))).not.toContain("private");
    expect(compareOperations({}, { [note]: true }, 1, true).changes[0]?.path).toHaveLength(512);
  });
});
