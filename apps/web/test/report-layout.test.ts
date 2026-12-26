import { describe, expect, it } from "vitest";
import { pagesLimits, pagesWidth, pagesWidthCss, reportColumns } from "../app/utils/report-layout";

const OUTLINE = 264;
const PANEL = 340;
/** An A4 page, in CSS pixels. */
const A4 = 794;
const columns = (width: number, more: Partial<Parameters<typeof reportColumns>[0]> = {}) => reportColumns({ width, outline: OUTLINE, panel: 0, pages: true, ...more });

describe("what there is room for in the report workspace", () => {
  it("is all of it on a small laptop, until a panel opens", () => {
    for (const width of [1024, 1280, 1366, 1440, 1920]) expect(columns(width), `${width}`).toEqual({ outline: true, pages: true, strip: false, taken: OUTLINE, room: width - OUTLINE });
    expect(columns(1280, { panel: PANEL })).toMatchObject({ outline: true, pages: false, strip: true });
    expect(columns(1440, { panel: PANEL })).toMatchObject({ outline: true, pages: true, strip: false });
  });
  it("leaves a strip where the pages were, unless the text needs that room", () => {
    expect(columns(1280, { pages: false })).toMatchObject({ pages: false, strip: true });
    expect(columns(1024, { panel: PANEL })).toMatchObject({ outline: true, pages: false, strip: false });
  });
  it("closes the outline before the text gets too narrow", () => {
    expect(columns(1000, { panel: PANEL })).toEqual({ outline: false, pages: false, strip: true, taken: PANEL, room: 660 });
  });
});

describe("how wide the pages are", () => {
  it("is half of the room until somebody chose, and less where the text would get narrow", () => {
    expect(pagesWidth(null, 1016, A4)).toBe(508);
    expect(pagesWidth(null, 836, A4)).toBe(336);
    expect(pagesWidth(null, 720, A4)).toBe(300);
  });
  it("is what somebody chose, within what both can do with", () => {
    expect(pagesWidth(0.4, 1000, A4)).toBe(400);
    expect(pagesWidth(0.1, 1000, A4)).toBe(300);
    expect(pagesWidth(0.9, 1000, A4)).toBe(580);
    // Not wider than a page at full size, however large the window is.
    expect(pagesWidth(0.9, 2296, A4)).toBe(862);
    expect(pagesLimits(720, A4)).toEqual({ min: 300, max: 300 });
  });
  it("is the same in the stylesheet, for every window", () => {
    const px = (css: string, width: number) => Function("max", "min", `return ${css.replaceAll("100%", String(width)).replaceAll("px", "")}`)(Math.max, Math.min) as number;
    for (const share of [null, 0.2, 0.45, 0.6, 0.95]) {
      for (const width of [1024, 1280, 1366, 1440, 1920, 2560]) {
        const { taken, room } = columns(width);
        expect(px(pagesWidthCss(share, taken, A4), width), `${share} at ${width}`).toBeCloseTo(pagesWidth(share, room, A4));
      }
    }
  });
});
