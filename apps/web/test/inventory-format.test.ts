import { readFileSync } from "node:fs";
import { join } from "node:path";
import { assetSchema, serviceSchema } from "@flawtrail/core/inventory";
import { readInventoryFile } from "@flawtrail/core/inventory/formats";
import { describe, expect, it } from "vitest";

// The guide that others write their files by.

const guide = readFileSync(join(import.meta.dirname, "../../../docs/INVENTORY-FORMAT.md"), "utf8").replaceAll("\r\n", "\n");

describe("the guide to the inventory's file format", () => {
  const expected = [
    { kind: "json", count: 3 }, { kind: "jsonl", count: 2 }, { kind: "json", count: 1, routes: true }, { kind: "csv", count: 2 },
  ];
  const examples = [...guide.matchAll(/^```(json|jsonl|csv)\n([\s\S]*?)^```/gm)].map(([, kind, text], index) => ({ kind: kind!, text: text!, example: expected[index]! }));

  it("has an example of each kind", () => expect(examples.map((e) => e.kind)).toEqual(expected.map((e) => e.kind)));
  it.each(examples)("has an example in $kind that is read whole", async ({ kind, text, example }) => {
    const read = await readInventoryFile([new TextEncoder().encode(text)]);
    expect([read.format, read.notes]).toEqual([kind === "csv" ? "csv" : "flawtrail", []]);
    expect(read.assets).toHaveLength(example.count);
    if (example.routes) {
      expect(assetSchema.parse(read.assets[0]).services?.[0]?.endpoints).toMatchObject([{
        method: "GET", path: "/v1/accounts/{id}", openapi: { operationId: "getAccount" }, responseSample: { status: "active" },
      }]);
    }
    for (const asset of read.assets) expect(assetSchema.safeParse(asset).error?.issues, JSON.stringify(asset)).toBeUndefined();
  });
  it.each([...Object.keys(assetSchema.shape), ...Object.keys(serviceSchema.shape)])("says what %s is", (property) => {
    expect(guide).toMatch(new RegExp(`^\\| [^|]*\`${property}\`[^|]*\\|`, "m"));
  });
});
