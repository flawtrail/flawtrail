import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { z } from "zod";
import { REPORT_EXAMPLE } from "../src/report-example";
import { reportFileSchema } from "../src/report-file";
import { SCHEMAS, jsonSchema } from "../src/schemas";
import { shippedThemes } from "../src/shipped";
import { startFiles } from "../src/start";
import { inPackage, inRoot } from "./kit";

const read = (path: string): unknown => JSON.parse(readFileSync(path, "utf8"));
/** Checks the way an editor does, with the file and not with what it was made of. */
const editor = (name: (typeof SCHEMAS)[number]) => z.fromJSONSchema(read(inPackage(`schemas/${name}.schema.json`)) as Parameters<typeof z.fromJSONSchema>[0]);
const START = startFiles({ id: "kelpie", name: "Kelpie Pay", company: "Kelpie Pay", madeUp: true, colour: "#0a7d5c", readable: "#0a7d5c" });

it.each(SCHEMAS)("%s.schema.json is what the code says: run pnpm --filter @flawtrail/theme-kit schemas", (name) => {
  expect(read(inPackage(`schemas/${name}.schema.json`))).toEqual(JSON.parse(JSON.stringify(jsonSchema(name))));
});

it("an editor marks nothing in the themes that come with Flawtrail, or in a new one", () => {
  for (const id of shippedThemes()) expect(editor("theme").safeParse(read(inRoot(`themes/${id}/theme.json`))).error, id).toBeUndefined();
  expect(editor("theme").safeParse(JSON.parse(START["theme.json"]!)).error).toBeUndefined();
  expect(editor("settings").safeParse(JSON.parse(START["settings.json"]!)).error).toBeUndefined();
  expect(editor("component").safeParse(read(inPackage("test/mossgate/components/key-figure.json"))).error).toBeUndefined();
});

it("an editor marks a value that doesn't exist", () => {
  const theme = JSON.parse(START["theme.json"]!) as { values: Record<string, unknown> };
  expect(editor("theme").safeParse({ ...theme, values: { ...theme.values, colours: {} } }).success).toBe(false);
});

it("the example of a report file is one", () => {
  expect(reportFileSchema.safeParse(REPORT_EXAMPLE).error).toBeUndefined();
  expect(editor("report").safeParse(REPORT_EXAMPLE).error).toBeUndefined();
});
