import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { modelNames, type ModelName } from "@flawtrail/db";
import { TABLES } from "@flawtrail/db/lock";

// What happens to each table when an engagement is locked away is one list. This reads the
// schema and fails when something in there isn't in the list: decide about it, and write it down.

const schema = readFileSync(join(import.meta.dirname, "../../../packages/db/prisma/schema.prisma"), "utf8");
const models = new Map([...schema.matchAll(/^model (\w+) \{([\s\S]*?)^\}/gm)].map(([, name, body]) => [name!, body!]));
/** What holds something of an engagement: whatever points at one of these has to be thought about. */
const ABOUT = ["Engagement", "Finding", "ReportVersion", "Asset"];
/** Columns with an id and no relation. */
const PLAIN = /^(engagement|finding|version|report|asset|evidence|pdfAsset)Ids?$|^room$/;
/** The look of the installation, and versions of plugins. */
const NOT_THOSE: Record<string, string[]> = { Plugin: ["versionId"], PluginVersion: ["versionId"], Theme: ["latestVersionId"] };

function pointing(name: string, body: string): string[] {
  const columns = new Set<string>();
  for (const line of body.split("\n").map((l) => l.trim())) {
    if (line.startsWith("//") || line.startsWith("@@")) continue;
    const relation = /^\w+\s+(\w+)\??\s+@relation\(.*fields: \[([^\]]+)\]/.exec(line);
    if (relation && ABOUT.includes(relation[1]!)) for (const c of relation[2]!.split(",")) columns.add(c.trim());
    const column = /^(\w+)\s+String/.exec(line)?.[1];
    // In the inventory an asset is a host or a domain, not an upload.
    if (column === "assetId" && name.startsWith("Inventory")) continue;
    if (column && PLAIN.test(column) && !NOT_THOSE[name]?.includes(column)) columns.add(column);
  }
  return [...columns].sort();
}

describe("the list of tables for locking away", () => {
  it("has every table of the schema, and no others", () => {
    expect(models.size).toBeGreaterThan(50);
    expect(Object.keys(TABLES).sort()).toEqual([...models.keys()].sort());
    expect(Object.keys(TABLES).sort()).toEqual([...modelNames].sort());
  });

  it.each([...models])("says of %s which columns point at an engagement, a finding, a report version or an upload", (name, body) => {
    const fate = TABLES[name as ModelName];
    expect(fate, `${name} isn't in TABLES (packages/db/src/lock/tables.ts)`).toBeDefined();
    expect("points" in fate ? [...(fate.points ?? [])].sort() : [], `Columns of ${name}`).toEqual(pointing(name, body));
  });

  it("empties only columns that are there", () => {
    for (const [name, fate] of Object.entries(TABLES)) if (fate.fate === "cut") for (const c of Object.keys(fate.empty)) expect(models.get(name)).toMatch(new RegExp(`^  ${c}\\s`, "m"));
  });
});
