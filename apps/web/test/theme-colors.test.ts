import { describe, expect, it } from "vitest";
import { DEFAULT_THEME_TOKENS, STANDARD_THEME_CODE, type ThemeTokens } from "@flawtrail/core";
import { seenWith } from "../app/utils/theme-colors";

const theme = (change: (t: ThemeTokens) => void = () => {}) => {
  const t = structuredClone(DEFAULT_THEME_TOKENS);
  change(t);
  return t;
};
const label = (t: ThemeTokens, token: string) => seenWith(t, token)?.label;

describe("what a colour of a theme is seen with", () => {
  it("is the page for text, and the text for the page", () => {
    const t = theme((x) => Object.assign(x.colors, { background: "#fafafa", text: "#222222" }));
    expect(seenWith(t, "colors.muted")).toEqual({ is: "background", color: "#fafafa", label: "the page" });
    expect(seenWith(t, "footer.color")?.color).toBe("#fafafa");
    expect(seenWith(t, "colors.background")).toEqual({ is: "text", color: "#222222", label: "the body text" });
    expect(seenWith(t, "colors.primary")).toBeUndefined();
  });

  it("is not said of a table header without a colour of its own", () => {
    expect(label(theme((t) => (t.tables.style = "grid")), "tables.headerText")).toBe("the header row");
    expect(label(theme((t) => (t.tables.style = "minimal")), "tables.headerText")).toBeUndefined();
  });

  it("depends on the layout of the cover, and isn't known on a picture", () => {
    const cover = (layout: ThemeTokens["cover"]["layout"], image = false) => theme((t) => Object.assign(t.cover, { layout, image: image ? { assetId: "a" } : null }));
    expect(label(cover("minimal"), "cover.textColor")).toBe("the cover");
    expect(label(cover("minimal", true), "cover.textColor")).toBeUndefined();
    expect(label(cover("split", true), "cover.background")).toBe("the text on the cover");
    expect(label(cover("fullBleed"), "cover.textColor")).toBeUndefined();
    expect(seenWith(cover("fullBleed"), "cover.accentColor")).toEqual({ is: "text", color: "#ffffff", label: "the white title" });
    expect(label(cover("band", true), "cover.accentColor")).toBeUndefined();
    expect(label(cover("typographic"), "cover.accentColor")).toBeUndefined();
    expect(label({ ...cover("minimal"), code: STANDARD_THEME_CODE }, "cover.textColor")).toBeUndefined();
  });
});
