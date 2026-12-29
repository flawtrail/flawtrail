import { THEME_COMPONENT_PREFIX, componentTitle } from "@flawtrail/core";

/** A section or a finding that uses components its report doesn't have. */
export interface MissingInText {
  kind: "section" | "finding";
  id: string;
  where: string;
  names: string[];
}

const ofTheme = (name: string) => name.startsWith(THEME_COMPONENT_PREFIX);
/** What stands in a report in the place of a component that isn't there, for somebody who can do something about it. */
export const missingComponentText = (name: string): string => (ofTheme(name) ? $t("writing.missing.inTheme", { name: componentTitle(name) }) : $t("writing.missing.gone", { name }));
/** The same in a finding template or a snippet, which has no theme. */
export const missingWithoutTheme = (name: string): string => (ofTheme(name) ? $t("writing.missing.noTheme", { name: componentTitle(name) }) : $t("writing.missing.gone", { name }));
