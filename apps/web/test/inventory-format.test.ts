import { readFileSync } from "node:fs";
import { join } from "node:path";
import { assetSchema, serviceSchema } from "@flawtrail/core/inventory";
import { readInventoryFile } from "@flawtrail/core/inventory/formats";
import { describe, expect, it } from "vitest";

// The guide that others write their files by.

const guide = readFileSync(join(import.meta.dirname, "../../../docs/INVENTORY-FORMAT.md"), "utf8").replaceAll("\r\n", "\n");

describe("the guide to the inventory's file format", () => {
  const examples = [...guide.matchAll(/^```(json|jsonl|csv)\n([\s\S]*?)^```/gm)].map(([, kind, text]) => ({ kind: kind!, text: text! }));

  it("has an example of each kind", () => expect(examples.map((e) => e.kind)).toEqual(["json", "jsonl", "csv"]));
  it.each(examples)("has an example in $kind that is read whole", async ({ kind, text }) => {
    const read = await readInventoryFile([new TextEncoder().encode(text)]);
    expect([read.format, read.notes]).toEqual([kind === "csv" ? "csv" : "flawtrail", []]);
    expect(read.assets).toHaveLength(kind === "json" ? 3 : 2);
    for (const asset of read.assets) expect(assetSchema.safeParse(asset).error?.issues, JSON.stringify(asset)).toBeUndefined();
  });
  it.each([...Object.keys(assetSchema.shape), ...Object.keys(serviceSchema.shape)])("says what %s is", (property) => {
    expect(guide).toMatch(new RegExp(`^\\| [^|]*\`${property}\`[^|]*\\|`, "m"));
  });
});
