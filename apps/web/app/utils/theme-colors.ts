import type { ThemeTokens } from "@flawtrail/core";
import type { ColorGroup, ColorPair } from "@flawtrail/ui";
import { usedColors } from "@flawtrail/ui/colors";

/** The colours that the designer offers for every other one. */
export function themeSwatches({ colors }: ThemeTokens): ColorGroup[] {
  const own = [...new Set([colors.primary, colors.secondary, colors.accent, colors.heading, colors.text, "#ffffff", ...colors.palette])];
  return [
    { label: "This theme", colors: own },
    { label: "Used lately", colors: usedColors.value.filter((c) => !own.includes(c)) },
  ];
}

/** What a colour of a theme is seen with on the pages, where that is always the same. For a cover that is drawn by the theme's own code it isn't known. */
export function seenWith({ colors, cover, tables, code }: ThemeTokens, token: string): ColorPair | undefined {
  const behind = (color: string, label: string): ColorPair => ({ is: "background", color, label });
  const on = (color: string, label: string): ColorPair => ({ is: "text", color, label });
  switch (token) {
    case "colors.heading":
    case "colors.text":
    case "colors.muted":
    case "colors.link":
    case "header.color":
    case "footer.color":
      return behind(colors.background, "the page");
    case "colors.background":
    case "colors.surface":
    case "tables.stripe":
      return on(colors.text, "the body text");
  }
  // This style has no colour behind the header, and uses the one for secondary text.
  if (tables.style !== "minimal") {
    if (token === "tables.headerText") return behind(tables.headerBackground, "the header row");
    if (token === "tables.headerBackground") return on(tables.headerText, "the header text");
  }
  if (!code && token.startsWith("cover.")) {
    const { layout, image } = cover;
    const filled = layout === "fullBleed" || layout === "band";
    if (token === "cover.accentColor") return filled && !image ? on("#ffffff", "the white title") : undefined;
    if (layout === "fullBleed" || (layout === "minimal" && image)) return undefined;
    if (token === "cover.textColor") return behind(cover.background, "the cover");
    if (token === "cover.background") return on(cover.textColor, "the text on the cover");
  }
  return undefined;
}
