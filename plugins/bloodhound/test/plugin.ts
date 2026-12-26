import { fileURLToPath } from "node:url";
import type { ImportResultOutput } from "@flawtrail/plugin-kit";
import { testPlugin } from "@flawtrail/plugin-kit/testing";
import { collection, type World, world } from "./build.ts";

// The plugin, built and in the real sandbox, once for each test file.

let plugin: ReturnType<typeof testPlugin> | undefined;
export const start = () => (plugin ??= testPlugin(fileURLToPath(new URL("..", import.meta.url))));

export const read = async (content: string | Record<string, string>, informational = false, name = typeof content === "string" ? "file.json" : "collection.zip") => (await start()).import("bloodhound", name, content, informational);
/** Imports the healthy domain with something changed. */
export const readWorld = (change?: (w: World) => void, informational = false) => read(collection(world(change)), informational);

export const byRule = (r: ImportResultOutput, rule: string) => {
  const issue = r.issues.find((i) => i.rule === rule);
  if (!issue) throw new Error(`No ${rule} in ${rules(r).join(", ")}`);
  return issue;
};
export const rules = (r: ImportResultOutput) => r.issues.map((i) => `${i.severity} ${i.rule}`).sort();
export const path = (r: ImportResultOutput, i = 0) => {
  const p = r.attackPaths?.[i];
  if (!p) throw new Error(`There is no path ${i}: ${JSON.stringify(r.attackPaths)}`);
  return p;
};
