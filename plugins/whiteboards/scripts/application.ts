import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";

// Excalidraw ships relative URLs as strings, with a CDN fallback even for local
// installs. Resolve them in the author's build. The frame never needs network
// access. Let the browser use installed CJK fonts for the 12 MiB Xiaolai set.
export function offlineEditor(script: string) {
  const root = dirname(createRequire(import.meta.url).resolve("@excalidraw/excalidraw"));
  let fonts = 0;
  const result = script
    .replace(/"\.\/(fonts\/[\w-]+\/[\w.-]+\.woff2)"/g, (_, path: string) => {
      if (path.startsWith("fonts/Xiaolai/")) return '"local:"';
      fonts++;
      return JSON.stringify("data:font/woff2;base64," + readFileSync(join(root, path)).toString("base64"));
    })
    .replace(/"unload"(?=,\s*this\.onUnload)/g, '"pagehide"');
  if (!fonts || result.includes('"./fonts/')) throw new Error("Check the editor's font paths before publishing.");
  return result;
}
