import { join } from "node:path";
import type { ThemeCode } from "@flawtrail/core";
import { buildThemes } from "@flawtrail/plugin-kit/theme-folder";

/** The report themes that come with Flawtrail, as they go into a release. */
export const BUILT_IN = (await buildThemes(join(import.meta.dirname, "../../../themes"))).map((t) => t.theme);
export const tokensOf = (id: string) => BUILT_IN.find((t) => t.id === id)!.tokens;
export const codeOf = (id: string) => tokensOf(id).code as ThemeCode;
