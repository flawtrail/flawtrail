import type { InternalApi } from "nitropack/types";
import { toast } from "@flawtrail/ui";
import type { ThemeTokens } from "@flawtrail/core";
import type { CustomComponentSource } from "@flawtrail/renderer/custom";

// Report themes, as the pages under Settings → Report themes show them.

export type ThemeMarket = InternalApi["/api/themes/market"]["get"];
export type ThemeOffer = ThemeMarket["themes"][number];

/** Adds a theme as it is, with this organisation's name in it. */
export async function addTheme(offer: Pick<ThemeOffer, "sha256">, { tell = true } = {}) {
  const t = await api<{ id: string; name: string; todo: string[] }>("/api/themes/market/install", { method: "POST", body: { sha256: offer.sha256 }, quiet: true });
  if (tell) toast.success(`${t.name} is ready to use`, { description: t.todo.length ? "Your organisation's name is added. Some details still need to be filled in." : "Your organisation's name is added." });
  return t;
}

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
  "CC0-1.0": "CC0: no conditions",
  "CC-BY-4.0": "CC BY 4.0: use and change it, credit the author",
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

/** "A, B and C". */
export const listed = (words: readonly string[]) => (words.length < 2 ? (words[0] ?? "") : `${words.slice(0, -1).join(", ")} and ${words.at(-1)}`);
