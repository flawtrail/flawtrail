/// <reference types="vite/client" />
import { themeFromFiles } from "@flawtrail/plugin-kit/theme-files";
import versions from "../../../themes/versions.json";

// The report themes that come with Flawtrail, straight from their folders.

const ROOT = "../../../themes/";
const files = import.meta.glob<string>("../../../themes/*/**/*.{json,vue,css}", { query: "?raw", import: "default", eager: true });

export const BUILT_IN_THEMES = Object.keys(versions).map((id) => {
  const from = `${ROOT}${id}/`;
  return themeFromFiles(Object.fromEntries(Object.entries(files).flatMap(([path, text]) => (path.startsWith(from) ? [[path.slice(from.length), text.replaceAll("\r\n", "\n")]] : []))));
});
export const tokensOf = (id: string) => BUILT_IN_THEMES.find((t) => t.id === id)?.tokens ?? {};
