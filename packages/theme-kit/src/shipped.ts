import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { readThemeFolder } from "@flawtrail/plugin-kit/theme-folder";
import { Problem } from "./say";

/** The themes that come with Flawtrail: beside the program in the package, and at the top of the source. */
const ROOT = [new URL("./themes/", import.meta.url), new URL("../../../themes/", import.meta.url)].map((u) => fileURLToPath(u)).find((p) => existsSync(p));

export const shippedThemes = (): string[] => (ROOT ? readdirSync(ROOT, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name).sort() : []);

export async function shippedTheme(id: string): Promise<Record<string, string>> {
  if (!ROOT || !shippedThemes().includes(id)) throw new Problem(`There is no theme "${id}". There are: ${shippedThemes().join(", ")}.`);
  return readThemeFolder(join(ROOT, id));
}
