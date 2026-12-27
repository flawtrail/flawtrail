import { describe, expect, it } from "vitest";
import { accentShades, contrast, mix, readableOn, sixDigits } from "../src";

// Every hue at every lightness, and the ones that go wrong first.
const hsl = (h: number, s: number, l: number) => {
  const f = (n: number) => {
    const k = (n + h / 30) % 12;
    return Math.round(255 * (l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1)))).toString(16).padStart(2, "0");
  };
  return `#${f(0)}${f(8)}${f(4)}`;
};
const colors = ["#000000", "#ffffff", "#808080", "#ffff00", "#00ff00", "#0000ff", "#ff0000", "#010101", ...Array.from({ length: 24 }, (_, i) => i * 15).flatMap((h) => [0.12, 0.35, 0.5, 0.65, 0.9].map((l) => hsl(h, 0.85, l)))];

describe("the organisation's colour", () => {
  it.each(colors)("%s can be read as text, on buttons and on tints, light and dark", (hex) => {
    const { light, dark } = accentShades(hex);
    for (const [s, panels] of [[light, ["#ffffff", "#f6f7fb", "#eef0f6"]], [dark, ["#11121c", "#191b29", "#222535"]]] as const) {
      for (const panel of [...panels, s["--sk-accent-soft"], s["--sk-active"]]) expect(contrast(s["--sk-accent"], panel), `on ${panel}`).toBeGreaterThanOrEqual(4.5);
      expect(contrast(s["--sk-accent-ink"], s["--sk-accent"])).toBeGreaterThanOrEqual(4.5);
      expect(contrast(s["--sk-accent-ink"], s["--sk-accent-hover"])).toBeGreaterThanOrEqual(4.5);
      expect(contrast(s["--sk-focus"], panels[0])).toBeGreaterThanOrEqual(3);
      expect(s["--sk-accent-hover"]).not.toBe(s["--sk-accent"]);
    }
  });

  it("keeps a colour that can be read already", () => {
    expect(accentShades("#1f5a6e").light["--sk-accent"]).toBe("#1f5a6e");
    expect(accentShades("#6046d8").light["--sk-accent"]).toBe("#6046d8");
  });
});

describe("shades for a report theme", () => {
  it.each(colors)("%s has a shade that can be read on any other colour", (hex) => {
    for (const on of ["#ffffff", "#000000", "#767676", "#f5c518", "#5b3fd6", mix(hex, "#0c0c14", 0.72), mix(hex, "#ffffff", 0.9)]) {
      expect(contrast(readableOn(hex, on), on), `on ${on}`).toBeGreaterThanOrEqual(4.5);
      expect(contrast(readableOn(hex, on, 3), on), `on ${on}`).toBeGreaterThanOrEqual(3);
    }
  });

  it("leaves a colour alone that can be read already", () => {
    expect(readableOn("#5b3fd6", "#ffffff")).toBe("#5b3fd6");
    expect(readableOn("#f5c518", "#17171d")).toBe("#f5c518");
  });

  it("mixes two colours, and reads short ones and those with an alpha", () => {
    expect(mix("#000000", "#ffffff", 0.5)).toBe("#808080");
    expect(mix("#5b3fd6", "#ffffff", 0)).toBe("#5b3fd6");
    expect(mix("#5b3fd6", "#ffffff", 7)).toBe("#ffffff");
    expect(mix("#fc0", "#FFCC0080", 0.3)).toBe("#ffcc00");
    expect(mix("nonsense", "#ffffff", Number.NaN)).toBe("#000000");
    expect(sixDigits("#Fc0")).toBe("#ffcc00");
  });
});
