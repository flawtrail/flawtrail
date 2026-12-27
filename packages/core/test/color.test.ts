import { describe, expect, it } from "vitest";
import { contrast, enoughFor, inkOn, readColor } from "../src";

describe("reading a colour that somebody typed or pasted", () => {
  it.each([
    ["#5b3fd6", "#5b3fd6"],
    ["5B3FD6", "#5b3fd6"],
    [" #5b3fd6; ", "#5b3fd6"],
    ["#53d", "#5533dd"],
    ["53d", "#5533dd"],
    ["rgb(91 63 214)", "#5b3fd6"],
    ["rgb(91, 63, 214)", "#5b3fd6"],
    ["RGBA(91,63,214,1)", "#5b3fd6"],
    ["91, 63, 214", "#5b3fd6"],
    ["91 63 214", "#5b3fd6"],
    ["rgb(100% 0% 50%)", "#ff0080"],
    ["rgb(300 -20 12.6)", "#ff000d"],
    ["hsl(0 100% 50%)", "#ff0000"],
    ["hsl(120, 100%, 25%)", "#008000"],
    ["hsl(251deg 65% 54%)", "#593dd6"],
    ["hsl(-120 100 50)", "#0000ff"],
    ["hsl(600 100% 50%)", "#0000ff"],
    ["hsl(40 0% 50%)", "#808080"],
  ])("%s is %s", (text, hex) => expect(readColor(text)).toBe(hex));

  it.each([
    ["#5b3fd680", "#5b3fd680"],
    ["#5b3fd6ff", "#5b3fd6"],
    ["#ffffffff", "#ffffff"],
    ["#53d8", "#5533dd88"],
    ["#fff0", "#ffffff00"],
    ["rgb(91 63 214 / 50%)", "#5b3fd680"],
    ["rgba(91, 63, 214, 0.5)", "#5b3fd680"],
    ["hsla(0, 100%, 50%, 0)", "#ff000000"],
    ["hsl(0 100% 50% / 1)", "#ff0000"],
  ])("%s keeps how much it lets through: %s", (text, hex) => expect(readColor(text)).toBe(hex));

  it.each(["", "#", "#5b3fd", "#5b3fd6f", "#ggg", "red", "rgb()", "rgb(91 63)", "rgb(91 63 214 1 1)", "rgb(a b c)", "hsl(1 2 3", "91 63", "var(--sk-accent)", "url(x)"])("%s is none", (text) => expect(readColor(text)).toBeNull());
});

describe("text on a colour", () => {
  it("takes white or the dark one, whichever reads best", () => {
    expect(["#5b3fd6", "#000000", "#f5c518", "#ffffff"].map((c) => inkOn(c))).toEqual(["#ffffff", "#ffffff", "#000000", "#000000"]);
    expect(inkOn("#f5c518", "#14141a")).toBe("#14141a");
    // One of the two is always enough for text.
    for (let i = 0; i < 4096; i += 7) {
      const c = readColor(i.toString(16).padStart(3, "0"))!;
      expect(contrast(inkOn(c), c), c).toBeGreaterThanOrEqual(4.5);
    }
  });

  it("knows what a contrast is enough for", () => {
    expect([21, 4.5, 4.49, 3, 2.99, 1].map(enoughFor)).toEqual(["text", "text", "large", "large", "none", "none"]);
    expect(enoughFor(contrast("#767676", "#ffffff"))).toBe("text");
    expect(enoughFor(contrast("#777777", "#ffffff"))).toBe("large");
    expect(contrast("#ffffff", "#000000")).toBe(21);
  });
});
