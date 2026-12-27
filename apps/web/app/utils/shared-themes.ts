import type { InternalApi } from "nitropack/types";
import type { ThemeTokens } from "@flawtrail/core";
import type { CustomComponentSource } from "@flawtrail/renderer/custom";

// Report themes, as the pages under Settings → Report themes show them.

export type ThemeMarket = InternalApi["/api/themes/market"]["get"];
export type ThemeOffer = ThemeMarket["themes"][number];

/** Everything to draw a theme that isn't stored here. */
export interface ThemeLook {
  tokens: ThemeTokens;
  components: CustomComponentSource[];
  /** The names of those components. */
  includes: string[];
  /** Pictures and fonts, by the name the theme has for them. */
  assets: Record<string, string>;
  fonts: { family: string; license: string }[];
}

/** The reports being worked on that a new version of a theme changes, and those that stay as they are. */
export type ThemeReports = InternalApi["/api/themes/:id/reports"]["get"];

const LICENSES: Record<string, string> = {
  "MIT": "MIT: use and change it freely, keep the notice",
  "CC0-1.0": "CC0: no conditions at all",
  "CC-BY-4.0": "CC BY 4.0: use and change it, name who made it",
  "Apache-2.0": "Apache 2.0: like MIT, with a patent licence",
};
export const themeLicenses = Object.entries(LICENSES).map(([value, label]) => ({ value, label }));
/** Those that let other people pass a font on. */
export const fontLicenses = [
  { value: "", label: "Leave it out" },
  { value: "OFL-1.1", label: "SIL Open Font License" },
  { value: "Apache-2.0", label: "Apache 2.0" },
  { value: "MIT", label: "MIT" },
  { value: "CC0-1.0", label: "CC0" },
];

export const fileSize = (bytes: number) => (bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`);
/** "A, B and C". */
export const listed = (words: readonly string[]) => (words.length < 2 ? (words[0] ?? "") : `${words.slice(0, -1).join(", ")} and ${words.at(-1)}`);
