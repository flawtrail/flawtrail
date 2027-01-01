import { mkdir, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { buildPlugin } from "@flawtrail/plugin-kit/build";
import { offlineEditor } from "./application.ts";

export function buildWhiteboards() {
  return buildPlugin(fileURLToPath(new URL("../", import.meta.url)), { transformApplication: offlineEditor });
}

if (import.meta.main) {
  const plugin = await buildWhiteboards();
  const dir = new URL("../dist/", import.meta.url);
  await mkdir(dir, { recursive: true });
  await writeFile(new URL("whiteboards.flawtrail-plugin.json", dir), plugin.text);
  console.log(plugin.hash);
}
